import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { auditApi } from '../../services/api/auditApi';
import { usersApi } from '../../services/api/usersApi';
import { AuditLog, SafeUser } from '../../types/auth';
import { useStore } from '../../state/store';
import {
  SearchIcon,
  DownloadIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '../../components/icons';

/** Login/logout events are stored as LOGIN_SUCCESS/LOGOUT for backward compatibility
 *  with existing records and other consumers — display them as LOGIN/LOGOUT per spec. */
const displayAction = (action: string): string => (action === 'LOGIN_SUCCESS' ? 'LOGIN' : action);

export const SuperAdminAuditLogsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { showToast } = useStore();
  const isSuperAdmin = currentUser?.roleType === 'SUPER_ADMIN';

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<SafeUser[]>([]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [userFilter, setUserFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [pageSize, setPageSize] = useState<number>(20);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const loadLogs = async () => {
    if (!currentUser) return;
    try {
      const res = await auditApi.listAuditLogs(currentUser, {
        search,
        action: actionFilter,
        status: statusFilter,
        role: roleFilter,
        user: userFilter,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        limit: 500,
      });
      setLogs(res.logs);
    } catch (err: any) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [search, actionFilter, statusFilter, roleFilter, userFilter, startDate, endDate]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, actionFilter, statusFilter, roleFilter, userFilter, startDate, endDate, pageSize]);

  // Populate the "User" filter with the role-appropriate scoped directory
  // (usersApi.listUsers already hides Super Admins from Admin callers).
  useEffect(() => {
    if (!currentUser) return;
    usersApi.listUsers(currentUser, { limit: 1000 }).then((res) => setDirectoryUsers(res.users)).catch(() => {});
  }, [currentUser]);

  const handleExportCsv = () => {
    if (!currentUser) return;
    try {
      const csv = auditApi.exportAuditLogsCsv(currentUser);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `supermajor_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      showToast('Exported audit trail to CSV');
    } catch (err: any) {
      showToast(err.message);
    }
  };

  const totalPages = Math.max(1, Math.ceil(logs.length / pageSize));
  const paginatedLogs = logs.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="admin-content-scroll">
      <div className="phead" style={{ marginBottom: '20px' }}>
        <div>
          <h1>Security &amp; Compliance Audit Logs</h1>
          <div className="sub">
            Immutable, append-only audit trail of authentication (login/logout), user operations, and role
            modifications — read only, even for Super Admins.
          </div>
        </div>
        <div className="sp" />
        {isSuperAdmin && (
          <button className="btn btn-sec" onClick={handleExportCsv}>
            <DownloadIcon size={14} />
            <span>Export Audit CSV</span>
          </button>
        )}
      </div>

      <div className="data-table-container">
        {/* Table Filter Header - all in single row */}
        <div
          className="data-table-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'nowrap',
            gap: '12px',
            padding: '12px 16px',
            overflowX: 'auto',
            whiteSpace: 'nowrap',
          }}
        >
          {/* Left: Search, Filters, and Date Range all in single row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'nowrap',
              gap: '8px',
              flexShrink: 0,
            }}
          >
            {/* Search Input */}
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                width: '180px',
                flexShrink: 0,
              }}
            >
              <SearchIcon
                size={13}
                style={{
                  position: 'absolute',
                  left: '10px',
                  color: 'var(--ink-3)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                placeholder="Search by user, action, IP…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  width: '100%',
                  height: '32px',
                  paddingLeft: '30px',
                  paddingRight: '10px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--bg)',
                  fontSize: '12px',
                  outline: 'none',
                }}
              />
            </div>

            {/* All Users Select with Dropdown Arrow */}
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
              <select
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value)}
                title="Filter by user"
                style={{
                  height: '32px',
                  paddingLeft: '10px',
                  paddingRight: '24px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Users</option>
                {directoryUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username || u.email}
                  </option>
                ))}
              </select>
              <ChevronDownIcon
                size={11}
                style={{
                  position: 'absolute',
                  right: '7px',
                  pointerEvents: 'none',
                  color: 'var(--ink-2)',
                }}
              />
            </div>

            {/* All Roles Select with Dropdown Arrow */}
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                title="Filter by role"
                style={{
                  height: '32px',
                  paddingLeft: '10px',
                  paddingRight: '24px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  minWidth: '110px',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Roles</option>
                <option value="SUPER_ADMIN">Super Admin</option>
                <option value="ADMIN">Admin</option>
                <option value="USER">Client / User</option>
              </select>
              <ChevronDownIcon
                size={11}
                style={{
                  position: 'absolute',
                  right: '7px',
                  pointerEvents: 'none',
                  color: 'var(--ink-2)',
                }}
              />
            </div>

            {/* All Actions Select with Dropdown Arrow */}
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
              <select
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                title="Filter by action"
                style={{
                  height: '32px',
                  paddingLeft: '10px',
                  paddingRight: '24px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  minWidth: '161px',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Actions</option>
                <option value="LOGIN_SUCCESS">Login</option>
                <option value="LOGIN_FAILED">Login Failed</option>
                <option value="LOGOUT">Logout</option>
                <option value="USER_CREATED">User Created</option>
                <option value="USER_SUSPENDED">User Suspended</option>
                <option value="PERMISSIONS_CHANGED">Permissions Changed</option>
                <option value="PASSWORD_RESET_SUCCESS">Password Reset</option>
                <option value="SETTINGS_UPDATED">Settings Updated</option>
              </select>
              <ChevronDownIcon
                size={11}
                style={{
                  position: 'absolute',
                  right: '7px',
                  pointerEvents: 'none',
                  color: 'var(--ink-2)',
                }}
              />
            </div>

            {/* All Statuses Select with Dropdown Arrow */}
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                title="Filter by status"
                style={{
                  height: '32px',
                  paddingLeft: '10px',
                  paddingRight: '24px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  appearance: 'none',
                  WebkitAppearance: 'none',
                  outline: 'none',
                }}
              >
                <option value="ALL">All Status</option>
                <option value="SUCCESS">Success</option>
                <option value="FAILURE">Failure</option>
                <option value="WARNING">Warning</option>
              </select>
              <ChevronDownIcon
                size={11}
                style={{
                  position: 'absolute',
                  right: '7px',
                  pointerEvents: 'none',
                  color: 'var(--ink-2)',
                }}
              />
            </div>

            {/* Date Range Inputs */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              <input
                type="date"
                style={{
                  height: '32px',
                  width: '122px',
                  padding: '0 6px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '11.5px',
                  outline: 'none',
                }}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                title="From date"
              />
              <span style={{ fontSize: '11px', color: 'var(--ink-3)', margin: '0 1px' }}>to</span>
              <input
                type="date"
                style={{
                  height: '32px',
                  width: '122px',
                  padding: '0 6px',
                  borderRadius: 'var(--r-sm)',
                  border: '1px solid var(--line-2)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  fontSize: '11.5px',
                  outline: 'none',
                }}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                title="To date"
              />
            </div>
          </div>

          {/* Right: Page rows selector & Total count */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ fontSize: '12px', color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>Rows:</span>
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  title="Rows per page"
                  style={{
                    height: '30px',
                    paddingLeft: '8px',
                    paddingRight: '22px',
                    borderRadius: 'var(--r-sm)',
                    border: '1px solid var(--line-2)',
                    background: 'var(--paper)',
                    color: 'var(--ink)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    appearance: 'none',
                    WebkitAppearance: 'none',
                    outline: 'none',
                  }}
                >
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                  <option value={40}>40</option>
                  <option value={50}>50</option>
                </select>
                <ChevronDownIcon
                  size={10}
                  style={{
                    position: 'absolute',
                    right: '6px',
                    pointerEvents: 'none',
                    color: 'var(--ink-2)',
                  }}
                />
              </div>
            </div>

            {/* <div style={{ fontSize: '12px', color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
              Showing <b>{logs.length}</b> events
            </div> */}
          </div>
        </div>

        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Username</th>
                <th>Role</th>
                <th>Action</th>
                <th>Date</th>
                <th>Time</th>
                <th>Resource</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '36px', color: 'var(--ink-3)' }}>
                    No audit records match the current filters.
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const d = new Date(log.timestamp);
                  return (
                    <tr key={log.id}>
                      <td>
                        <div>
                          <div style={{ fontWeight: 600 }}>{log.userName}</div>
                          <div style={{ fontSize: '11px', color: 'var(--ink-3)' }}>{log.userEmail}</div>
                        </div>
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: '12px' }}>{log.username || '—'}</span>
                      </td>
                      <td>
                        <span style={{ fontSize: '12px' }}>{log.role || '—'}</span>
                      </td>
                      <td>
                        <span
                          className="mono"
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color:
                              log.action === 'LOGIN_SUCCESS'
                                ? 'var(--green)'
                                : log.action === 'LOGOUT'
                                ? 'var(--ink-2)'
                                : 'var(--ink)',
                          }}
                        >
                          {displayAction(log.action)}
                        </span>
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: '11px' }}>
                          {d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </span>
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                          {d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: '12px' }}>{log.resource}</span>
                      </td>
                      <td>
                        <span
                          className="badge-status"
                          style={{
                            background:
                              log.status === 'SUCCESS'
                                ? 'var(--green-bg)'
                                : log.status === 'WARNING'
                                ? 'var(--yellow-bg)'
                                : 'var(--red-bg)',
                            color:
                              log.status === 'SUCCESS'
                                ? 'var(--green)'
                                : log.status === 'WARNING'
                                ? 'var(--yellow)'
                                : 'var(--red)',
                          }}
                        >
                          <span
                            className="dot"
                            style={{
                              background:
                                log.status === 'SUCCESS'
                                ? 'var(--green)'
                                : log.status === 'WARNING'
                                ? 'var(--yellow)'
                                : 'var(--red)',
                            }}
                          />
                          {log.status}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: '12px', color: 'var(--ink-2)' }}>{log.details}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div
          className="data-table-footer"
          style={{
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            borderTop: '1px solid var(--line)',
            background: 'var(--paper)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '12px', color: 'var(--ink-3)' }}>Rows per page:</span>
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  title="Rows per page"
                  style={{
                    height: '30px',
                    paddingLeft: '8px',
                    paddingRight: '24px',
                    borderRadius: 'var(--r-sm)',
                    border: '1px solid var(--line-2)',
                    background: 'var(--bg)',
                    color: 'var(--ink)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    appearance: 'none',
                    WebkitAppearance: 'none',
                    outline: 'none',
                  }}
                >
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                  <option value={40}>40</option>
                  <option value={50}>50</option>
                </select>
                <ChevronDownIcon
                  size={11}
                  style={{
                    position: 'absolute',
                    right: '7px',
                    pointerEvents: 'none',
                    color: 'var(--ink-2)',
                  }}
                />
              </div>
            </div>

            <span style={{ color: 'var(--ink-3)', fontSize: '12px' }}>
              Showing {logs.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, logs.length)} of {logs.length} events
            </span>
          </div>

          {/* Page Navigation */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              className="btn btn-sec"
              style={{
                height: '30px',
                padding: '0 10px',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                opacity: currentPage === 1 ? 0.45 : 1,
                cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
              }}
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeftIcon size={13} />
              <span>Previous</span>
            </button>

            <span style={{ fontSize: '12px', color: 'var(--ink-2)', padding: '0 8px' }}>
              Page <b>{currentPage}</b> of <b>{totalPages}</b>
            </span>

            <button
              className="btn btn-sec"
              style={{
                height: '30px',
                padding: '0 10px',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                opacity: currentPage >= totalPages ? 0.45 : 1,
                cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
              }}
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            >
              <span>Next</span>
              <ChevronRightIcon size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
