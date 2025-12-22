import React from 'react';
import './JoinRequestPopup.css';

const JoinRequestPopup = ({ request, onApprove, onDeny }) => {
  if (!request) return null;

  return (
    <div className="joinRequestPopup">
      <div className="joinRequestContent">
        <div className="joinRequestHeader">
          <h4>Join Request</h4>
        </div>
        <div className="joinRequestBody">
          <p><strong>{request.username}</strong> wants to join your room</p>
        </div>
        <div className="joinRequestActions">
          <button 
            className="approveBtn"
            onClick={() => onApprove(request.requestId)}
          >
            ✓ Allow
          </button>
          <button 
            className="denyBtn"
            onClick={() => onDeny(request.requestId)}
          >
            ✗ Deny
          </button>
        </div>
      </div>
    </div>
  );
};

export default JoinRequestPopup;