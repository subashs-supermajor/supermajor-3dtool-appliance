import React, { useRef, useState } from 'react';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../state/store';
import {
  HomeIcon,
  UsersIcon,
  ArchiveIcon,
  SettingsIcon,
  BoxIcon,
  ChartIcon,
  FolderIcon,
  GridIcon,
  ShieldIcon,
  PlusIcon,
} from '../icons';
import { usersInScope } from '../../services/api/workspaceScope';
import { db } from '../../services/db/database';
import { NewProjectModal } from '../modals/NewProjectModal';
import { InviteMemberModal } from '../modals/InviteMemberModal';

interface AppSidebarProps {
  collapsed?: boolean;
  onToggle?: () => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({ collapsed = false, onToggle }) => {
  const navigate = useNavigate();
  const { role, currentUser, hasPermission } = useAuth();
  const { org, projects, archived, teamMembers, showToast, createProject } = useStore();
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState<string>(org?.name || 'Studio');
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);

  const location = useLocation();
  const userDisplayName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.username || currentUser.email?.split('@')[0] || 'User'
    : 'User';

  const scopedUsers = currentUser ? usersInScope(currentUser) : [];
  const totalUsers = scopedUsers.length;
  const scopedUserIds = new Set(scopedUsers.map((u) => u.id));
  const totalAuditLogs =
    role === 'SUPER_ADMIN'
      ? db.getAuditLogs().length
      : db.getAuditLogs().filter((l) => l.userId && scopedUserIds.has(l.userId)).length;

  const totalModels = projects ? projects.reduce((acc, p) => acc + (p.models ? p.models.length : 0), 0) : 0;
  const storagePct = org ? Math.min(100, (org.storage.u / org.storage.t) * 100) : 25;
  const modelsPct = org ? Math.min(100, (totalModels / org.models.t) * 100) : 10;


  // For CLIENT / USER role, render the exact fixed Studio Sidebar + Rail
  if (role === 'USER') {
    return (
      <div style={{ display: 'flex', height: '100%', flexShrink: 0 }}>
        {/* Dark Rail */}
        <nav className="rail" aria-label="Workspace team rail">
          <Link
            to="/projects"
            title="Super Major &mdash; Studio"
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
              <img
                src="/fav-icon.webp"
                alt="SuperMajor"
                style={{ width: '28px', height: '28px', borderRadius: '7px', display: 'block' }}
              />
            ) : (
              <img
                src="/Super Major White.webp"
                alt="SuperMajor"
                style={{ height: '20px', width: 'auto', display: 'block' }}
              />
            )}
          </Link>
          <div style={{ height: '6px' }} />

