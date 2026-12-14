import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { useStore } from '../../state/store';
import { UsersIcon, CheckCircleIcon } from '../icons';

interface InviteMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ROLES = [
  { id: '3D Artist', label: '3D Artist & Creator', desc: 'Can author 3D scenes, material variants, and publish assets' },
  { id: 'Pipeline Lead', label: 'Pipeline Lead', desc: 'Can manage budgets, project structure, and validation rules' },
  { id: 'Merchandiser', label: 'Merchandising Lead', desc: 'Can configure catalog options, colors, and camera viewpoints' },
  { id: 'Reviewer', label: 'Reviewer / Stakeholder', desc: 'Can leave hotspot comments, inspect models, and approve builds' },
  { id: 'Workspace Admin', label: 'Workspace Admin', desc: 'Full permissions over workspace members, settings, and billing' },
];

export const InviteMemberModal: React.FC<InviteMemberModalProps> = ({ isOpen, onClose }) => {
  const { org, inviteTeamMember } = useStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter member name');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address');
      return;
    }
    if (!role) {
      setError('Please choose a role');
      return;
    }

    inviteTeamMember(name, email, role);
    setName('');
    setEmail('');
    setRole('');
    setError(null);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="mhead">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <UsersIcon size={18} />
            <h3 style={{ margin: 0 }}>Invite Team Member</h3>
          </div>
          <p>Invite a collaborator to <b>{org.name}</b> workspace. They will receive an invite to accept or decline from their dashboard.</p>
        </div>

        <div className="mbody">
          {error && (
            <div style={{ padding: '8px 12px', background: 'rgba(231,76,60,0.1)', color: '#e74c3c', borderRadius: 'var(--r-sm)', fontSize: '12px', marginBottom: '12px' }}>
              {error}
            </div>
          )}

          <div className="field">
            <label>User Name</label>
            <input
              type="text"
              placeholder="Enter User Name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              autoFocus
            />
          </div>

          <div className="field">
            <label>Work Email</label>
            <input
              style={{ width: '100%', height: '28px', padding: '8px 12px' }}
              type="email"
              placeholder="Enter Work Email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
            />
          </div>

          <div className="field">
            <label>Workspace Role</label>
            <select
              style={{ width: '100%' }}
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                if (error) setError(null);
              }}
            >
              <option value="" disabled>
                Choose Your Role
              </option>
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <div style={{ fontSize: '11px', color: 'var(--ink-3)', marginTop: '4px' }}>
              {ROLES.find((r) => r.id === role)?.desc}
            </div>
          </div>
        </div>

        <div className="mfoot">
          <button type="button" className="btn btn-sec" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri">
            Send
          </button>
        </div>
      </form>
    </Modal>
  );
};
