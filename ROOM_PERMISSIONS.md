# Room Permission System

## Overview
The room permission system allows room admins to control who can join their rooms. When a user tries to join an existing room, the admin receives a notification and can approve or deny the request.

## How It Works

### For Room Creators (Admins)
1. **First User**: The first person to join a room automatically becomes the admin
2. **Join Requests**: When someone tries to join your room, you'll see a popup in the top-right corner
3. **Approval Options**: 
   - Click "✓ Allow" to let the user join
   - Click "✗ Deny" to reject the request
4. **Notifications**: You'll get a toast notification when someone requests to join

### For Users Joining Rooms
1. **Existing Rooms**: When you try to join a room that already exists, you'll see a waiting screen
2. **Waiting State**: The screen shows "Waiting for Admin Approval" with a loading spinner
3. **Outcomes**:
   - **Approved**: You'll join the room and see the editor
   - **Denied**: You'll get an error message and be redirected to the home page
4. **Cancel Option**: You can cancel your request and return to the home page

## Technical Implementation

### New Actions
- `JOIN_REQUEST`: Sent when a user requests to join a room
- `JOIN_APPROVED`: Admin approves a join request
- `JOIN_DENIED`: Admin denies a join request

### Components
- `JoinRequestPopup`: Shows join requests to admins (top-right corner)
- `WaitingForApproval`: Shows waiting screen to users pending approval

### Server Changes
- `pendingJoinRequests`: Tracks pending join requests
- Modified `JOIN` handler to check if room exists and requires approval
- Added handlers for `JOIN_APPROVED` and `JOIN_DENIED`

## Features
- ✅ Admin approval system for room access
- ✅ Real-time notifications for join requests
- ✅ Elegant popup interface in top-right corner
- ✅ Waiting screen for pending users
- ✅ Automatic cleanup of pending requests on disconnect
- ✅ First user auto-joins as admin (no approval needed)