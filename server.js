const express = require('express');
const app = express();
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { MongoClient } = require('mongodb');
const ACTIONS = require('./src/Actions');

app.use(express.json());

const server = http.createServer(app);
const io = new Server(server);

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/codeshare';
const MONGO_DB_NAME = process.env.MONGO_DB_NAME || 'codeshare';
let downloadsCollection;


const userSocketMap = {};
const roomAdminMap = {}; // Maps roomId to admin socketId
const roomCodeMap = {}; // Maps roomId to current code content
const roomWritePermissions = {}; // Maps roomId to { socketId: canWrite }
const pendingJoinRequests = {}; // Maps requestId to { socketId, roomId, username }

function getAllConnectedClients(roomId){
  // Map
  return Array.from(io.sockets.adapter.rooms.get(roomId) || []).map(
    (socketId) => {
      const isAdmin = roomAdminMap[roomId] === socketId;
      const canWrite = isAdmin || (roomWritePermissions[roomId] && roomWritePermissions[roomId][socketId] === true);
      return {
        socketId,
        username: userSocketMap[socketId],
        isAdmin,
        canWrite: canWrite !== false,
      };
    }
  );
}

app.post('/api/downloads', async (req, res) => {
  if (!downloadsCollection) {
    return res.status(503).json({ message: 'Database not ready' });
  }

  const { roomId, username, code } = req.body || {};
  if (!roomId) {
    return res.status(400).json({ message: 'roomId is required' });
  }

  try {
    const result = await downloadsCollection.insertOne({
      roomId,
      username: username || 'unknown',
      code: code || '',
      downloadedAt: new Date(),
    });
    res.status(201).json({ id: result.insertedId });
  } catch (err) {
    console.error('Failed to save download record', err);
    res.status(500).json({ message: 'Failed to save download' });
  }
});

app.use(express.static('build'));
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'build', 'index.html'));
});

