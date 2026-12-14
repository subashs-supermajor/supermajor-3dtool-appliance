import React from 'react';
import { useNavigate } from 'react-router-dom';
import { SearchIcon, UploadIcon, PlusIcon, LogOutIcon, ChevronLeftIcon, ChevronRightIcon } from '../icons';
import { MainView } from './Sidebar';
import { useStore } from '../../state/store';
import { useAuth } from '../../context/AuthContext';
import { NotificationBell } from '../common/NotificationBell';
import { HelpMenu } from '../common/HelpMenu';

interface HeaderProps {
  currentView: MainView;
  selectedProjectId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNavigate: (view: MainView, projectId?: string | null) => void;
  onOpenUpload: () => void;
  onOpenNewProject: () => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  selectedProjectId,
  searchQuery,
  onSearchChange,
  onNavigate,
  onOpenUpload,
  onOpenNewProject,
  sidebarOpen = true,
  onToggleSidebar,
}) => {
  const { projects, showToast, findProject } = useStore();
  const { logout, currentUser } = useAuth();
  const navigate = useNavigate();
  const currentProject = projects.find((p) => p.id === selectedProjectId) || (findProject && selectedProjectId ? findProject(selectedProjectId) : null);

  const userDisplayName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.username || currentUser.email?.split('@')[0] || 'User'
    : 'User';

  const handleLogout = async () => {
    await logout();
    showToast('Logged out successfully');
    navigate('/login');
  };

  const renderBreadcrumb = () => {
    if (selectedProjectId && currentProject) {
      if (currentView === 'upload') {
        return (
          <>
            <button onClick={() => onNavigate('home', null)}>Home</button>
            <span>/</span>
            <button onClick={() => onNavigate('project', selectedProjectId)}>{currentProject.name}</button>
            <span>/</span>
            <b>Upload</b>
          </>
        );
      }
      return (
        <>
          <button onClick={() => onNavigate('home', null)}>Home</button>
          <span>/</span>
          <b>{currentProject.name}</b>
        </>
      );
    }

    switch (currentView) {
      case 'home':
        return <b>Home</b>;
      case 'all':
        return <b>All models</b>;
      case 'archived':
        return <b>Archived</b>;
      case 'bin':
        return <b>Recycle bin</b>;
      case 'team':
        return <b>Team members</b>;
      case 'settings':
        return <b>Settings</b>;
      case 'profile':
        return <b>Profile &amp; Security</b>;
      case 'upload':
        return (
          <>
            <button onClick={() => onNavigate('home', null)}>Home</button>
            <span>/</span>
            <b>Upload</b>
          </>
        );
      default:
        return <b>Home</b>;
    }
  };

  return (
    <header className="chead">
      {onToggleSidebar && (
        <button
          type="button"
          className="btn btn-gh sidebar-toggle-btn"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          style={{
            width: '30px',
            height: '30px',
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
            marginRight: '6px',
          }}
        >
          {sidebarOpen ? <ChevronLeftIcon size={16} /> : <ChevronRightIcon size={16} />}
        </button>
      )}

      <nav className="crumb" aria-label="Breadcrumb">
        {renderBreadcrumb()}
      </nav>

      <div className="sp" />

      <div className="search">
        <SearchIcon size={14} />
        <input
          type="search"
          placeholder="Search workspace…"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      {/* <button className="btn btn-sec" onClick={onOpenUpload}>
        <UploadIcon size={14} />
        <span>Upload</span>
      </button> */}

      <button className="btn btn-pri" onClick={onOpenNewProject}>
        <PlusIcon size={14} />
        <span>New project</span>
      </button>

      <div className="hdr-icon-pair">
        <NotificationBell buttonClassName="btn btn-sec notif-bell-plain" />
        <HelpMenu buttonClassName="btn btn-sec notif-bell-plain" />
      </div>

      <button
        className="btn btn-sec"
        style={{ color: 'var(--red, #e74c3c)', borderColor: 'rgba(231,76,60,0.3)' }}
        onClick={handleLogout}
        title="Log out of Super Major"
      >
        {/* <LogOutIcon size={14} /> */}
        <span>Logout</span>
      </button>
    </header>
  );
};
