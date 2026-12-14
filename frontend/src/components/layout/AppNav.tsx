import React from 'react';
import { HelpMenu } from '../common/HelpMenu';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { RoleBadge } from '../common/RoleBadge';
import { SearchIcon, BoxIcon, LogOutIcon, ChevronLeftIcon, ChevronRightIcon } from '../icons';

interface AppNavProps {
  onSearch?: (q: string) => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export const AppNav: React.FC<AppNavProps> = ({ onSearch, sidebarOpen = true, onToggleSidebar }) => {
  const { currentUser, logout, role } = useAuth();
  const navigate = useNavigate();

  const getDashboardPath = () => {
    if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
    if (role === 'ADMIN') return '/admin/dashboard';
    return '/projects';
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const userDisplayName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.username || currentUser.email?.split('@')[0] || 'User'
    : 'User';

  const initials = currentUser
    ? (currentUser.firstName && currentUser.lastName
        ? `${currentUser.firstName[0]}${currentUser.lastName[0]}`
        : (currentUser.firstName || currentUser.username || currentUser.email || 'U').slice(0, 2)
      ).toUpperCase()
    : 'U';

  const roleLabel =
    role === 'SUPER_ADMIN' ? 'Super Admin' : role === 'ADMIN' ? 'Admin' : 'Client / User';

  return (
    <header className="app-nav">
      {onToggleSidebar && (
        <button
          type="button"
          className="btn btn-gh sidebar-nav-toggle-btn"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          style={{
            width: '32px',
            height: '32px',
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 'var(--r-sm)',
            color: 'var(--ink-2)',
            border: '1px solid var(--line)',
            background: sidebarOpen ? 'transparent' : 'var(--sunken)',
            cursor: 'pointer',
            flexShrink: 0,
            marginRight: '2px',
          }}
        >
          {sidebarOpen ? <ChevronLeftIcon size={18} /> : <ChevronRightIcon size={18} />}
        </button>
      )}

      <Link to={getDashboardPath()} className="app-nav-brand">
        <div className="mark">SM</div>
        <h2>Super Major</h2>
      </Link>

      {role && <RoleBadge role={role} />}

      <div className="sp" />

      <HelpMenu buttonClassName="btn btn-sec notif-bell-plain" />

      <Link
        to="/profile"
        className="user-profile-menu-btn"
        title={`${userDisplayName} — Profile & Security`}
        style={{
          textDecoration: 'none',
          color: 'inherit',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '2px 4px',
          borderRadius: 'var(--r-sm)',
        }}
      >
        <div className="user-avatar-circle" style={{ flexShrink: 0 }}>
          {initials}
        </div>
      </Link>

      <button
        className="btn btn-sec"
        style={{ height: '32px', fontSize: '12px', gap: '6px', color: 'var(--red, #e74c3c)', borderColor: 'rgba(231,76,60,0.3)' }}
        onClick={handleLogout}
        title="Log out"
      >
        <LogOutIcon size={14} />
        <span>Logout</span>
      </button>
    </header>
  );
};
