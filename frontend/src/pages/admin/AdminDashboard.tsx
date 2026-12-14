import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/db/database';
import { useStore } from '../../state/store';
import { usersInScope, liveProjectsInScope, recentActivityInScope } from '../../services/api/workspaceScope';
import {
  UsersIcon,
  BoxIcon,
  FolderIcon,
  PlusIcon,
  CheckCircleIcon,
  ShieldIcon,
  SettingsIcon,
  ArchiveIcon,
  ChartIcon,
} from '../../components/icons';
import { NewProjectModal } from '../../components/modals/NewProjectModal';
import { WorkspaceInvitationsCard } from '../../components/common/WorkspaceInvitationsCard';

export const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { org, projects = [], models = [], budgets = {}, getAllModels, showToast, createProject } = useStore();
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const allModels = models.length > 0 ? models : getAllModels ? getAllModels() : [];

  // This admin's workspace only.
  const orgName = org.name;
  const assignedUsers = currentUser ? usersInScope(currentUser).filter((u) => u.id !== currentUser.id) : [];
  const liveProjects = currentUser ? liveProjectsInScope(currentUser) : [];
  const recentActivity = currentUser ? recentActivityInScope(currentUser, 5) : [];
  const activeUsers = assignedUsers.filter((u) => u.status === 'ACTIVE').length;

  const totalModels = projects.reduce((acc, p) => acc + (p.models ? p.models.length : 0), 0) || allModels.length;
  const storagePct = org ? Math.min(100, (org.storage.u / org.storage.t) * 100) : 25;
  const modelsPct = org ? Math.min(100, (totalModels / (org.models.t || 50)) * 100) : 12;

  const kpis = [
    { label: 'Assigned Creators', value: assignedUsers.length, sub: `${activeUsers} active members`, color: 'blue', icon: <UsersIcon size={16} />, link: '/admin/users' },
    { label: 'Active 3D Projects', value: projects.length, sub: 'Workspace collections', color: 'moss', icon: <FolderIcon size={16} />, link: '/admin/projects' },
    { label: 'Pipeline 3D Models', value: totalModels, sub: 'Interactive GLB assets', color: 'clay', icon: <BoxIcon size={16} />, link: '/projects' },
    { label: 'Live Projects', value: liveProjects.length, sub: 'Published by your workspace', color: 'green', icon: <CheckCircleIcon size={16} />, link: '/admin/projects' },
  ];

  return (
    <div className="admin-content-scroll">
      {/* Header */}
      <div className="phead" style={{ marginBottom: '24px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <span className="chip" style={{ background: 'var(--blue-bg)', color: 'var(--blue)', fontWeight: 600, fontSize: '11px' }}>
              WORKSPACE ADMIN
            </span>
            {orgName && <span className="chip" style={{ fontSize: '11px' }}>{orgName}</span>}
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 600 }}>Workspace Lead Dashboard</h1>
          <div className="sub">Operational oversight for team creators, 3D asset pipelines, and active client projects</div>
        </div>
        <div className="sp" />
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className="btn btn-sec"
            onClick={() => {
              const { projectId, modelId } = createProject('Untitled Project', '', '');
              window.open(`/projects?mode=editor&projectId=${projectId}&modelId=${modelId}`, '_blank');
            }}
          >
            <PlusIcon size={14} />
            <span>New Project</span>
          </button>
          <Link to="/admin/users" className="btn btn-sec">
            <UsersIcon size={14} />
            <span>Manage Team</span>
          </Link>
          <Link to="/projects" className="btn btn-pri">
            <BoxIcon size={14} />
            <span>3D Studio</span>
          </Link>
        </div>
      </div>

      {/* Pending Workspace Invitations */}
      <WorkspaceInvitationsCard />

      {/* KPI Tiles */}
      <div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: '24px' }}>
        {kpis.map((kpi, idx) => {
          const fg = `var(--${kpi.color})`;
          const bg = `var(--${kpi.color}-bg)`;
          return (
            <Link
              key={idx}
              to={kpi.link}
              className="tile"
              style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer', transition: 'transform 0.15s ease' }}
            >
              <div className="ti" style={{ background: bg, color: fg }}>
                {kpi.icon}
              </div>
              <div className="k">{kpi.label}</div>
              <div className="v">{kpi.value}</div>
              <div className="m">{kpi.sub}</div>
            </Link>
          );
        })}
      </div>

      {/* Resource & Quota Allocation Meter */}
      <div className="card" style={{ padding: '18px 20px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div>
            <h3 style={{ fontSize: '14px', fontWeight: 600 }}>Workspace Quota &amp; Cloud Storage</h3>
            <div className="hint">Asset memory, triangle validation budgets, and storage capacity</div>
          </div>
          <span className="chip live">Healthy Pipeline</span>
        </div>

        <div className="grid g3" style={{ gridTemplateColumns: '1fr 1fr 1fr', gap: '20px' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
              <span>Storage Allocation</span>
              <span className="mono">{org?.storage?.u?.toFixed(1) || '6.2'} / {org?.storage?.t || 25} GB</span>
            </div>
            <div className="bar"><i style={{ width: `${storagePct}%`, background: 'var(--moss)' }} /></div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
              <span>3D Models Pipeline</span>
              <span className="mono">{totalModels} / {org?.models?.t || 50} models</span>
            </div>
            <div className="bar"><i style={{ width: `${modelsPct}%`, background: 'var(--blue)' }} /></div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
              <span>Assigned Seats</span>
              <span className="mono">{assignedUsers.length} / {org?.seats?.t || 12} seats</span>
            </div>
            <div className="bar"><i style={{ width: `${Math.min(100, (assignedUsers.length / (org?.seats?.t || 12)) * 100)}%`, background: 'var(--purple)' }} /></div>
          </div>
        </div>
      </div>

      {/* Active Workspace Projects Showcase */}
      <div className="sechead" style={{ marginBottom: '14px' }}>
        <div>
          <h2>Active 3D Asset Projects</h2>
          <div className="hint">Workspace collections and interactive GLTF models</div>
        </div>
        <div className="sp" />
        <Link to="/admin/projects" className="auth-link" style={{ fontSize: '12px' }}>
          Manage all projects &rarr;
        </Link>
      </div>

      <div className="grid g3" style={{ gap: '16px', marginBottom: '24px' }}>
        {projects.map((proj) => {
          const count = (proj.models ? proj.models.length : 0) || allModels.filter((m: any) => m.projectId === proj.id || m.pid === proj.id).length;
          const catName = proj.cat || 'Eyewear';
          const budgetNum = (budgets && budgets[catName]) ? budgets[catName] : 60000;

          return (
            <div key={proj.id} className="card" style={{ padding: '18px', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                <div
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '8px',
                    background: 'var(--sunken)',
                    color: 'var(--ink)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <FolderIcon size={17} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {proj.name}
                  </h3>
                  <div className="hint">{catName} Collection</div>
                </div>
                <span className="chip" style={{ fontSize: '10.5px' }}>{count} {count === 1 ? 'model' : 'models'}</span>
              </div>

              <p style={{ fontSize: '12px', color: 'var(--ink-2)', marginBottom: '16px', flex: 1 }}>
                Triangle budget: <span className="mono">{budgetNum.toLocaleString()}</span>
              </p>

              <div style={{ display: 'flex', gap: '8px' }}>
                <Link
                  to={`/projects?projectId=${encodeURIComponent(proj.id)}`}
                  className="btn btn-pri"
                  style={{ flex: 1, fontSize: '12px', height: '30px', justifyContent: 'center' }}
                >
                  <BoxIcon size={13} />
                  <span>Launch</span>
                </Link>
                <Link
                  to="/admin/projects"
                  className="btn btn-sec"
                  style={{ fontSize: '12px', height: '30px', padding: '0 10px' }}
                >
                  Details
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {/* Team Roster & Recent Activity Grid */}
      <div className="grid g3" style={{ gridTemplateColumns: '1.2fr 1fr', gap: '20px', marginBottom: '24px' }}>
        {/* Workspace Team Roster */}
        <div className="card" style={{ padding: '20px' }}>
          <div className="sechead" style={{ marginBottom: '12px' }}>
            <div>
              <h3 style={{ fontSize: '14px', fontWeight: 600 }}>Your workspace users</h3>
              <div className="hint">{assignedUsers.length} members in workspace</div>
            </div>
            <div className="sp" />
            <Link to="/admin/users" className="btn btn-sec" style={{ height: '26px', fontSize: '11px' }}>
              <span>View All</span>
            </Link>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {assignedUsers.slice(0, 5).map((user) => {
              const initials = `${user.firstName[0] || ''}${user.lastName[0] || ''}`.toUpperCase();
              return (
                <div
                  key={user.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: 'var(--r-sm)',
                    background: 'var(--sunken)',
                  }}
                >
                  <div
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '50%',
                      background: 'var(--ink)',
                      color: '#fff',
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: '11px',
                      fontWeight: 600,
                      flexShrink: 0,
                    }}
                  >
                    {initials}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user.firstName} {user.lastName}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--ink-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user.email}
                    </div>
                  </div>
                  <span className={`chip ${user.status === 'ACTIVE' ? 'live' : ''}`} style={{ fontSize: '10px' }}>
                    {user.status}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Workspace Activity Stream */}
        <div className="card" style={{ padding: '20px' }}>
          <div className="sechead" style={{ marginBottom: '12px' }}>
            <div>
              <h3 style={{ fontSize: '14px', fontWeight: 600 }}>Recent activity</h3>
              <div className="hint">Latest actions by your workspace</div>
            </div>
          </div>

          {recentActivity.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--ink-3)', padding: '8px 0' }}>No activity in your workspace yet.</div>
          ) : (
            <div className="act">
              {recentActivity.map((log) => (
                <div key={log.id} className="actrow">
                  <span
                    className="dot"
                    style={{ background: log.status === 'FAILURE' ? 'var(--red, #B23B2E)' : 'var(--green)' }}
                  />
                  <div style={{ fontSize: '12px' }}>
                    <b>{log.userName || log.userEmail}</b> {log.details || log.action}
                  </div>
                  <span className="t mono">{new Date(log.timestamp).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* New Project Modal */}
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
};

