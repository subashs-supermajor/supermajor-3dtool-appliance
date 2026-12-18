import { safeLink } from '../../utils/safeLink';
import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { ConfirmationModal } from './ConfirmationModal';
import { RoleBadge } from './RoleBadge';
import { StatusBadge } from './StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../state/store';
import { publishedUrlVisitsApi } from '../../services/api/publishedUrlVisitsApi';
import { PublishedUrlVisit, SafeUser } from '../../types/auth';
import { EditIcon, TrashIcon, CloseIcon, LinkIcon } from '../icons';

interface UserActivityModalProps {
  user: SafeUser;
  /** Super Admin only — Admins see the same data read-only. */
  canManageVisits: boolean;
  onClose: () => void;
}

const formatDateTime = (iso?: string): { date: string; time: string } => {
  if (!iso) return { date: '—', time: '' };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { date: iso, time: '' };
  return {
    date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
  };
};

export const UserActivityModal: React.FC<UserActivityModalProps> = ({ user, canManageVisits, onClose }) => {
  const { currentUser } = useAuth();
  const { showToast } = useStore();

  const [visits, setVisits] = useState<PublishedUrlVisit[]>([]);
  const [editVisit, setEditVisit] = useState<PublishedUrlVisit | null>(null);
  const [editForm, setEditForm] = useState({ projectName: '', publishedUrl: '' });
  const [deleteVisit, setDeleteVisit] = useState<PublishedUrlVisit | null>(null);


  const load = () => {
    if (!currentUser) return;
    try {
      const list = publishedUrlVisitsApi.listVisitsForUser(currentUser, user.id);
      // Newest visit first.
      list.sort((a, b) => new Date(b.visitedAt).getTime() - new Date(a.visitedAt).getTime());
      setVisits(list);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  const isOnline = user.onlineStatus === 'ONLINE';

  const handleSaveEdit = () => {
    if (!currentUser || !editVisit) return;
    try {
      publishedUrlVisitsApi.updateVisit(currentUser, editVisit.id, {
        projectName: editForm.projectName,
        publishedUrl: editForm.publishedUrl,
      });
      showToast('Published URL record updated');
      setEditVisit(null);
      load();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleConfirmDelete = () => {
    if (!currentUser || !deleteVisit) return;
    try {
      publishedUrlVisitsApi.deleteVisit(currentUser, deleteVisit.id);
      showToast('Published URL visit record deleted');
      load();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const lastLogin = formatDateTime(user.lastLoginAt);
  const lastLogout = formatDateTime(user.lastLogoutAt);

  return (
    <>
      <Modal isOpen onClose={onClose}>
        <div className="mhead">
          <h3>
            {user.firstName} {user.lastName} — Activity
          </h3>
          <button type="button" className="btn btn-gh" style={{ padding: '4px' }} onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="mbody" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          {/* USER INFORMATION */}
          <div style={{ marginBottom: '18px' }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', marginBottom: '8px' }}>
              User Information
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: '13px' }}>
              <div><span style={{ color: 'var(--ink-3)' }}>Name:</span> {user.firstName} {user.lastName}</div>
              <div><span style={{ color: 'var(--ink-3)' }}>Username:</span> <span className="mono">{user.username || '—'}</span></div>
              <div><span style={{ color: 'var(--ink-3)' }}>Email:</span> {user.email}</div>
              <div><span style={{ color: 'var(--ink-3)' }}>Role:</span> <RoleBadge role={user.roleType} /></div>
              <div><span style={{ color: 'var(--ink-3)' }}>Account Status:</span> <StatusBadge status={user.status} /></div>
              <div>
                <span style={{ color: 'var(--ink-3)' }}>Presence:</span>{' '}
                <span
                  className="badge-status"
                  style={{
                    background: isOnline ? 'var(--green-bg)' : 'var(--sunken)',
                    color: isOnline ? 'var(--green)' : 'var(--ink-3)',
                  }}
                >
                  <span className="dot" style={{ background: isOnline ? 'var(--green)' : 'var(--ink-3)' }} />
                  {isOnline ? 'ONLINE' : 'OFFLINE'}
                </span>
              </div>
            </div>
          </div>

          {/* LOGIN INFORMATION */}
          <div style={{ marginBottom: '18px' }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', marginBottom: '8px' }}>
              Login Information
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', fontSize: '13px' }}>
              <div>
                <span style={{ color: 'var(--ink-3)' }}>Last Login:</span>{' '}
                {lastLogin.date}{lastLogin.time ? ` · ${lastLogin.time}` : ''}
              </div>
              <div>
                <span style={{ color: 'var(--ink-3)' }}>Last Logout:</span>{' '}
                {user.lastLogoutAt ? `${lastLogout.date} · ${lastLogout.time}` : '—'}
              </div>
            </div>
          </div>

          {/* PUBLISHED URL HISTORY */}
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', marginBottom: '8px' }}>
              Published URL History ({visits.length})
            </div>
            {visits.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--ink-3)', padding: '12px 0' }}>
                No published pages opened by this user yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {visits.map((v, i) => {
                  const dt = formatDateTime(v.visitedAt);
                  return (
                    <div
                      key={v.id}
                      style={{
                        border: '1px solid var(--line, rgba(0,0,0,0.08))',
                        borderRadius: '8px',
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '13px' }}>
                          {i + 1}. {v.projectName}
                        </div>
                        <a
                          href={safeLink(v.publishedUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="mono"
                          style={{ fontSize: '11px', color: 'var(--blue, #3b82f6)', wordBreak: 'break-all' }}
                        >
                          {v.publishedUrl}
                        </a>
                        <div style={{ fontSize: '11px', color: 'var(--ink-3)', marginTop: '2px' }}>
                          {dt.date} · {dt.time}
                          {v.updatedAt !== v.createdAt && <span> (edited)</span>}
                        </div>
                      </div>
                      <a href={safeLink(v.publishedUrl)} target="_blank" rel="noreferrer" className="btn btn-gh" style={{ padding: '4px' }} title="Open">
                        <LinkIcon size={14} />
                      </a>
                      {canManageVisits && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sec"
                            style={{ height: '28px', padding: '0 8px' }}
                            title="Edit record"
                            onClick={() => {
                              setEditVisit(v);
                              setEditForm({ projectName: v.projectName, publishedUrl: v.publishedUrl });
                            }}
                          >
                            <EditIcon size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sec"
                            style={{ height: '28px', padding: '0 8px', color: 'var(--red, #e74c3c)' }}
                            title="Delete record"
                            onClick={() => setDeleteVisit(v)}
                          >
                            <TrashIcon size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div className="mfoot">
          <button type="button" className="btn btn-sec" onClick={onClose}>
            Close
          </button>
        </div>
      </Modal>

      {/* EDIT PUBLISHED URL RECORD (Super Admin only) */}
      {editVisit && (
        <Modal isOpen onClose={() => setEditVisit(null)}>
          <div className="mhead">
            <h3>Edit Published URL Record</h3>
          </div>
          <div className="mbody">
            <p style={{ fontSize: '12px', color: 'var(--ink-3)', marginBottom: '12px' }}>
              Only the project name and URL can be changed. The original visit time, user, and creation date are preserved.
            </p>
            <div className="auth-form-group">
              <label>Project Name</label>
              <div className="auth-input-wrapper">
                <input
                  type="text"
                  value={editForm.projectName}
                  onChange={(e) => setEditForm({ ...editForm, projectName: e.target.value })}
                />
              </div>
            </div>
            <div className="auth-form-group">
              <label>Published URL</label>
              <div className="auth-input-wrapper">
                <input
                  type="text"
                  value={editForm.publishedUrl}
                  onChange={(e) => setEditForm({ ...editForm, publishedUrl: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="mfoot">
            <button type="button" className="btn btn-sec" onClick={() => setEditVisit(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-pri" onClick={handleSaveEdit}>
              Save Changes
            </button>
          </div>
        </Modal>
      )}

      {/* DELETE CONFIRMATION (Super Admin only) */}
      {deleteVisit && (
        <ConfirmationModal
          isOpen
          title="Delete Published URL Visit Record"
          message={`Delete this visit record — ${deleteVisit.projectName} (${deleteVisit.publishedUrl}) visited on ${formatDateTime(deleteVisit.visitedAt).date} at ${formatDateTime(deleteVisit.visitedAt).time}? This only removes this history entry — the published project, its S3 files, and the user's account are not affected.`}
          confirmLabel="Delete Record"
          isDanger
          onConfirm={handleConfirmDelete}
          onClose={() => setDeleteVisit(null)}
        />
      )}
    </>
  );
};
