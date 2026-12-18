import { db } from '../db/database';
import { generateToken, parseDevice } from '../crypto/security';
import { User, SafeUser, Session } from '../../types/auth';
import { verifyTotp } from '../crypto/totp';
import { isAdminRole } from '../auth/mfaPolicy';
import { passwordPolicyError } from '../auth/passwordPolicy';
import type { GoogleUserProfile } from '../auth/googleAuth';
import { ServerError } from './serverApi';
import { saveLocalProfile, serverAccounts } from './serverAccounts';

export interface AuthResponse {
  success: boolean;
  user?: SafeUser;
  token?: string;
  sessionId?: string;
  requiresMfa?: boolean;
  mfaUserId?: string;
  error?: string;
  errorCode?: string;
}

const failed = (err: unknown): AuthResponse => ({
  success: false,
  error: err instanceof Error ? err.message : 'Something went wrong. Please try again.',
  errorCode: err instanceof ServerError ? err.code : undefined,
});

const MAINTENANCE_ERROR = 'Super Major is down for maintenance. Please try again later.';
const inMaintenanceFor = (user: User) => db.getSettings().general.maintenanceMode && user.roleType !== 'SUPER_ADMIN';

const DAY_MS = 24 * 3600 * 1000;

/** Records the sign-in in this browser (sessions list, audit log) and returns it. */
function startLocalSession(user: User, lifetimeDays: number, details: string): AuthResponse {
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  user.lastLoginAt = new Date().toISOString();
  user.onlineStatus = 'ONLINE';
  db.saveUser(user);

  const userAgent = navigator.userAgent;
  const { browser, os } = parseDevice(userAgent);
  const session: Session = {
    id: 'ses_' + Date.now(),
    userId: user.id,
    // Only tells sessions in this browser apart; the server checks its own cookie.
    token: generateToken('ses'),
    ip: '',
    userAgent,
    browser,
    os,
    location: '',
    isCurrent: true,
    lastActiveAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + lifetimeDays * DAY_MS).toISOString(),
  };
  db.saveSession(session);

  // Immutable LOGIN audit record — a brand-new record every time, never an
  // update to a prior login. username/role are the authenticated user's own
  // (never taken from client input).
  db.logEvent({
    userId: user.id,
    userEmail: user.email,
    userName: `${user.firstName} ${user.lastName}`,
    username: user.username,
    role: user.roleType,
    action: 'LOGIN_SUCCESS',
    resource: 'Auth',
    ip: '',
    device: `${browser} / ${os}`,
    status: 'SUCCESS',
    details,
  });

  return { success: true, user, token: session.token, sessionId: session.id };
}

