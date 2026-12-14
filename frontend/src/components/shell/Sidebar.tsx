import React from 'react';
import { Link } from 'react-router-dom';
import {
  HomeIcon,
  GridIcon,
  ArchiveIcon,
  PlusIcon,
  UsersIcon,
  SettingsIcon,
  ShieldIcon,
  BoxIcon,
  TrashIcon,
  ChevronLeftIcon,
} from '../icons';
import { useStore } from '../../state/store';
import { useAuth } from '../../context/AuthContext';

export type MainView = 'home' | 'all' | 'archived' | 'bin' | 'team' | 'settings' | 'profile' | 'upload' | 'project';

interface SidebarProps {
  currentView: MainView;
  selectedProjectId: string | null;
  onNavigate: (view: MainView, projectId?: string | null) => void;
  onOpenNewProject: () => void;
  collapsed?: boolean;
  onToggle?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  selectedProjectId,
  onNavigate,
  onOpenNewProject,
  collapsed = false,
  onToggle,
}) => {
  const { org, projects, archived, teamMembers, recycleBin } = useStore();
  const { role, currentUser } = useAuth();

  const userDisplayName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.username || currentUser.email?.split('@')[0] || 'User'
    : 'User';

  const getDashboardPath = () => {
    if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
    if (role === 'ADMIN') return '/admin/dashboard';
    return '/projects';
  };

  const totalModels = projects.reduce((acc, p) => acc + p.models.length, 0);
  const storagePct = Math.min(100, (org.storage.u / org.storage.t) * 100);
  const modelsPct = Math.min(100, (totalModels / org.models.t) * 100);

  return (
    <aside className={`side ${collapsed ? 'collapsed' : ''}`}>
      <div className="side-h">
        <Link to={getDashboardPath()} style={{ display: 'block', marginBottom: '12px', textDecoration: 'none' }}>
          <img src="/Super Major Black.webp" alt="Super Major" style={{ height: '22px', width: 'auto', display: 'block' }} />
        </Link>
        <h2 title={userDisplayName} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {userDisplayName}
        </h2>
        <div className="p" title={org.name || 'Studio workspace'} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {org.name || 'Studio workspace'}
        </div>
      </div>

      <nav className="side-n" aria-label="Workspace">
        {collapsed && (
          <Link
            to={getDashboardPath()}
            title="Super Major"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '4px 0 10px', textDecoration: 'none' }}
          >
            <span className="brand-mark">SM</span>
          </Link>
        )}
        <button
          className={`sn ${currentView === 'home' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'home' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('home', null)}
          title="Home"
        >
          <HomeIcon size={15} />
          <span>Home</span>
        </button>

        <button
          className={`sn ${currentView === 'all' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'all' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('all', null)}
          title="All models"
        >
          <GridIcon size={15} />
          <span>All models</span>
          <span className="ct">{totalModels}</span>
        </button>

        <button
          className={`sn ${currentView === 'archived' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'archived' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('archived', null)}
          title="Archived"
        >
          <ArchiveIcon size={15} />
          <span>Archived</span>
          <span className="ct">{archived.length}</span>
        </button>

        <button
          className={`sn ${currentView === 'bin' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'bin' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('bin', null)}
          title="Recycle bin"
        >
          <TrashIcon size={15} />
          <span>Recycle bin</span>
          <span className="ct">{recycleBin.length}</span>
        </button>

        <button
          className={`sn ${currentView === 'team' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'team' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('team', null)}
          title="Team members"
        >
          <UsersIcon size={15} />
          <span>Team members</span>
          <span className="ct">{teamMembers.length}</span>
        </button>

        <button
          className={`sn ${currentView === 'profile' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'profile' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('profile', null)}
          title="Profile & Security"
        >
          <ShieldIcon size={15} />
          <span>Profile &amp; Security</span>
        </button>

        <button
          className={`sn ${currentView === 'settings' && !selectedProjectId ? 'on' : ''}`}
          aria-current={currentView === 'settings' && !selectedProjectId ? 'page' : undefined}
          onClick={() => onNavigate('settings', null)}
          title="Settings"
        >
          <SettingsIcon size={15} />
          <span>Settings</span>
        </button>
      </nav>
    </aside>
  );
};
