import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { RoleSelect, OrganizationSelect } from '../../components/common/AccountFields';
import { usersApi } from '../../services/api/usersApi';
import { db } from '../../services/db/database';
import { SafeUser, UserStatus, RoleType } from '../../types/auth';
import { RoleBadge } from '../../components/common/RoleBadge';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/common/Modal';
import { ConfirmationModal } from '../../components/common/ConfirmationModal';
import { UserActivityModal } from '../../components/common/UserActivityModal';
import { Menu } from '../../components/common/Menu';
import { MenuItem } from '../../types';
import { useStore } from '../../state/store';
import {
  SearchIcon,
  PlusIcon,
  DownloadIcon,
  MoreVerticalIcon,
  LockIcon,
  CheckCircleIcon,
  AlertTriangleIcon,
  EyeIcon,
  ChevronDownIcon,
  EditIcon,
  TrashIcon,
} from '../../components/icons';

export const SuperAdminUsersPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { showToast } = useStore();

  const [users, setUsers] = useState<SafeUser[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editUser, setEditUser] = useState<SafeUser | null>(null);
  const [resetPwUser, setResetPwUser] = useState<SafeUser | null>(null);
  const [deleteUser, setDeleteUser] = useState<SafeUser | null>(null);
  const [activityUser, setActivityUser] = useState<SafeUser | null>(null);

  // Actions dropdown
  const [actionMenuUser, setActionMenuUser] = useState<SafeUser | null>(null);
  const [actionAnchorEl, setActionAnchorEl] = useState<HTMLElement | null>(null);

  const getActionMenuItems = (u: SafeUser): MenuItem[] => {
    const isSuperAdminSelf = u.roleType === 'SUPER_ADMIN' && u.id === currentUser?.id;
    const items: MenuItem[] = [
      {
        text: 'View details',
        icon: <EyeIcon size={14} />,
        run: () => setActivityUser(u),
      },
      {
        text: 'Edit user',
        icon: <EditIcon size={14} />,
        run: () => setEditUser(u),
      },
      {
        text: 'Reset password',
        icon: <LockIcon size={14} />,
        run: () => setResetPwUser(u),
      },
    ];

    if (!isSuperAdminSelf) {
      items.push({
        text: u.status === 'ACTIVE' ? 'Suspend user' : 'Activate user',
        icon: <AlertTriangleIcon size={14} />,
        danger: u.status === 'ACTIVE',
        run: () => handleStatusToggle(u),
      });

      items.push({ sep: true });
      items.push({
        text: 'Delete user',
        icon: <TrashIcon size={14} />,
        danger: true,
        run: () => setDeleteUser(u),
      });
    }

    return items;
  };

  // Form states
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    roleType: 'USER' as RoleType,
    roleId: 'role_user',
    organizationId: '',
    jobTitle: '',
    password: '',
    status: 'ACTIVE' as UserStatus,
  });

  const [newPassword, setNewPassword] = useState('');

  const loadUsers = async () => {
    if (!currentUser) return;
    try {
      const res = await usersApi.listUsers(currentUser, {
        search,
        role: roleFilter,
        status: statusFilter,
      });
      setUsers(res.users);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [search, roleFilter, statusFilter]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    try {
      await usersApi.createUser(currentUser, formData);
      showToast('User created successfully');
      setCreateModalOpen(false);
      setFormData({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        roleType: 'USER',
        roleId: 'role_user',
        organizationId: '',
        jobTitle: '',
        password: '',
        status: 'ACTIVE',
      });
      loadUsers();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !editUser) return;
    try {
      await usersApi.updateUser(currentUser, editUser.id, {
        firstName: editUser.firstName,
        lastName: editUser.lastName,
        jobTitle: editUser.jobTitle,
        organizationId: editUser.organizationId,
        roleId: editUser.roleId,
      });
      showToast('User updated');
      setEditUser(null);
      loadUsers();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleStatusToggle = async (user: SafeUser) => {
    if (!currentUser) return;
    const targetStatus: UserStatus = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await usersApi.setUserStatus(currentUser, user.id, targetStatus);
      showToast(`User status updated to ${targetStatus}`);
      loadUsers();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleResetPassword = async () => {
    if (!currentUser || !resetPwUser || !newPassword) return;
    try {
      await usersApi.resetUserPassword(currentUser, resetPwUser.id, newPassword);
      showToast(`Password reset for ${resetPwUser.email}`);
      setResetPwUser(null);
      setNewPassword('');
      loadUsers();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleDeleteUser = async () => {
    if (!currentUser || !deleteUser) return;
    try {
      await usersApi.deleteUser(currentUser, deleteUser.id);
      showToast('User account deleted');
      setDeleteUser(null);
      loadUsers();
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const handleExportCsv = () => {
    if (!currentUser) return;
    const csv = usersApi.exportUsersCsv(currentUser);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `supermajor_users_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast('Exported user directory to CSV');
  };




  return (
    <div className="admin-content-scroll">
      <div className="phead" style={{ marginBottom: '20px' }}>
        <div>
          <h1>User Directory</h1>
          <div className="sub">Manage user accounts, roles, access permissions, and session lifecycles</div>
        </div>
        <div className="sp" />
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="btn btn-sec" onClick={handleExportCsv}>
            <DownloadIcon size={14} />
            <span>Export CSV</span>
          </button>
          <button className="btn btn-pri" onClick={() => setCreateModalOpen(true)}>
            <PlusIcon size={14} />
            <span>Create User</span>
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="data-table-container">
        <div className="data-table-header" style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flex: 1, minWidth: '240px', flexWrap: 'wrap' }}>
            <div className="app-nav-search" style={{ maxWidth: '280px', flex: 1 }}>
              <SearchIcon size={14} />
              <input
                type="search"
                placeholder="Search users by name, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {/* All Roles Select with Dropdown Arrow */}
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                title="Filter by role"
                style={{
                  height: '34px',
                  paddingLeft: '12px',
                  paddingRight: '28px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  minWidth: '133px',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Roles</option>
                <option value="SUPER_ADMIN">Super Admin</option>
                <option value="ADMIN">Admin</option>
                <option value="USER">Client / Creator</option>
              </select>
              <ChevronDownIcon
                size={12}
                style={{
                  position: 'absolute',
                  right: '9px',
                  pointerEvents: 'none',
                  color: 'var(--ink-2)',
                }}
              />
            </div>

            {/* All Statuses Select with Dropdown Arrow */}
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                title="Filter by status"
                style={{
                  height: '34px',
                  paddingLeft: '12px',
                  paddingRight: '28px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  minWidth: '163px',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Status</option>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="LOCKED">Locked</option>
                <option value="PENDING_VERIFICATION">Pending Verification</option>
              </select>
              <ChevronDownIcon
                size={12}
                style={{
                  position: 'absolute',
                  right: '9px',
                  pointerEvents: 'none',
                  color: 'var(--ink-2)',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ fontSize: '12px', color: 'var(--ink-3)' }}>
              Showing <b>{users.length}</b> accounts
            </div>
          </div>
        </div>

        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '40px' }}>
                  <input
                    type="checkbox"
                    checked={selectedUserIds.length > 0 && selectedUserIds.length === users.length}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedUserIds(users.map((u) => u.id));
                      else setSelectedUserIds([]);
                    }}
                  />
                </th>
                <th>User</th>
                <th>Role</th>
                <th>Organization</th>
                <th>Status</th>
                <th>Login</th>
                <th>Logout</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '36px', color: 'var(--ink-3)' }}>
                    No users found matching your filter criteria.
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedUserIds.includes(user.id)}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedUserIds([...selectedUserIds, user.id]);
                          else setSelectedUserIds(selectedUserIds.filter((id) => id !== user.id));
                        }}
                      />
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div className="user-avatar-circle" style={{ background: 'var(--sunken)', color: 'var(--ink)' }}>
                          {user.firstName[0]}
                          {user.lastName[0]}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span>{user.firstName} {user.lastName}</span>
                            {user.username && (
                              <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-3)', fontWeight: 400 }}>
                                @{user.username}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <RoleBadge role={user.roleType} />
                    </td>
                    <td>
                      <span style={{ fontSize: '12px' }}>{user.organizationName || '—'}</span>
                    </td>
                    <td>
                      <StatusBadge status={user.status} onlineStatus={user.onlineStatus} />
                    </td>
                    <td>
                      <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                        {user.lastLoginAt || 'Never'}
                      </span>
                    </td>
                    <td>
                      <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                        {user.lastLogoutAt || '—'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-sec"
                        style={{
                          height: '28px',
                          padding: '0 10px',
                          fontSize: '12px',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          borderRadius: 'var(--r-sm)',
                        }}
                        title="Actions menu"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (actionMenuUser?.id === user.id) {
                            setActionMenuUser(null);
                            setActionAnchorEl(null);
                          } else {
                            setActionMenuUser(user);
                            setActionAnchorEl(e.currentTarget);
                          }
                        }}
                      >
                        <span>Actions</span>
                        <ChevronDownIcon size={12} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {/* Actions Dropdown Menu */}
          {actionMenuUser && (
            <Menu
              isOpen={Boolean(actionMenuUser && actionAnchorEl)}
              anchorEl={actionAnchorEl}
              align="right"
              items={getActionMenuItems(actionMenuUser)}
              onClose={() => {
                setActionMenuUser(null);
                setActionAnchorEl(null);
              }}
            />
          )}
        </div>
      </div>

      {/* CREATE USER MODAL */}
      <Modal isOpen={createModalOpen} onClose={() => setCreateModalOpen(false)}>
        <form onSubmit={handleCreateSubmit}>
          <div className="mhead">
            <h3>Create New User Account</h3>
          </div>
          <div className="mbody">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="auth-form-group">
                <label>First Name</label>
                <div className="auth-input-wrapper">
                  <input
                    type="text"
                    required
                    value={formData.firstName}
                    onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  />
                </div>
              </div>
              <div className="auth-form-group">
                <label>Last Name</label>
                <div className="auth-input-wrapper">
                  <input
                    type="text"
                    required
                    value={formData.lastName}
                    onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="auth-form-group">
              <label>Work Email</label>
              <div className="auth-input-wrapper">
                <input
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div className="auth-form-group">
                <label htmlFor="new-user-role">Role</label>
                <RoleSelect
                  id="new-user-role"
                  value={formData.roleId}
                  onChange={(roleId) => setFormData({ ...formData, roleId })}
                />
              </div>

              <div className="auth-form-group">
                <label htmlFor="new-user-org">Workspace</label>
                <OrganizationSelect
                  id="new-user-org"
                  value={formData.organizationId}
                  onChange={(organizationId) => setFormData({ ...formData, organizationId })}
                />
              </div>
            </div>

            <div className="auth-form-group">
              <label>Temporary Password</label>
              <div className="auth-input-wrapper">
                <input
                  type="text"
                  required
                  placeholder="e.g. TempPass@2026"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="mfoot">
            <button type="button" className="btn btn-sec" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-pri">
              Create User
            </button>
          </div>
        </form>
      </Modal>

      {/* EDIT USER MODAL */}
      {editUser && (
        <Modal isOpen={Boolean(editUser)} onClose={() => setEditUser(null)}>
          <form onSubmit={handleEditSubmit}>
            <div className="mhead">
              <h3>Edit User: {editUser.email}</h3>
            </div>
            <div className="mbody">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="auth-form-group">
                  <label>First Name</label>
                  <div className="auth-input-wrapper">
                    <input
                      type="text"
                      value={editUser.firstName}
                      onChange={(e) => setEditUser({ ...editUser, firstName: e.target.value })}
                    />
                  </div>
                </div>
                <div className="auth-form-group">
                  <label>Last Name</label>
                  <div className="auth-input-wrapper">
                    <input
                      type="text"
                      value={editUser.lastName}
                      onChange={(e) => setEditUser({ ...editUser, lastName: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="auth-form-group">
                <label htmlFor="edit-user-role">Role</label>
                <RoleSelect
                  id="edit-user-role"
                  value={editUser.roleId}
                  disabled={editUser.id === currentUser?.id}
                  onChange={(roleId) => setEditUser({ ...editUser, roleId })}
                />
              </div>

              <div className="auth-form-group">
                <label htmlFor="edit-user-org">Workspace</label>
                <OrganizationSelect
                  id="edit-user-org"
                  value={editUser.organizationId || ''}
                  onChange={(organizationId) => setEditUser({ ...editUser, organizationId })}
                />
              </div>

            </div>
            <div className="mfoot">
              <button type="button" className="btn btn-sec" onClick={() => setEditUser(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-pri">
                Save Changes
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetPwUser && (
        <Modal isOpen={Boolean(resetPwUser)} onClose={() => setResetPwUser(null)}>
          <div className="mhead">
            <h3>Reset Password: {resetPwUser.email}</h3>
          </div>
          <div className="mbody">
            <p style={{ fontSize: '13px', color: 'var(--ink-2)', marginBottom: '14px' }}>
              Setting a new password will immediately revoke all current active sessions on all devices for this account.
            </p>
            <div className="auth-form-group">
              <label>New Password</label>
              <div className="auth-input-wrapper">
                <input
                  type="text"
                  placeholder="Enter new password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
          </div>
          <div className="mfoot">
            <button type="button" className="btn btn-sec" onClick={() => setResetPwUser(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-pri"
              disabled={!newPassword}
              onClick={handleResetPassword}
            >
              Update Password
            </button>
          </div>
        </Modal>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteUser && (
        <ConfirmationModal
          isOpen={Boolean(deleteUser)}
          title="Delete User Account"
          message={`Are you sure you want to permanently delete the account for ${deleteUser.firstName} ${deleteUser.lastName} (${deleteUser.email})? This action cannot be undone.`}
          confirmLabel="Delete User"
          isDanger
          onConfirm={handleDeleteUser}
          onClose={() => setDeleteUser(null)}
        />
      )}

      {/* USER ACTIVITY: login status + Published URL history (Super Admin can edit/delete) */}
      {activityUser && (
        <UserActivityModal
          user={activityUser}
          canManageVisits
          onClose={() => setActivityUser(null)}
        />
      )}
    </div>
  );
};