export const authApi = {
  async login(email: string, pass: string, rememberMe: boolean = false): Promise<AuthResponse> {
    let user: User;
    try {
      user = saveLocalProfile(await serverAccounts.login(email, pass, rememberMe));
    } catch (err) {
      const { browser, os } = parseDevice(navigator.userAgent);
      db.logEvent({
        userEmail: email,
        userName: 'Unknown',
        action: 'LOGIN_FAILED',
        resource: 'Auth',
        ip: '',
        device: `${browser} / ${os}`,
        status: 'FAILURE',
        details: `Login failed: ${err instanceof Error ? err.message : err}`,
      });
      return failed(err);
    }

    // Maintenance mode lets only Super Admins in, so one of them can turn it off.
    if (inMaintenanceFor(user)) return { success: false, error: MAINTENANCE_ERROR };

    // Ask for a 2FA code only from accounts that set up an authenticator.
    // Admins and super admins sign in without 2FA.
    if (user.mfaSecret && !isAdminRole(user.roleType)) {
      return { success: false, requiresMfa: true, mfaUserId: user.id };
    }

    return startLocalSession(user, rememberMe ? 30 : 1, `Authenticated successfully as ${user.roleType}.`);
  },

  /** Google proves who this is to the server, which lets in existing accounts only. */
  async loginWithGoogle(profile: GoogleUserProfile): Promise<AuthResponse> {
    try {
      const account = await serverAccounts.loginWithGoogle(profile.accessToken);
      const user = saveLocalProfile(account, {
        firstName: profile.given_name || profile.name?.split(' ')[0],
        lastName: profile.family_name || profile.name?.split(' ').slice(1).join(' '),
        avatar: profile.picture,
      });
      if (inMaintenanceFor(user)) return { success: false, error: MAINTENANCE_ERROR };
      return startLocalSession(user, 30, 'Authenticated successfully via Google.');
    } catch (err) {
      return failed(err);
    }
  },

  async changePassword(
    userId: string,
    currentPass: string,
    newPass: string,
    keepSessionId?: string
  ): Promise<{ success: boolean; error?: string }> {
    const user = db.getUserById(userId);
    if (!user) return { success: false, error: 'User not found.' };
    const policyError = passwordPolicyError(newPass);
    if (policyError) return { success: false, error: policyError };

    try {
      // Also ends this account's sessions on every other device.
      await serverAccounts.changePassword(currentPass, newPass);
    } catch (err) {
      return failed(err);
    }
    db.revokeAllUserSessions(userId, keepSessionId);

    db.logEvent({
      userId: user.id,
      userEmail: user.email,
      userName: `${user.firstName} ${user.lastName}`,
      action: 'PASSWORD_CHANGED',
      resource: 'User',
      resourceId: user.id,
      ip: '',
      device: 'Browser',
      status: 'SUCCESS',
      details: 'Password was changed from user profile.',
    });

    return { success: true };
  },

  async verifyMfa(
    userId: string,
    codeOrBackup: string,
    isBackupCode: boolean = false
  ): Promise<AuthResponse> {
    const user = db.getUserById(userId);
    if (!user) {
      return { success: false, error: 'User account not found.', errorCode: 'INVALID_CREDENTIALS' };
    }

    if (!isBackupCode && codeOrBackup.length !== 6) {
      return { success: false, error: 'Please enter a valid 6-digit authentication code.' };
    }
    if (isBackupCode && !codeOrBackup.trim()) {
      return { success: false, error: 'Please enter a valid backup recovery code.' };
    }

    // Codes are checked against the account's authenticator secret, and each
    // recovery code works once. Without a secret there is nothing to check.
    if (!user.mfaSecret) {
      return { success: false, error: 'Two-factor authentication is not set up for this account. Sign in again.' };
    }
    if (isBackupCode) {
      const entered = codeOrBackup.trim().toUpperCase();
      const codes = user.backupCodes || [];
      if (!codes.includes(entered)) {
        return { success: false, error: 'That recovery code is not valid or has already been used.' };
      }
      user.backupCodes = codes.filter((c) => c !== entered);
    } else if (!(await verifyTotp(user.mfaSecret, codeOrBackup))) {
      return { success: false, error: 'That code is not correct. Check your authenticator app and try again.' };
    }

    return startLocalSession(user, 30, `Two-factor authentication verified (${isBackupCode ? 'backup code' : 'authenticator app'}).`);
  },

  async logout(sessionId: string): Promise<void> {
    // Signed out here even when the server can't be reached right now.
    await serverAccounts.logout().catch((err) => console.warn('[auth] server sign-out failed:', err));
    const sessions = db.getSessions();
    const session = sessions.find((s) => s.id === sessionId);
    if (session) {
      db.revokeSession(sessionId);
      const user = db.getUserById(session.userId);
      if (user) {
        user.onlineStatus = 'OFFLINE';
        user.lastLogoutAt = new Date().toISOString();
        db.saveUser(user);

        // Immutable LOGOUT audit record — a brand-new record every time.
        db.logEvent({
          userId: user.id,
          userEmail: user.email,
          userName: `${user.firstName} ${user.lastName}`,
          username: user.username,
          role: user.roleType,
          action: 'LOGOUT',
          resource: 'Auth',
          ip: session.ip,
          device: `${session.browser} / ${session.os}`,
          status: 'SUCCESS',
          details: 'User logged out and session terminated.',
        });
      }
    }
  },
};

