import React,{useRef, useState, useEffect} from "react";
import toast from "react-hot-toast";
import ACTIONS from "../Actions";
import Client from "../components/Client";
import Editor from "../components/Editor";
import JoinRequestPopup from "../components/JoinRequestPopup";
import WaitingForApproval from "../components/WaitingForApproval";
import { initSocket } from "../socket";
import {useLocation, useNavigate, Navigate,useParams} from "react-router-dom";


const EditorPage=()=>{  
  const socketRef=useRef(null);
  const codeRef=useRef(null);
  const location=useLocation();
  const reactNavigator = useNavigate();
  const {roomId}=useParams();


  const [clients,setClients]=useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [canWrite, setCanWrite] = useState(true);
  const [joinRequest, setJoinRequest] = useState(null);
  const [isWaitingForApproval, setIsWaitingForApproval] = useState(false);
  const [hasJoined, setHasJoined] = useState(false);


  useEffect(() =>{
    const init = async () => {
      socketRef.current = await initSocket();
      socketRef.current.on('connect_error',(err)=>handleErrors(err));
      socketRef.current.on('connect_failed',(err)=>handleErrors(err));

      function handleErrors(e){
        console.log("socket error",e);
        toast.error("Socket connection failed, try again later.");
        reactNavigator('/'); 
      }

      socketRef.current.emit(ACTIONS.JOIN,{
        roomId,
        username: location.state?.username,
      })
      // Listening for joined event ke liye
      socketRef.current.on(
        ACTIONS.JOINED,
        ({ clients, username, socketId, isAdmin: adminStatus, canWrite: writePermission, code }) => {
          if (username !== location.state?.username){
            toast.success(`${username} joined the room.`);
            console.log(`${username} joined`);
          }
          setClients(clients);
          setHasJoined(true);
          setIsWaitingForApproval(false);
          
          // Check if our permission changed in the clients list
          const currentClient = clients.find(
            (client) => client.socketId === socketRef.current.id
          );
          if (currentClient && currentClient.canWrite !== undefined) {
            setCanWrite(currentClient.canWrite);
          }
          
          // Update admin status if this is our socket
          if (socketId === socketRef.current.id) {
            if (adminStatus !== undefined) {
              setIsAdmin(adminStatus);
            }
            if (writePermission !== undefined) {
              setCanWrite(writePermission);
            }
            // If code is provided in JOINED event, update codeRef
            if (code !== null && code !== undefined) {
              codeRef.current = code;
            }
            // If we have code, also send it to update server
            if (codeRef.current) {
              socketRef.current.emit(ACTIONS.SYNC_CODE, {
                code: codeRef.current,
                socketId,
              });
            }
          }
        }
      );


      // Listening for disconnected event ke liye
      socketRef.current.on(
        ACTIONS.DISCONNECTED,
        ({ socketId, username, clients: updatedClients }) => {
          toast.success(`${username} left the room.`);
          // Use updated clients list from server if provided (includes updated admin status)
          if (updatedClients) {
            setClients(updatedClients);
            // Check if we became admin
            const currentClient = updatedClients.find(
              (client) => client.socketId === socketRef.current.id
            );
            if (currentClient && currentClient.isAdmin) {
              setIsAdmin(true);
            }
          } else {
            // Fallback to filtering if server didn't send updated list
            setClients((prev) => {
              return prev.filter(
                (client) => client.socketId !== socketId
              )
            })
          }
        }
      );

      // Listening for user kicked event
      socketRef.current.on(
        ACTIONS.USER_KICKED,
        ({ message }) => {
          toast.error(message || 'You have been kicked from the room.');
          reactNavigator('/');
        }
      );

      // Listening for permission denied event
      socketRef.current.on(
        ACTIONS.PERMISSION_DENIED,
        ({ message }) => {
          toast.error(message || 'You do not have permission to write.');
        }
      );

      // Listening for permission updated event
      socketRef.current.on(
        ACTIONS.PERMISSION_UPDATED,
        ({ canWrite: writePermission }) => {
          if (writePermission !== undefined) {
            setCanWrite(writePermission);
            if (writePermission) {
              toast.success('Write permission granted by admin.');
            } else {
              toast.error('Write permission revoked by admin.');
            }
          }
        }
      );

      // Listening for clients updated event (permission changes without join message)
      socketRef.current.on(
        ACTIONS.CLIENTS_UPDATED,
        ({ clients: updatedClients }) => {
          if (updatedClients) {
            setClients(updatedClients);
            // Check if our permission changed in the clients list
            const currentClient = updatedClients.find(
              (client) => client.socketId === socketRef.current.id
            );
            if (currentClient && currentClient.canWrite !== undefined) {
              setCanWrite(currentClient.canWrite);
            }
          }
        }
      );

      // Listening for join request events
      socketRef.current.on(
        ACTIONS.JOIN_REQUEST,
        ({ requestId, username, socketId, message, waiting }) => {
          if (waiting) {
            // User is waiting for approval
            setIsWaitingForApproval(true);
            toast.success(message || 'Waiting for admin approval...');
          } else if (requestId && username) {
            // Admin receiving join request
            setJoinRequest({ requestId, username, socketId });
            toast.success(`${username} wants to join your room`);
          }
        }
      );

      // Listening for join denied event
      socketRef.current.on(
        ACTIONS.JOIN_DENIED,
        ({ message }) => {
          setIsWaitingForApproval(false);
          toast.error(message || 'Your request to join was denied.');
          reactNavigator('/');
        }
      );
    };
    init();
    return () => {
      socketRef.current.disconnect();
      socketRef.current.off(ACTIONS.JOINED);
      socketRef.current.off(ACTIONS.DISCONNECTED);
      socketRef.current.off(ACTIONS.USER_KICKED);
      socketRef.current.off(ACTIONS.PERMISSION_DENIED);
      socketRef.current.off(ACTIONS.PERMISSION_UPDATED);
      socketRef.current.off(ACTIONS.CLIENTS_UPDATED);
      socketRef.current.off(ACTIONS.JOIN_REQUEST);
      socketRef.current.off(ACTIONS.JOIN_DENIED);
    }
  }, []);


  async function copyRoomId(){
    try{
      await navigator.clipboard.writeText(roomId);
      toast.success("Room ID has been copied to your clipboard");
    } catch (err) {
      toast.error("Failed to copy Room ID");
      console.error(err);
    }
  }

  async function logDownload(code) {
    try {
      const apiBase = process.env.REACT_APP_API_URL || window.location.origin;
      const url = new URL('/api/downloads', apiBase).toString();
      await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roomId,
          username: location.state?.username || 'unknown',
          code,
        }),
      });
    } catch (err) {
      console.error('Failed to log download', err);
    }
  }

  async function downloadCode(){
    const code = codeRef.current || '';
    const blob = new Blob([code], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'codeshare.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    await logDownload(code);
    toast.success("Code downloaded successfully");
  }

  function leaveRoom(){
    reactNavigator('/');
  }

  function handleKickUser(targetSocketId) {
    if (isAdmin && socketRef.current) {
      socketRef.current.emit(ACTIONS.KICK_USER, {
        roomId,
        targetSocketId,
      });
    }
  }

  function handleToggleWrite(targetSocketId) {
    if (isAdmin && socketRef.current) {
      socketRef.current.emit(ACTIONS.TOGGLE_WRITE, {
        roomId,
        targetSocketId,
      });
    }
  }

  function handleApproveJoin(requestId) {
    if (isAdmin && socketRef.current) {
      socketRef.current.emit(ACTIONS.JOIN_APPROVED, { requestId });
      setJoinRequest(null);
    }
  }

  function handleDenyJoin(requestId) {
    if (isAdmin && socketRef.current) {
      socketRef.current.emit(ACTIONS.JOIN_DENIED, { requestId });
      setJoinRequest(null);
    }
  }

  function handleCancelRequest() {
    setIsWaitingForApproval(false);
    reactNavigator('/');
  }

  if(!location.state){
    return <Navigate to="/"/>;
  }

  // Show waiting screen if user is waiting for approval
  if (isWaitingForApproval && !hasJoined) {
    return <WaitingForApproval onCancel={handleCancelRequest} />;
  }

  return( 
  <div className="mainWrap">
    {/* Join Request Popup for Admin */}
    {isAdmin && joinRequest && (
      <JoinRequestPopup 
        request={joinRequest}
        onApprove={handleApproveJoin}
        onDeny={handleDenyJoin}
      />
    )}
    
    <div className="aside">
      <div className="asideInner">
        <div className="logo">
          <img className="logoImage" src="/code-sync.png" alt="logo" />
        </div>
        <h3>Connected</h3>
        <div className="clientsList">
          {clients.map((client)=>(
            <Client 
              key={client.socketId} 
              username={client.username}
              socketId={client.socketId}
              isAdmin={isAdmin && client.socketId !== socketRef.current?.id}
              clientIsAdmin={client.isAdmin}
              canWrite={client.canWrite}
              onKick={handleKickUser}
              onToggleWrite={handleToggleWrite}
            />
          ))}
        </div>
      </div>
      <button className="btn downloadBtn" onClick={downloadCode}>Download</button>
      <button className="btn copyBtn" onClick={copyRoomId}>Copy ROOM ID</button>
      <button className="btn leaveBtn" onClick={leaveRoom}>Leave</button>
    </div>
    <div className="editorwrap">
      <Editor socketRef={socketRef} roomId={roomId} canWrite={canWrite} onCodeChange={(code) => { codeRef.current = code; }} />
    </div>
  </div>
  );
}
export default EditorPage;