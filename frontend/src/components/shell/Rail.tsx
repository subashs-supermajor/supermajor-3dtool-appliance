import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { PlusIcon } from '../icons';
import { UserBadge } from '../common/UserBadge';
import { useStore } from '../../state/store';
import { useAuth } from '../../context/AuthContext';
import { InviteMemberModal } from '../modals/InviteMemberModal';

interface RailProps {
  currentOrg: string;
  onSelectOrg: (orgName: string) => void;
  onSelectMember?: (memberId: string) => void;
  onOpenProfile?: () => void;
  collapsed?: boolean;
}

export const Rail: React.FC<RailProps> = ({ currentOrg, onSelectOrg, onOpenProfile, collapsed = true }) => {
  const { teamMembers, showToast } = useStore();
  const { currentUser, role } = useAuth();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);

  const getDashboardPath = () => {
    if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
    if (role === 'ADMIN') return '/admin/dashboard';
    return '/projects';
  };

  return (
    <nav className="rail" aria-label="Workspace team rail">
      {/* <Link
        to={getDashboardPath()}
        title="Super Major - Return to Dashboard"
        style={{
          textDecoration: 'none',
          color: '#fff',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'transform 0.15s ease',
        }}
      >
        {collapsed ? (
          <span className="brand-mark">SM</span>
        ) : (
          <span className="brand-name">Super Major</span>
        )}
      </Link> */}
      <div style={{ height: '6px' }} />

      {/* Signed-in user profile badge above the invite (+) button */}
      <UserBadge
        onClick={onOpenProfile}
        title={
          [currentUser?.firstName, currentUser?.lastName].filter(Boolean).join(' ').trim() ||
          currentUser?.username ||
          currentUser?.email ||
          'Profile & Security'
        }
      />

      {/* Accepted workspace collaborators who joined via invite */}
      {teamMembers
        .filter(
          (member) =>
            member.status !== 'Invited' &&
            member.email.toLowerCase() !== (currentUser?.email || '').toLowerCase()
        )
        .map((member) => (
          <button
            key={member.id}
            className={`ws ${activeMemberId === member.id ? 'on' : ''}`}
            style={{
              background: member.bg || 'var(--blue)',
              fontWeight: 600,
              fontSize: '11px',
              letterSpacing: '-0.5px',
              position: 'relative',
            }}
            title={`${member.name} (${member.role}) — ${member.email}`}
            onClick={() => {
              setActiveMemberId(member.id);
              showToast(`${member.name} (${member.role}) · ${member.email}`);
            }}
          >
            {member.initial}
          </button>
        ))}

      {/* Quick Invite Member Action on Rail (below profile & collaborator badges) */}
      <button
        className="ws"
        style={{
          background: 'transparent',
          border: '1px dashed rgba(255,255,255,0.3)',
          color: 'rgba(255,255,255,0.7)',
          fontSize: '14px',
          display: 'grid',
          placeItems: 'center',
          cursor: 'pointer',
        }}
        title="Invite new team member to workspace"
        onClick={() => setInviteOpen(true)}
      >
        +
      </button>

      <div className="sp" />

      <InviteMemberModal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
      />
    </nav>
  );
};

