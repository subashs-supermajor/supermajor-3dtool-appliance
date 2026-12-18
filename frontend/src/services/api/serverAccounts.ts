// Accounts live on the server; this browser keeps a copy of their profile (name,
// job title, avatar…) for the screens that show people.
import { db } from '../db/database';
import type { RoleType, User } from '../../types/auth';
import { serverJson } from './serverApi';

export interface ServerAccount {
  id: string;
  email: string;
  /** The bucket folder this account publishes into. */
  username: string;
  role: RoleType;
  firstName: string;
  lastName: string;
  disabled: boolean;
  hasPassword: boolean;
  createdAt: string;
}

/** Default permission set for each built-in role type. */
export const DEFAULT_ROLE_ID: Record<RoleType, string> = {
  SUPER_ADMIN: 'role_super_admin',
  ADMIN: 'role_admin',
  USER: 'role_user',
};

type AccountReply = { account: ServerAccount };

export const serverAccounts = {
  login: (email: string, password: string, remember: boolean) =>
    serverJson<AccountReply>('/auth/login', 'POST', { email, password, remember }).then((r) => r.account),
  loginWithGoogle: (accessToken: string) =>
    serverJson<AccountReply>('/auth/google', 'POST', { accessToken }).then((r) => r.account),
  signUp: (email: string, password: string) => serverJson<{ success: boolean }>('/auth/signup', 'POST', { email, password }),
  me: () => serverJson<AccountReply>('/auth/me').then((r) => r.account),
  logout: () => serverJson<{ success: boolean }>('/auth/logout', 'POST', {}),
  changePassword: (currentPassword: string, newPassword: string) =>
    serverJson<AccountReply>('/auth/password', 'POST', { currentPassword, newPassword }),

  list: () => serverJson<{ accounts: ServerAccount[] }>('/accounts').then((r) => r.accounts),
  create: (data: { email: string; password: string; role: RoleType; firstName: string; lastName: string }) =>
    serverJson<AccountReply>('/accounts', 'POST', data).then((r) => r.account),
  update: (
    id: string,
    changes: Partial<{ role: RoleType; disabled: boolean; password: string; firstName: string; lastName: string }>
  ) => serverJson<AccountReply>(`/accounts/${encodeURIComponent(id)}`, 'PATCH', changes).then((r) => r.account),
  remove: (id: string) => serverJson<{ success: boolean }>(`/accounts/${encodeURIComponent(id)}`, 'DELETE'),
};

/**
 * Brings this browser's profile of an account in line with the server, making
 * one if needed. An existing profile keeps its id, so its projects stay attached.
 */
export function saveLocalProfile(account: ServerAccount, extra: Partial<User> = {}): User {
  const existing = db.getUserByEmail(account.email);
  const status = account.disabled ? 'SUSPENDED' : 'ACTIVE';
  const now = new Date().toISOString();
  const user: User = existing
    ? { ...existing }
    : {
        id: account.id,
        email: account.email,
        firstName: account.firstName || extra.firstName || account.email.split('@')[0],
        lastName: account.lastName || extra.lastName || '',
        roleId: DEFAULT_ROLE_ID[account.role],
        roleType: account.role,
        organizationName: 'My Workspace',
        jobTitle: 'Creator',
        status,
        emailVerified: true,
        mfaEnabled: false,
        failedLoginAttempts: 0,
        createdAt: account.createdAt || now,
        updatedAt: now,
        ...extra,
      };
  // A custom role is kept while it still belongs to the account's real role.
  if (user.roleType !== account.role) user.roleId = DEFAULT_ROLE_ID[account.role];
  user.roleType = account.role;
  user.username = account.username;
  user.serverId = account.id;
  user.status = status;
  user.emailVerified = true;
  db.saveUser(user);
  return user;
}
