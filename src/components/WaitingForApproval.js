import React from 'react';
import './WaitingForApproval.css';

const WaitingForApproval = ({ onCancel }) => {
  return (
    <div className="waitingForApproval">
      <div className="waitingContent">
        <div className="waitingIcon">
          <div className="spinner"></div>
        </div>
        <h2>Waiting for Admin Approval</h2>
        <p>Your request to join this room is pending approval from the room admin.</p>
        <button className="cancelBtn" onClick={onCancel}>
          Cancel Request
        </button>
      </div>
    </div>
  );
};

export default WaitingForApproval;