io.on('connection', (socket) => {
  console.log('socket connected:', socket.id);

  socket.on(ACTIONS.JOIN, ({ roomId, username}) =>{
    // Check if room exists and has an admin (not first user)
    const roomExists = roomAdminMap[roomId] !== undefined;
    
    if (roomExists) {
      // Room exists, need admin approval
      const requestId = `${socket.id}-${Date.now()}`;
      pendingJoinRequests[requestId] = {
        socketId: socket.id,
        roomId,
        username,
      };
      
      // Notify admin about join request
      const adminSocketId = roomAdminMap[roomId];
      io.to(adminSocketId).emit(ACTIONS.JOIN_REQUEST, {
        requestId,
        username,
        socketId: socket.id,
      });
      
      // Notify the requesting user that they're waiting for approval
      socket.emit(ACTIONS.JOIN_REQUEST, {
        message: 'Waiting for admin approval...',
        waiting: true,
      });
    } else {
      // First user in room, auto-join as admin
      userSocketMap[socket.id] = username;
      socket.join(roomId);
      roomAdminMap[roomId] = socket.id;
      roomWritePermissions[roomId] = {};
      roomWritePermissions[roomId][socket.id] = true;
      
      const clients = getAllConnectedClients(roomId);
      const currentCode = roomCodeMap[roomId] || null;
      
      socket.emit(ACTIONS.JOINED, {
        clients,
        username,
        socketId: socket.id,
        isAdmin: true,
        canWrite: true,
        code: currentCode,
      });
    }
  });

  socket.on(ACTIONS.JOIN_APPROVED, ({ requestId }) => {
    const request = pendingJoinRequests[requestId];
    if (!request) return;
    
    const { socketId, roomId, username } = request;
    const targetSocket = io.sockets.sockets.get(socketId);
    
    if (!targetSocket) {
      delete pendingJoinRequests[requestId];
      return;
    }
    
    // Add user to room
    userSocketMap[socketId] = username;
    targetSocket.join(roomId);
    
    // Initialize write permissions
    const isAdmin = roomAdminMap[roomId] === socketId;
    if (!roomWritePermissions[roomId]) {
      roomWritePermissions[roomId] = {};
    }
    if (isAdmin) {
      roomWritePermissions[roomId][socketId] = true;
    } else {
      roomWritePermissions[roomId][socketId] = false;
    }
    
    const clients = getAllConnectedClients(roomId);
    const currentCode = roomCodeMap[roomId] || null;
    
    // Notify all clients about the new user
    clients.forEach(({socketId: clientSocketId}) => {
      const isClientAdmin = roomAdminMap[roomId] === clientSocketId;
      const clientCanWrite = isClientAdmin || (roomWritePermissions[roomId] && roomWritePermissions[roomId][clientSocketId] === true);
      const codeToSend = clientSocketId === socketId ? currentCode : null;
      io.to(clientSocketId).emit(ACTIONS.JOINED, {
        clients,
        username,
        socketId: socketId,
        isAdmin: isClientAdmin,
        canWrite: clientCanWrite,
        code: codeToSend,
      });
    });
    
    // Send code to new user
    if (currentCode) {
      setTimeout(() => {
        targetSocket.emit(ACTIONS.CODE_CHANGE, {code: currentCode});
      }, 100);
    }
    
    delete pendingJoinRequests[requestId];
  });

  socket.on(ACTIONS.JOIN_DENIED, ({ requestId }) => {
    const request = pendingJoinRequests[requestId];
    if (!request) return;
    
    const { socketId } = request;
    const targetSocket = io.sockets.sockets.get(socketId);
    
    if (targetSocket) {
      targetSocket.emit(ACTIONS.JOIN_DENIED, {
        message: 'Your request to join the room was denied by the admin.',
      });
    }
    
    delete pendingJoinRequests[requestId];
  });

  socket.on(ACTIONS.CODE_CHANGE, ({ roomId, code}) =>{
    // Check if user has write permission
    const isAdmin = roomAdminMap[roomId] === socket.id;
    const canWrite = isAdmin || (roomWritePermissions[roomId] && roomWritePermissions[roomId][socket.id] === true);
    
    if (!canWrite) {
      socket.emit(ACTIONS.PERMISSION_DENIED, {
        message: 'You do not have permission to write.',
      });
      return;
    }
    
    // Store the code for this room
    if (code !== null && code !== undefined) {
      roomCodeMap[roomId] = code;
    }
    // Broadcast to other users in the room
    socket.in(roomId).emit(ACTIONS.CODE_CHANGE, {code});
  });

  socket.on(ACTIONS.SYNC_CODE, ({ socketId, code}) =>{
    // If code is provided, use it; otherwise send current room code
    if (code !== null && code !== undefined) {
      // Store the code if provided
      const rooms = [...socket.rooms];
      if (rooms.length > 1) { // rooms includes socket.id, so > 1 means in a room
        const roomId = rooms.find(r => r !== socket.id);
        if (roomId) {
          roomCodeMap[roomId] = code;
        }
      }
      io.to(socketId).emit(ACTIONS.CODE_CHANGE, {code});
    } else {
      // Send current room code if available
      const rooms = [...socket.rooms];
      const roomId = rooms.find(r => r !== socket.id);
      if (roomId && roomCodeMap[roomId]) {
        io.to(socketId).emit(ACTIONS.CODE_CHANGE, {code: roomCodeMap[roomId]});
      }
    }
  });

  socket.on(ACTIONS.TOGGLE_WRITE, ({ roomId, targetSocketId }) => {
    // Check if the requester is the admin
    if (roomAdminMap[roomId] === socket.id) {
      if (!roomWritePermissions[roomId]) {
        roomWritePermissions[roomId] = {};
      }
      
      // Toggle write permission
      const currentPermission = roomWritePermissions[roomId][targetSocketId] || false;
      roomWritePermissions[roomId][targetSocketId] = !currentPermission;
      
      // Notify the target user
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket && targetSocket.rooms.has(roomId)) {
        targetSocket.emit(ACTIONS.PERMISSION_UPDATED, {
          canWrite: roomWritePermissions[roomId][targetSocketId],
        });
      }
      
      // Notify all clients with updated permissions (without triggering join message)
      const updatedClients = getAllConnectedClients(roomId);
      io.to(roomId).emit(ACTIONS.CLIENTS_UPDATED, {
        clients: updatedClients,
      });
    }
  });

  socket.on(ACTIONS.KICK_USER, ({ roomId, targetSocketId }) => {
    // Check if the requester is the admin
    if (roomAdminMap[roomId] === socket.id) {
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket && targetSocket.rooms.has(roomId)) {
        // Get username before cleanup
        const kickedUsername = userSocketMap[targetSocketId] || 'Unknown';
        
        // Kick the user
        targetSocket.leave(roomId);
        targetSocket.emit(ACTIONS.USER_KICKED, {
          message: 'You have been kicked from the room by the admin.',
        });
        
        // Clean up
        delete userSocketMap[targetSocketId];
        if (roomWritePermissions[roomId]) {
          delete roomWritePermissions[roomId][targetSocketId];
        }
        
        // Get updated clients list and notify all remaining users
        const updatedClients = getAllConnectedClients(roomId);
        io.to(roomId).emit(ACTIONS.DISCONNECTED, {
          socketId: targetSocketId,
          username: kickedUsername,
          clients: updatedClients,
        });
      }
    }
  });

  socket.on('disconnecting', () => {
    const rooms = [...socket.rooms];
    
    // Clean up any pending join requests for this socket
    Object.keys(pendingJoinRequests).forEach(requestId => {
      if (pendingJoinRequests[requestId].socketId === socket.id) {
        delete pendingJoinRequests[requestId];
      }
    });
    
    rooms.forEach((roomId)=>{
      const wasAdmin = roomAdminMap[roomId] === socket.id;
      
      // If admin is leaving, assign new admin (first remaining user)
      if (wasAdmin) {
        const remainingClients = getAllConnectedClients(roomId).filter(
          (client) => client.socketId !== socket.id
        );
        if (remainingClients.length > 0) {
          roomAdminMap[roomId] = remainingClients[0].socketId;
        } else {
          // No users left, remove room from admin map, code, and permissions
          delete roomAdminMap[roomId];
          delete roomCodeMap[roomId];
          delete roomWritePermissions[roomId];
        }
      }
      
      // Get updated clients list after removal
      const updatedClients = getAllConnectedClients(roomId).filter(
        (client) => client.socketId !== socket.id
      );
      
      // Notify all remaining users with updated client list
      socket.to(roomId).emit(ACTIONS.DISCONNECTED, {
        socketId: socket.id,
        username: userSocketMap[socket.id],
        clients: updatedClients,
      });
      
      // If admin left and new admin was assigned, notify new admin
      if (wasAdmin && updatedClients.length > 0) {
        io.to(updatedClients[0].socketId).emit(ACTIONS.JOINED, {
          clients: updatedClients,
          username: userSocketMap[updatedClients[0].socketId],
          socketId: updatedClients[0].socketId,
          isAdmin: true,
        });
      }
    });
    delete userSocketMap[socket.id];
    socket.leave();
  });


});


async function connectToMongo() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db(MONGO_DB_NAME);
  downloadsCollection = db.collection('downloads');
  console.log(`Connected to MongoDB database "${MONGO_DB_NAME}"`);
}

const PORT = process.env.PORT || 5000;
connectToMongo()
  .catch((err) => {
    console.error('Failed to connect to MongoDB. Download logging will be unavailable.', err);
  })
  .finally(() => {
    server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  });