          {/* Dynamic Team Members added to this workspace */}
          {teamMembers.map((member) => (
            <button
              key={member.id}
              className={`ws ${activeMemberId === member.id ? 'on' : ''}`}
              style={{
                background: member.bg || 'var(--blue)',
                fontWeight: 600,
                fontSize: '11px',
                letterSpacing: '-0.5px',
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

          {/* Quick Invite Member Action on Rail */}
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

        {/* Studio Sidebar */}
        <aside className={`side ${collapsed ? 'collapsed' : ''}`} style={{ height: '100%' }}>
          <div className="side-h">
            <Link to="/projects" style={{ display: 'block', marginBottom: '12px', textDecoration: 'none' }}>
              <img src="/Super Major Black.webp" alt="Super Major" style={{ height: '22px', width: 'auto', display: 'block' }} />
            </Link>
            <h2 title={userDisplayName} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {userDisplayName}
            </h2>
            <div className="p">{org.name}</div>
          </div>

          <div className="side-n">
            {collapsed && (
              <Link
                to="/projects"
                title="Super Major"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '4px 0 10px', textDecoration: 'none' }}
              >
                <img src="/fav-icon.webp" alt="Super Major" style={{ width: '28px', height: '28px', borderRadius: '7px', display: 'block' }} />
              </Link>
            )}
            <NavLink
              to="/projects?view=home"
              className={({ isActive }) => `sn ${isActive ? 'on' : ''}`}
              title="Home"
            >
              <HomeIcon size={15} />
              <span>Home</span>
            </NavLink>

            <NavLink
              to="/projects?view=all"
              className="sn"
              title="All models"
            >
              <GridIcon size={15} />
              <span>All models</span>
              <span className="ct">{totalModels}</span>
            </NavLink>

            <NavLink
              to="/projects?view=archived"
              className="sn"
              title="Archived"
            >
              <ArchiveIcon size={15} />
              <span>Archived</span>
              <span className="ct">{archived ? archived.length : 0}</span>
            </NavLink>

            <div style={{ height: '8px' }} />

            <button
              className="sn"
              onClick={() => {
                const { projectId, modelId } = createProject('Untitled Project', '', '');
                window.open(`/projects?mode=editor&projectId=${projectId}&modelId=${modelId}`, '_blank');
              }}
              title="New project"
            >
              <PlusIcon size={15} />
              <span>New project</span>
            </button>

            <NavLink
              to="/projects?view=team"
              className="sn"
              title="Team members"
            >
              <UsersIcon size={15} />
              <span>Team members</span>
              <span className="ct">{org?.seats?.u || 4}</span>
            </NavLink>

            <NavLink
              to="/profile"
              className={({ isActive }) => `sn ${isActive ? 'on' : ''}`}
              title="Profile & Security"
            >
              <ShieldIcon size={15} />
              <span>Profile &amp; Security</span>
            </NavLink>

            <NavLink
              to="/settings"
              className={({ isActive }) => `sn ${isActive ? 'on' : ''}`}
              title="Settings"
            >
              <SettingsIcon size={15} />
              <span>Settings</span>
            </NavLink>
          </div>

          <div className="side-f">
            <div className="meter">
              <span>Storage</span>
              <span className="mono">
                {org?.storage?.u?.toFixed(1) || '6.2'} / {org?.storage?.t || 25} GB
              </span>
            </div>
            <div className="bar">
              <i style={{ width: `${storagePct}%`, background: 'var(--moss)' }} />
            </div>

            <div className="meter" style={{ marginTop: '10px' }}>
              <span>Models</span>
              <span className="mono">
                {totalModels} / {org?.models?.t || 50}
              </span>
            </div>
            <div className="bar">
              <i
                style={{
                  width: `${modelsPct}%`,
                  background: modelsPct > 80 ? 'var(--yellow)' : 'var(--blue)',
                }}
              />
            </div>
          </div>
        </aside>

        <NewProjectModal
          isOpen={newProjectOpen}
          onClose={() => setNewProjectOpen(false)}
          onCreated={(pid) => {
            navigate('/projects');
            showToast('Project created successfully');
          }}
        />
      </div>
    );
  }

  // DEFAULT SUPER ADMIN / ADMIN SIDEBAR
  return (
    <aside className={`app-sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="app-sidebar-nav">
        <Link
          to={role === 'SUPER_ADMIN' ? '/super-admin/dashboard' : '/admin/dashboard'}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            padding: collapsed ? '4px 0 10px' : '6px 8px 12px',
            textDecoration: 'none',
            borderBottom: '1px solid var(--line)',
            marginBottom: '10px',
          }}
          title="Super Major"
        >
          {collapsed ? (
            <img src="/fav-icon.webp" alt="Super Major" style={{ width: '28px', height: '28px', borderRadius: '7px', display: 'block' }} />
          ) : (
            <img src="/Super Major Black.webp" alt="Super Major" style={{ height: '22px', width: 'auto', display: 'block' }} />
          )}
        </Link>

        {/* {onToggle && !collapsed && (
          <div
            className="sidebar-top-header"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '2px 8px 8px',
              borderBottom: '1px solid var(--line)',
              marginBottom: '10px',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>
              {role === 'SUPER_ADMIN' ? 'Governance' : 'Workspace'}
            </span>
          </div>
        )} */}

        {/* SUPER ADMIN SIDEBAR */}
        {role === 'SUPER_ADMIN' && (
          <>
            {!onToggle && (
              <div className="sidebar-heading">
                Governance
              </div>
            )}
            <NavLink
              to="/super-admin/dashboard"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Dashboard"
            >
              <HomeIcon size={15} />
              <span>Dashboard</span>
            </NavLink>

            <NavLink
              to="/super-admin/users"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="User Directory"
            >
              <UsersIcon size={15} />
              <span>User Directory</span>
              <span className="badge-count">{totalUsers}</span>
            </NavLink>

            <NavLink
              to="/super-admin/admins"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Administrators"
            >
              <ShieldIcon size={15} />
              <span>Administrators</span>
            </NavLink>

            <NavLink
              to="/admin/projects"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Workspace Projects"
            >
              <FolderIcon size={15} />
              <span>Workspace Projects</span>
            </NavLink>

            <NavLink
              to="/super-admin/roles"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Roles & Permissions"
            >
              <ArchiveIcon size={15} />
              <span>Roles &amp; Permissions</span>
            </NavLink>

            <NavLink
              to="/super-admin/audit-logs"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Audit Logs"
            >
              <ChartIcon size={15} />
              <span>Audit Logs</span>
              <span className="badge-count">{totalAuditLogs}</span>
            </NavLink>

            <div className="sidebar-heading" style={{ marginTop: '14px' }}>
              Platform
            </div>
            <NavLink
              to="/super-admin/settings"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="System Settings"
            >
              <SettingsIcon size={15} />
              <span>System Settings</span>
            </NavLink>

            <NavLink
              to="/settings"
              className={() => `sidebar-link ${location.pathname === '/settings' || location.pathname === '/super-admin/workspace-settings' ? 'active' : ''}`}
              title="Workspace Settings"
            >
              <SettingsIcon size={15} />
              <span>Workspace Settings</span>
            </NavLink>

            <NavLink
              to="/profile"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="My Profile"
            >
              <UsersIcon size={15} />
              <span>My Profile</span>
            </NavLink>

            <NavLink
              to="/projects"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="3D Asset Studio"
            >
              <BoxIcon size={15} />
              <span>3D Asset Studio</span>
            </NavLink>
          </>
        )}

        {/* ADMIN SIDEBAR */}
        {role === 'ADMIN' && (
          <>
            <div className="sidebar-heading">
              Workspace
            </div>
            <NavLink
              to="/admin/dashboard"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Dashboard"
            >
              <HomeIcon size={15} />
              <span>Dashboard</span>
            </NavLink>

            {hasPermission('users', 'view') && (
            <NavLink
              to="/admin/users"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Assigned Users"
            >
              <UsersIcon size={15} />
              <span>Assigned Users</span>
            </NavLink>
            )}

            {hasPermission('projects', 'view') && (
            <NavLink
              to="/admin/projects"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Workspace Projects"
            >
              <FolderIcon size={15} />
              <span>Workspace Projects</span>
            </NavLink>
            )}

            {hasPermission('reports', 'view') && (
            <NavLink
              to="/admin/audit-logs"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Audit Logs"
            >
              <ChartIcon size={15} />
              <span>Audit Logs</span>
              <span className="badge-count">{totalAuditLogs}</span>
            </NavLink>
            )}


            <NavLink
              to="/projects"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="3D Model Studio"
            >
              <BoxIcon size={15} />
              <span>3D Model Studio</span>
            </NavLink>

            <NavLink
              to="/profile"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Profile & Security"
            >
              <ShieldIcon size={15} />
              <span>Profile &amp; Security</span>
            </NavLink>

            <NavLink
              to="/settings"
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              title="Settings"
            >
              <SettingsIcon size={15} />
              <span>Settings</span>
            </NavLink>
          </>
        )}
      </div>

      <div className="app-sidebar-footer" style={{ padding: '12px 14px', borderTop: '1px solid var(--line)', fontSize: '11px', color: 'var(--ink-3)' }}>
        <div>Org: <b>{org.name}</b></div>
        <div style={{ marginTop: '2px' }}>Role: <span className="mono">{role}</span></div>
      </div>
    </aside>
  );
};
