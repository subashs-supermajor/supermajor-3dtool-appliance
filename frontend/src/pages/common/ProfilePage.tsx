import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isMfaRequiredByPolicy, isAdminRole } from '../../services/auth/mfaPolicy';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/db/database';
import { clearProjectList } from '../../services/db/projectList';
import { authApi } from '../../services/api/authApi';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { PasswordStrength } from '../../components/auth/PasswordStrength';
import { checkPasswordStrength } from '../../services/crypto/security';
import { useStore } from '../../state/store';
import { RoleBadge } from '../../components/common/RoleBadge';
import { Modal } from '../../components/common/Modal';
import { ConfirmDeleteModal } from '../../components/modals/ConfirmDeleteModal';
import { QRCodeSVG } from 'qrcode.react';
import {
  generateTotpSecret,
  formatTotpSecret,
  buildOtpauthUrl,
  verifyTotp,
  generateBackupCodes,
} from '../../services/crypto/totp';
import {
  SaveIcon,
  LockIcon,
  ShieldIcon,
  CheckCircleIcon,
  AlertTriangleIcon,
  BoxIcon,
  UsersIcon,
  SlidersIcon,
  TrashIcon,
} from '../../components/icons';

interface ProfilePageProps {
  /** Rendered inside the Studio shell, which already scrolls and pads its content. */
  embedded?: boolean;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ embedded = false }) => {
  const navigate = useNavigate();
  const { currentUser, refreshUser, currentSession, role, logout } = useAuth();
  const { org, showToast } = useStore();

  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<'info' | 'security' | 'preferences'>(
    tabParam === 'security' || tabParam === 'preferences' ? tabParam : 'info'
  );
  // Sent here because 2FA must be set up before the rest of the app opens.
  const mustSetUp2fa = searchParams.get('setup2fa') === '1';
  const mfaRequiredByPolicy = isMfaRequiredByPolicy(currentUser);

  // Delete Account State
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const isDeleteConfirmed = deleteConfirmInput.trim().toLowerCase() === 'delete';

  // Personal Info Form
  const [firstName, setFirstName] = useState(currentUser?.firstName || '');
  const [lastName, setLastName] = useState(currentUser?.lastName || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [jobTitle, setJobTitle] = useState(currentUser?.jobTitle || '');

  // Password Change Form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // MFA state
  // On only when an authenticator is really set up (older accounts could switch
  // it on without one).
  const [mfaEnabled, setMfaEnabled] = useState(
    Boolean(currentUser?.mfaEnabled && currentUser && db.getUserById(currentUser.id)?.mfaSecret)
  );
  // 2FA dialog: 'setup' scans a new key and checks a code, 'codes' shows the
  // recovery codes once, 'disable' asks for a current code before turning off.
  const [mfaDialog, setMfaDialog] = useState<'setup' | 'codes' | 'disable' | null>(null);
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [isCheckingMfa, setIsCheckingMfa] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [confirmRevokeAllOpen, setConfirmRevokeAllOpen] = useState(false);

  // Preferences, saved per account in this browser.
  const prefsKey = `supermajor_${currentUser?.id || currentUser?.email || 'guest_user'}_preferences`;
  const savedPrefs = (() => {
    try {
      return JSON.parse(localStorage.getItem(prefsKey) || '{}') || {};
    } catch {
      return {};
    }
  })();
  const browserTimezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();
  const [loginAlerts, setLoginAlerts] = useState<boolean>(savedPrefs.loginAlerts ?? true);
  const [validationAlerts, setValidationAlerts] = useState<boolean>(savedPrefs.validationAlerts ?? true);
  const [publishAlerts, setPublishAlerts] = useState<boolean>(savedPrefs.publishAlerts ?? true);
  const [selectedLanguage, setSelectedLanguage] = useState<string>(savedPrefs.language || 'en-US');
  const [selectedTimezone, setSelectedTimezone] = useState<string>(savedPrefs.timezone || browserTimezone);
  const timezoneOptions = Array.from(
    new Set([selectedTimezone, browserTimezone, 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata', 'UTC'])
  );

  const handleSavePreferences = () => {
    try {
      localStorage.setItem(
        prefsKey,
        JSON.stringify({
          loginAlerts,
          validationAlerts,
          publishAlerts,
          language: selectedLanguage,
          timezone: selectedTimezone,
        })
      );
      showToast('Preferences saved');
    } catch {
      showToast('Preferences could not be saved in this browser.');
    }
  };

  // Sessions list
  const sessions = currentUser ? db.getUserSessions(currentUser.id) : [];

  const handleUpdateInfo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const user = db.getUserById(currentUser.id);
    if (user) {
      user.firstName = firstName;
      user.lastName = lastName;
      user.phone = phone;
      user.jobTitle = jobTitle;
      db.saveUser(user);
      refreshUser();
      showToast('Personal information updated successfully');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setPasswordError(null);

    const strength = checkPasswordStrength(newPassword);
    if (strength.score < 60) {
      setPasswordError('Please choose a stronger password meeting the security criteria.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const res = await authApi.changePassword(currentUser.id, currentPassword, newPassword, currentSession?.id);
      if (res.success) {
        showToast('Password updated. Other devices have been signed out.');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setPasswordError(res.error || 'Failed to update password.');
      }
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Accounts from before real 2FA setup have no secret, so there's no code to check.
  const hasMfaSecret = Boolean(currentUser && db.getUserById(currentUser.id)?.mfaSecret);

  const closeMfaDialog = () => {
    setMfaDialog(null);
    setMfaCode('');
    setMfaError(null);
  };

  const handleToggleMfa = () => {
    if (!currentUser) return;
    setMfaCode('');
    setMfaError(null);
    if (mfaEnabled) {
      if (mfaRequiredByPolicy) {
        showToast("Two-factor authentication is required for administrators and can't be turned off.");
        return;
      }
      setMfaDialog('disable');
    } else {
      setMfaSecret(generateTotpSecret());
      setMfaDialog('setup');
    }
  };

  const autoOpenedSetupRef = React.useRef(false);
  React.useEffect(() => {
    if (!mustSetUp2fa || mfaEnabled || autoOpenedSetupRef.current || isAdminRole(currentUser?.roleType)) return;
    autoOpenedSetupRef.current = true;
    setActiveTab('security');
    handleToggleMfa();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mustSetUp2fa, mfaEnabled]);

  const handleConfirmMfaSetup = async () => {
    if (!currentUser) return;
    setIsCheckingMfa(true);
    try {
      if (!(await verifyTotp(mfaSecret, mfaCode))) {
        setMfaError('That code does not match. Check that the time on your phone is correct and enter the newest code.');
        return;
      }
      const user = db.getUserById(currentUser.id);
      if (!user) return;
      const codes = generateBackupCodes();
      user.mfaEnabled = true;
      user.mfaSecret = mfaSecret;
      user.backupCodes = codes;
      db.saveUser(user);
      setMfaEnabled(true);
      refreshUser();
      setBackupCodes(codes);
      setMfaCode('');
      setMfaError(null);
      setMfaDialog('codes');
      showToast('2FA turned on');
    } finally {
      setIsCheckingMfa(false);
    }
  };

  const handleConfirmMfaDisable = async () => {
    if (!currentUser) return;
    const user = db.getUserById(currentUser.id);
    if (!user) return;
    setIsCheckingMfa(true);
    try {
      if (user.mfaSecret && !(await verifyTotp(user.mfaSecret, mfaCode))) {
        setMfaError('That code is not correct. Enter the current code from your authenticator app.');
        return;
      }
      user.mfaEnabled = false;
      user.mfaSecret = undefined;
      user.backupCodes = [];
      db.saveUser(user);
      setMfaEnabled(false);
      refreshUser();
      closeMfaDialog();
      showToast('2FA turned off');
    } finally {
      setIsCheckingMfa(false);
    }
  };

  const [, setSessionsVersion] = useState(0);
  const handleRevokeSession = (sessionId: string) => {
    db.revokeSession(sessionId);
    setSessionsVersion((v) => v + 1);
    showToast('Session revoked');
  };

  const handleRevokeAllOtherSessions = () => {
    if (!currentUser || !currentSession) return;
    db.revokeAllUserSessions(currentUser.id, currentSession.id);
    setSessionsVersion((v) => v + 1);
    showToast('All other devices signed out');
  };

  const handleDeleteAccount = async () => {
    if (!currentUser || !isDeleteConfirmed) return;
    setIsDeletingAccount(true);
    try {
      const userId = currentUser.id;
      const userEmail = currentUser.email;
      const userName = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || userEmail;

      // 1. Delete user record from database
      db.deleteUser(userId);

      // 2. Revoke all user sessions
      db.revokeAllUserSessions(userId);

      // 3. Log event in audit log
      db.logEvent({
        userId,
        userEmail,
        userName,
        action: 'USER_DELETED',
        resource: `User: ${userId}`,
        resourceId: userId,
        ip: '127.0.0.1',
        device: 'Web Client (Profile Settings)',
        status: 'SUCCESS',
        details: `Account ${userEmail} permanently deleted by user.`,
      });

      // 4. Remove user-specific storage keys
      const userKey = userId || userEmail;
      const prefix = `supermajor_${userKey}_`;
      // The project list: the full copy in IndexedDB and the quick-start copy.
      await clearProjectList(prefix).catch(() => {});
      try {
        localStorage.removeItem(prefix + 'archived');
        localStorage.removeItem(prefix + 'activity');
        localStorage.removeItem(prefix + 'org');
        localStorage.removeItem(prefix + 'team_members');
        localStorage.removeItem(prefix + 'deleted_projects');
        localStorage.removeItem(prefix + 'binned_model_ids');
        localStorage.removeItem(prefix + 'archived_project_meta');
        localStorage.removeItem(prefix + 'preferences');
      } catch {}

      // 5. Log out current session
      await logout();
      showToast('Your account has been deleted successfully.');
      navigate('/login');
    } catch (err: any) {
      console.error('Failed to delete account:', err);
      showToast(err.message || 'Failed to delete account');
    } finally {
      setIsDeletingAccount(false);
      setIsDeleteAccountModalOpen(false);
      setDeleteConfirmInput('');
    }
  };

  const initials = `${firstName[0] || currentUser?.firstName?.[0] || 'U'}${lastName[0] || currentUser?.lastName?.[0] || ''}`.toUpperCase();

  const tabs: { id: 'info' | 'security' | 'preferences'; label: string; icon: React.ReactNode }[] = [
    { id: 'info', label: 'Personal Information', icon: <UsersIcon size={14} /> },
    { id: 'security', label: 'Password & Security', icon: <ShieldIcon size={14} /> },
    { id: 'preferences', label: 'Preferences & Alerts', icon: <SlidersIcon size={14} /> },
  ];

  return (
    <div className={embedded ? undefined : 'admin-content-scroll'}>
      {/* Profile Banner Card */}
      <div className="profile-hero">
        <div className="profile-hero-main">
          {currentUser?.avatar ? (
            <img className="profile-avatar" src={currentUser.avatar} alt="" />
          ) : (
            <div className="profile-avatar" aria-hidden="true">
              {initials}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div className="profile-name-row">
              <h1>
                {firstName} {lastName}
              </h1>
              {currentUser?.roleType && <RoleBadge role={currentUser.roleType} />}
            </div>
            <div className="profile-meta">
              <span>{currentUser?.email}</span>
              {jobTitle && (
                <>
                  <span className="dotsep">&bull;</span>
                  <span>{jobTitle}</span>
                </>
              )}
              <span className="dotsep">&bull;</span>
              <span className="chip" style={{ fontSize: '11px', padding: '2px 8px' }}>
                {org.name}
              </span>
            </div>
          </div>
        </div>
        <span className="chip live" style={{ fontSize: '11px' }}>
          Account Active
        </span>
      </div>

      {/* Tab Navigation */}
      <div className="settings-tabs">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`settings-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* ── TAB 1: PERSONAL INFORMATION ── */}
      {activeTab === 'info' && (
        <div className="settings-body" key="info">
          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title">
                <span className="settings-card-icon" aria-hidden="true">
                  <UsersIcon size={16} />
                </span>
                <div>
                  <h3>Personal Identity &amp; Contact</h3>
                  <p>Update your public creator profile and workspace contact details.</p>
                </div>
              </div>
            </div>

            <form onSubmit={handleUpdateInfo}>
              <div className="settings-grid-2" style={{ marginBottom: '16px' }}>
                <div className="settings-field">
                  <label htmlFor="pf-first">First name</label>
                  <div className="settings-input-addon">
                    <input
                      id="pf-first"
                      type="text"
                      required
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="e.g. Alex"
                    />
                  </div>
                </div>

                <div className="settings-field">
                  <label htmlFor="pf-last">Last name</label>
                  <div className="settings-input-addon">
                    <input
                      id="pf-last"
                      type="text"
                      required
                      autoComplete="family-name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="e.g. Morgan"
                    />
                  </div>
                </div>
              </div>

              <div className="settings-field">
                <label htmlFor="pf-email">Work email address</label>
                <div className="settings-input-addon">
                  <input id="pf-email" type="email" value={currentUser?.email || ''} disabled />
                  <span className="addon-text ok">
                    <CheckCircleIcon size={13} style={{ marginRight: 5 }} />
                    Verified
                  </span>
                </div>
                <div className="settings-hint">Your email address is managed by your workspace administrator.</div>
              </div>

              <div className="settings-field">
                <label htmlFor="pf-job">Workspace job title</label>
                <div className="settings-input-addon" style={{ maxWidth: '360px' }}>
                  <input
                    id="pf-job"
                    type="text"
                    autoComplete="organization-title"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="e.g. 3D Digital Artist"
                  />
                </div>
              </div>

              <div className="settings-actions">
                <button type="submit" className="btn btn-pri" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>Save</span>
                </button>
              </div>
            </form>
          </div>

          {/* Deleting the account sits apart from the form so it can't be hit by mistake. */}
          <div className="settings-card is-danger">
            <div className="settings-row">
              <div className="settings-row-info">
                <div className="settings-row-title" style={{ color: 'var(--red)' }}>
                  <AlertTriangleIcon size={15} />
                  Delete account
                </div>
                <div className="settings-row-desc">
                  Permanently removes your account and personal data. This can&apos;t be undone.
                </div>
              </div>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  setDeleteConfirmInput('');
                  setIsDeleteAccountModalOpen(true);
                }}
              >
                <TrashIcon size={14} />
                <span>Delete account</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 2: PASSWORD & SECURITY ── */}
      {activeTab === 'security' && (
        <div className="settings-body" key="security">
          {/* Change Password Card */}
          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title"><span className="settings-card-icon" aria-hidden="true"><LockIcon size={16} /></span><div><h3>Change Account Password</h3><p>Ensure your account uses a secure, high-entropy passphrase</p></div></div>
            </div>

            {passwordError && (
              <div className="settings-callout red" role="alert">
                <AlertTriangleIcon size={16} />
                <span>{passwordError}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword}>
              <div style={{ marginBottom: '14px' }}>
                <PasswordInput
                  label="Current Password"
                  placeholder="Enter your current password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                <div className="settings-hint">
                  Enter your current password to confirm it&apos;s you. Click the eye icon to show or hide what you type.
                </div>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <PasswordInput
                  label="New Password"
                  placeholder="Enter a new strong password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <PasswordStrength password={newPassword} />
              </div>

              <div style={{ marginBottom: '20px' }}>
                <PasswordInput
                  label="Confirm New Password"
                  placeholder="Repeat new password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="btn btn-pri"
                disabled={isUpdatingPassword}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <span>{isUpdatingPassword ? 'Updating…' : 'Save'}</span>
              </button>
            </form>
          </div>

          {/* Two-Factor Authentication (2FA): not offered to admins and super admins */}
          {!isAdminRole(currentUser?.roleType) && (
          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title"><span className="settings-card-icon green" aria-hidden="true"><ShieldIcon size={16} /></span><div><h3>Two-Factor Authentication (2FA)</h3><p>Protect your creator access with time-based OTP codes (Google Authenticator, Authy)</p></div></div>
            </div>

            {(mustSetUp2fa || mfaRequiredByPolicy) && !mfaEnabled && (
              <div role="alert" className="settings-callout">
                {mfaRequiredByPolicy
                  ? 'Your platform requires two-factor authentication for administrators. Set it up to continue using Super Major.'
                  : 'Two-factor authentication was switched on for this account but never connected to an authenticator app. Set it up to continue.'}
              </div>
            )}

            <div className="settings-row" style={{ borderBottom: 'none', paddingBottom: 0 }}>
              <div className="settings-row-info">
                <div className="settings-row-title">Enforce 2FA on Login</div>
                <div className="settings-row-desc">
                  {mfaEnabled
                    ? '2FA is active. A verification code will be requested on every sign-in.'
                    : '2FA is disabled. Enable to require an authenticator app code when logging in.'}
                </div>
              </div>
              <label className="settings-switch">
                <input
                  type="checkbox"
                  checked={mfaEnabled}
                  onChange={handleToggleMfa}
                />
                <span className="settings-switch-slider" />
              </label>
            </div>

            {mfaEnabled && (
              <div className="settings-callout green">
                <CheckCircleIcon size={16} />
                <span style={{ fontWeight: 500 }}>Two-Factor Authentication is currently active on your account.</span>
              </div>
            )}
          </div>
          )}

          {/* Active Device Sessions */}
          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title"><span className="settings-card-icon blue" aria-hidden="true"><BoxIcon size={16} /></span><div><h3>Active Device Sessions</h3><p>Web browsers and workstations currently authenticated with your account</p></div></div>
              <button
                type="button"
                className="btn btn-sec"
                style={{ fontSize: '11px', color: 'var(--red, #e74c3c)', height: '28px' }}
                onClick={() => setConfirmRevokeAllOpen(true)}
              >
                Logout All Other Devices
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {sessions.length === 0 ? (
                <div className="settings-session">
                  <div className="settings-session-main">
                    <div className="settings-session-icon">
                      <BoxIcon size={16} />
                    </div>
                    <div>
                      <div className="settings-session-title">Current Browser Session</div>
                      <div className="settings-session-sub mono">Active now</div>
                    </div>
                  </div>
                  <span className="chip live" style={{ fontSize: '10px' }}>Current Device</span>
                </div>
              ) : (
                sessions.map((ses) => (
                  <div key={ses.id} className="settings-session">
                    <div className="settings-session-main">
                      <div className="settings-session-icon">
                        <BoxIcon size={16} />
                      </div>
                      <div>
                        <div className="settings-session-title">
                          <span>{ses.browser} on {ses.os}</span>
                          {ses.id === currentSession?.id && <span className="chip live" style={{ fontSize: '10px' }}>Current</span>}
                        </div>
                        <div className="settings-session-sub mono">
                          Signed in {new Date(ses.createdAt).toLocaleString()} &bull; Last active{' '}
                          {new Date(ses.lastActiveAt).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    {ses.id !== currentSession?.id && (
                      <button
                        type="button"
                        className="btn btn-sec"
                        style={{ height: '26px', padding: '0 10px', fontSize: '11px', color: 'var(--red, #e74c3c)' }}
                        onClick={() => handleRevokeSession(ses.id)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 3: PREFERENCES & ALERTS ── */}
      {activeTab === 'preferences' && (
        <div className="settings-body" key="preferences">
          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title"><span className="settings-card-icon blue" aria-hidden="true"><SlidersIcon size={16} /></span><div><h3>Localization &amp; Interface</h3><p>Preferred language and timezone formatting</p></div></div>
            </div>

            <div className="settings-grid-2">
              <div className="settings-field">
                <label>Display Language</label>
                <div className="settings-input-addon">
                  <select
                    value={selectedLanguage}
                    onChange={(e) => setSelectedLanguage(e.target.value)}
                   
                  >
                    <option value="en-US">English (United States)</option>
                    <option value="en-GB">English (United Kingdom)</option>
                    <option value="fr-FR">French (Français)</option>
                    <option value="de-DE">German (Deutsch)</option>
                    <option value="ja-JP">Japanese (日本語)</option>
                  </select>
                </div>
              </div>

              <div className="settings-field">
                <label>System Timezone</label>
                <div className="settings-input-addon">
                  <select
                    value={selectedTimezone}
                    onChange={(e) => setSelectedTimezone(e.target.value)}
                   
                  >
                    {timezoneOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                        {tz === browserTimezone ? ' (this device)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="settings-card">
            <div className="settings-card-header">
              <div className="settings-card-title"><span className="settings-card-icon" aria-hidden="true"><SlidersIcon size={16} /></span><div><h3>Notification Preferences</h3><p>Control what workspace activity triggers email and desktop alerts</p></div></div>
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <div className="settings-row-title">Security &amp; Login Alerts</div>
                <div className="settings-row-desc">Receive instant email alerts whenever your account is accessed from a new device or IP</div>
              </div>
              <label className="settings-switch">
                <input
                  type="checkbox"
                  checked={loginAlerts}
                  onChange={() => setLoginAlerts(!loginAlerts)}
                />
                <span className="settings-switch-slider" />
              </label>
            </div>

            <div className="settings-row">
              <div className="settings-row-info">
                <div className="settings-row-title">3D Model Validation &amp; Warning Alerts</div>
                <div className="settings-row-desc">Notify when geometry exceeds polygon thresholds or textures fail WebXR checks</div>
              </div>
              <label className="settings-switch">
                <input
                  type="checkbox"
                  checked={validationAlerts}
                  onChange={() => setValidationAlerts(!validationAlerts)}
                />
                <span className="settings-switch-slider" />
              </label>
            </div>

            <div className="settings-row" style={{ borderBottom: 'none', paddingBottom: 0 }}>
              <div className="settings-row-info">
                <div className="settings-row-title">Live 3D Publishing Confirmations</div>
                <div className="settings-row-desc">Notify when models are deployed live with public viewer URLs</div>
              </div>
              <label className="settings-switch">
                <input
                  type="checkbox"
                  checked={publishAlerts}
                  onChange={() => setPublishAlerts(!publishAlerts)}
                />
                <span className="settings-switch-slider" />
              </label>
            </div>

            <div className="settings-actions">
              <button
                type="button"
                className="btn btn-pri"
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                onClick={handleSavePreferences}
              >
                <SaveIcon size={14} />
                <span>Save Preferences</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Delete Account Confirmation Modal */}
      <Modal
        isOpen={isDeleteAccountModalOpen}
        onClose={() => {
          if (!isDeletingAccount) {
            setIsDeleteAccountModalOpen(false);
            setDeleteConfirmInput('');
          }
        }}
      >
        <div style={{ padding: '24px 24px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                background: 'rgba(239, 68, 68, 0.12)',
                color: '#ef4444',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              <TrashIcon size={20} />
            </div>

            <div style={{ flex: 1 }}>
              <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--ink)', margin: 0 }}>
                Are you sure to delete the account
              </h3>
              <p
                style={{
                  fontSize: '13px',
                  color: 'var(--ink-2)',
                  lineHeight: 1.5,
                  marginTop: '8px',
                  marginBottom: '16px',
                }}
              >
                This will permanently delete your account (<strong>{currentUser?.email}</strong>), along with all your projects, 3D models, variants, and configurations. This action cannot be reversed.
              </p>

              <div style={{ marginBottom: '8px' }}>
                <label
                  style={{
                    display: 'block',
                    fontSize: '12.5px',
                    fontWeight: 500,
                    color: 'var(--ink)',
                    marginBottom: '6px',
                  }}
                >
                  Please type <strong style={{ color: '#ef4444' }}>delete</strong> to confirm:
                </label>
                <input
                  type="text"
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder='Type "delete" here'
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    border: isDeleteConfirmed ? '1.5px solid #ef4444' : '1px solid var(--line)',
                    borderRadius: 'var(--r-sm)',
                    fontSize: '13px',
                    background: 'var(--paper)',
                    color: 'var(--ink)',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        <div
          className="mfoot"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
            padding: '14px 24px',
            background: 'var(--bg, #F7F5F1)',
            borderTop: '1px solid var(--line)',
          }}
        >
          <button
            type="button"
            className="btn btn-sec"
            onClick={() => {
              setIsDeleteAccountModalOpen(false);
              setDeleteConfirmInput('');
            }}
            disabled={isDeletingAccount}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            disabled={!isDeleteConfirmed || isDeletingAccount}
            onClick={handleDeleteAccount}
            style={{
              background: isDeleteConfirmed ? '#ef4444' : 'var(--sunken, #eae8e4)',
              color: isDeleteConfirmed ? '#ffffff' : 'var(--ink-3, #999)',
              cursor: isDeleteConfirmed ? 'pointer' : 'not-allowed',
              opacity: isDeleteConfirmed ? 1 : 0.6,
              fontWeight: 600,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 18px',
              borderRadius: 'var(--r-sm)',
              transition: 'all 0.15s ease',
            }}
          >
            <TrashIcon size={14} />
            <span>{isDeletingAccount ? 'Deleting...' : 'Delete'}</span>
          </button>
        </div>
      </Modal>

      {/* Two-factor authentication: set up, recovery codes, turn off */}
      <Modal
        isOpen={mfaDialog !== null}
        maxWidth={460}
        onClose={() => {
          if (!isCheckingMfa) closeMfaDialog();
        }}
      >
        <div style={{ padding: '22px 24px 16px' }}>
          {mfaDialog === 'setup' && (
            <>
              <h3 style={{ fontSize: '16px', fontWeight: 600, margin: 0 }}>Turn on two-factor authentication</h3>
              <ol style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.55, paddingLeft: '18px', margin: '10px 0 14px' }}>
                <li>Open an authenticator app such as Google Authenticator, Authy or 1Password.</li>
                <li>Scan this QR code, or enter the setup key by hand.</li>
                <li>Type the 6-digit code the app shows.</li>
              </ol>
              <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '14px' }}>
                <div style={{ padding: '8px', background: '#fff', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)' }}>
                  <QRCodeSVG
                    value={buildOtpauthUrl(mfaSecret, currentUser?.email || 'account')}
                    size={132}
                    title="QR code for your authenticator app"
                  />
                </div>
                <div style={{ flex: 1, minWidth: '160px' }}>
                  <div style={{ fontSize: '12px', color: 'var(--ink-3)', marginBottom: '4px' }}>Setup key</div>
                  <code style={{ display: 'block', fontSize: '12.5px', wordBreak: 'break-all', color: 'var(--ink)', marginBottom: '8px' }}>
                    {formatTotpSecret(mfaSecret)}
                  </code>
                  <button
                    type="button"
                    className="btn btn-sec"
                    style={{ height: '28px', fontSize: '12px' }}
                    onClick={() => {
                      navigator.clipboard?.writeText(mfaSecret).then(
                        () => showToast('Setup key copied'),
                        () => showToast('Could not copy. Select the key and copy it by hand.')
                      );
                    }}
                  >
                    Copy key
                  </button>
                </div>
              </div>
            </>
          )}

          {mfaDialog === 'disable' && (
            <>
              <h3 style={{ fontSize: '16px', fontWeight: 600, margin: 0 }}>Turn off two-factor authentication?</h3>
              <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.5, margin: '8px 0 14px' }}>
                Your account will be protected by your password only.
                {hasMfaSecret ? ' Enter the current code from your authenticator app to confirm.' : ''}
              </p>
            </>
          )}

          {(mfaDialog === 'setup' || (mfaDialog === 'disable' && hasMfaSecret)) && (
            <form
              id="mfa-code-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (mfaDialog === 'setup') handleConfirmMfaSetup();
                else handleConfirmMfaDisable();
              }}
            >
              <label htmlFor="mfa-code" style={{ display: 'block', fontSize: '12.5px', fontWeight: 500, marginBottom: '6px' }}>
                6-digit code
              </label>
              <input
                id="mfa-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                value={mfaCode}
                onChange={(e) => {
                  setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setMfaError(null);
                }}
                aria-invalid={Boolean(mfaError)}
                aria-describedby={mfaError ? 'mfa-code-error' : undefined}
                placeholder="123456"
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  fontSize: '16px',
                  letterSpacing: '4px',
                  border: `1px solid ${mfaError ? 'var(--red, #B23B2E)' : 'var(--line)'}`,
                  borderRadius: 'var(--r-sm)',
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  boxSizing: 'border-box',
                }}
              />
              {mfaError && (
                <div id="mfa-code-error" role="alert" style={{ fontSize: '12px', color: 'var(--red, #B23B2E)', marginTop: '6px' }}>
                  {mfaError}
                </div>
              )}
            </form>
          )}

          {mfaDialog === 'codes' && (
            <>
              <h3 style={{ fontSize: '16px', fontWeight: 600, margin: 0 }}>Save your recovery codes</h3>
              <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.5, margin: '8px 0 12px' }}>
                If you lose your phone, each code lets you sign in once. Keep them somewhere safe. They won't be shown again.
              </p>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, 1fr)',
                  gap: '6px 16px',
                  padding: '12px 14px',
                  background: 'var(--sunken)',
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--r-sm)',
                  fontFamily: 'ui-monospace, monospace',
                  fontSize: '13px',
                }}
              >
                {backupCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            </>
          )}
        </div>

        <div
          className="mfoot"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '8px',
            padding: '12px 24px',
            background: 'var(--bg, #F7F5F1)',
            borderTop: '1px solid var(--line)',
          }}
        >
          {mfaDialog === 'codes' ? (
            <>
              <button
                type="button"
                className="btn btn-sec"
                onClick={() => {
                  navigator.clipboard?.writeText(backupCodes.join('\n')).then(
                    () => showToast('Recovery codes copied'),
                    () => showToast('Could not copy. Select the codes and copy them by hand.')
                  );
                }}
              >
                Copy codes
              </button>
              <button type="button" className="btn btn-pri" onClick={closeMfaDialog}>
                I've saved them
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sec" onClick={closeMfaDialog} disabled={isCheckingMfa}>
                Cancel
              </button>
              {mfaDialog === 'setup' || hasMfaSecret ? (
                <button
                  type="submit"
                  form="mfa-code-form"
                  className={mfaDialog === 'setup' ? 'btn btn-pri' : 'btn'}
                  style={mfaDialog === 'setup' ? undefined : { background: 'var(--red, #B23B2E)', color: '#fff', fontWeight: 600 }}
                  disabled={mfaCode.length !== 6 || isCheckingMfa}
                >
                  {isCheckingMfa ? 'Checking…' : mfaDialog === 'setup' ? 'Turn on 2FA' : 'Turn off 2FA'}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  style={{ background: 'var(--red, #B23B2E)', color: '#fff', fontWeight: 600 }}
                  onClick={handleConfirmMfaDisable}
                  disabled={isCheckingMfa}
                >
                  Turn off 2FA
                </button>
              )}
            </>
          )}
        </div>
      </Modal>

      <ConfirmDeleteModal
        isOpen={confirmRevokeAllOpen}
        title="Sign out all other devices?"
        itemName=""
        confirmLabel="Sign out other devices"
        message="Every other browser and device signed in to your account will be signed out. This one stays signed in."
        onClose={() => setConfirmRevokeAllOpen(false)}
        onConfirm={handleRevokeAllOtherSessions}
      />
    </div>
  );
};

