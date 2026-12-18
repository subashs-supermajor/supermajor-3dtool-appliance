export type RoleType = 'SUPER_ADMIN' | 'ADMIN' | 'USER' | string;

export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' | 'LOCKED' | 'PENDING_VERIFICATION';

/** Live login presence — separate from the account's `status` (active/suspended/etc). */
export type OnlineStatus = 'ONLINE' | 'OFFLINE';

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  username?: string;
  phone?: string;
  /** This account's id on the server; missing on example users that can't sign in. */
  serverId?: string;
  roleId: string;
  roleType: RoleType;
  organizationId?: string;
  organizationName?: string;
  jobTitle?: string;
  country?: string;
  status: UserStatus;
  emailVerified: boolean;
  mfaEnabled: boolean;
  mfaSecret?: string;
  backupCodes?: string[];
  failedLoginAttempts: number;
  lockedUntil?: string | null;
  lastLoginAt?: string;
  /** Set on logout. Optional/undefined for users who have never logged out yet (e.g. legacy accounts). */
  lastLogoutAt?: string;
  /** Live login presence. Optional for backward compatibility with existing records — treat missing as OFFLINE. */
  onlineStatus?: OnlineStatus;
  createdAt: string;
  updatedAt: string;
  avatar?: string;
}

export type SafeUser = Omit<User, 'mfaSecret' | 'backupCodes'>;

export interface Role {
  id: string;
  name: string;
  key: RoleType;
  description: string;
  isSystem: boolean;
  createdAt: string;
}

export type PermissionCategory = 'users' | 'projects' | 'settings' | 'reports' | 'billing' | 'system';
export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'export' | 'manage';

export interface RolePermissionsMap {
  users: PermissionAction[];
  projects: PermissionAction[];
  settings: PermissionAction[];
  reports: PermissionAction[];
  billing: PermissionAction[];
  system: PermissionAction[];
}

export interface Session {
  id: string;
  userId: string;
  token: string;
  ip: string;
  userAgent: string;
  browser: string;
  os: string;
  location: string;
  isCurrent?: boolean;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
}

export type AuditActionType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'REGISTER'
  | 'EMAIL_VERIFIED'
  | 'PASSWORD_RESET_REQUEST'
  | 'PASSWORD_RESET_SUCCESS'
  | 'PASSWORD_CHANGED'
  | 'USER_CREATED'
  | 'USER_UPDATED'
  | 'USER_DELETED'
  | 'USER_SUSPENDED'
  | 'USER_ACTIVATED'
  | 'ROLE_UPDATED'
  | 'ROLE_CREATED'
  | 'PERMISSIONS_CHANGED'
  | 'SETTINGS_UPDATED'
  | 'SESSION_REVOKED'
  | 'MFA_ENABLED'
  | 'MFA_DISABLED';

export interface AuditLog {
  id: string;
  timestamp: string;
  /** Same value as `timestamp` at creation — kept as a distinct field per the audit spec. Never modified after creation.
   *  Optional only for older records predating this field. */
  createdAt?: string;
  userId?: string;
  userEmail: string;
  userName: string;
  /** Account username at the time of the event. Optional for older records predating this field. */
  username?: string;
  /** Account role at the time of the event. Optional for older records predating this field. */
  role?: RoleType;
  action: AuditActionType;
  resource: string;
  resourceId?: string;
  ip: string;
  device: string;
  status: 'SUCCESS' | 'FAILURE' | 'WARNING';
  details: string;
}

/**
 * One record per PublishedModelPage page-load by a logged-in user. Append-only
 * for creation (never updated/removed by the visitor) — only a SUPER_ADMIN may
 * edit or delete a record afterward, from the User Directory. Deleting a
 * record removes only this history entry, never the published project itself.
 */
export interface PublishedUrlVisit {
  id: string;
  userId: string;
  /** Snapshot of the visitor's username/role at visit time — never changes retroactively if the account changes later. */
  username: string;
  role: RoleType;
  projectId: string;
  projectName: string;
  publishedUrl: string;
  visitedAt: string;
  createdAt: string;
  /** Bumped only when a SUPER_ADMIN edits `projectName`/`publishedUrl`; equals `createdAt` otherwise. */
  updatedAt: string;
}

export interface SystemSettings {
  general: {
    appName: string;
    supportEmail: string;
    defaultLanguage: string;
    timezone: string;
    maintenanceMode: boolean;
  };
  authentication: {
    passwordMinLength: number;
    requireUppercase: boolean;
    requireLowercase: boolean;
    requireNumbers: boolean;
    requireSpecialChars: boolean;
    sessionTimeoutMinutes: number;
    requireMfaForAdmins: boolean;
  };
  security: {
    ipAllowlist: string[];
    enableAuditLogging: boolean;
    enforceHttps: boolean;
  };
  email: {
    smtpHost: string;
    smtpPort: number;
    smtpUser: string;
    senderName: string;
    senderEmail: string;
  };
  integrations: {
    googleSsoEnabled: boolean;
    microsoftSsoEnabled: boolean;
    samlSsoEnabled: boolean;
    webhookUrl?: string;
  };
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: string;
  createdAt: string;
}
