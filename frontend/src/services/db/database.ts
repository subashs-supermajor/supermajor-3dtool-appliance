import {
  User,
  Role,
  RolePermissionsMap,
  Session,
  AuditLog,
  SystemSettings,
  Organization,
  PublishedUrlVisit,
} from '../../types/auth';
import { WorkspaceInvitation, UserNotification } from '../../types/invitation';
import { TeamMember } from '../../types';
import {
  INITIAL_USERS,
  INITIAL_ROLES,
  INITIAL_PERMISSIONS,
  INITIAL_SETTINGS,
  INITIAL_AUDIT_LOGS,
  INITIAL_ORGANIZATIONS,
} from './initialData';

const DB_PREFIX = 'super_major_db_';

class DatabaseService {
  private getItem<T>(key: string, fallback: T): T {
    try {
      const data = localStorage.getItem(DB_PREFIX + key);
      if (data) return JSON.parse(data);
    } catch {}
    return fallback;
  }

  private setItem<T>(key: string, value: T): void {
    try {
      localStorage.setItem(DB_PREFIX + key, JSON.stringify(value));
    } catch {}
  }

  // --- Users ---
  getUsers(): User[] {
    const users = this.getItem<User[]>('users', INITIAL_USERS);
    // Readable passwords left by older versions are dropped. Seeded demo
    // accounts still on a placeholder hash keep theirs until their first
    // sign-in, which replaces it with a real hash (see authApi).
    let changed = false;
    const cleaned = users.map((u) => {
      if (u.plainPassword === undefined || /^sm_hash_(superadmin|admin|user)_sec$/.test(u.passwordHash || '')) return u;
      changed = true;
      const { plainPassword: _dropped, ...rest } = u;
      return rest as User;
    });
    if (changed) this.setItem('users', cleaned);
    return cleaned;
  }

  getUserById(id: string): User | undefined {
    return this.getUsers().find((u) => u.id === id);
  }

  getUserByEmail(email: string): User | undefined {
    return this.getUsers().find((u) => u.email.toLowerCase() === email.toLowerCase());
  }

  getUserByUsername(username: string): User | undefined {
    if (!username) return undefined;
    const clean = username.trim().toLowerCase();
    return this.getUsers().find((u) => (u.username || '').toLowerCase() === clean);
  }

  saveUser(user: User): User {
    const users = this.getUsers();
    const index = users.findIndex((u) => u.id === user.id);
    if (index >= 0) {
      users[index] = { ...user, updatedAt: new Date().toISOString() };
    } else {
      users.unshift({
        ...user,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    this.setItem('users', users);
    return user;
  }

  deleteUser(id: string): boolean {
    const users = this.getUsers().filter((u) => u.id !== id);
    this.setItem('users', users);
    return true;
  }

  // --- Roles ---
  getRoles(): Role[] {
    return this.getItem<Role[]>('roles', INITIAL_ROLES);
  }

  getRoleById(id: string): Role | undefined {
    return this.getRoles().find((r) => r.id === id);
  }

  saveRole(role: Role): Role {
    const roles = this.getRoles();
    const index = roles.findIndex((r) => r.id === role.id);
    if (index >= 0) {
      roles[index] = role;
    } else {
      roles.push(role);
    }
    this.setItem('roles', roles);
    return role;
  }

  deleteRole(id: string): boolean {
    const roles = this.getRoles().filter((r) => r.id !== id);
    this.setItem('roles', roles);
    return true;
  }

  // --- Permissions Map ---
  getPermissions(): Record<string, RolePermissionsMap> {
    return this.getItem<Record<string, RolePermissionsMap>>('permissions', INITIAL_PERMISSIONS);
  }

  getRolePermissions(roleId: string): RolePermissionsMap {
    const map = this.getPermissions();
    return (
      map[roleId] || {
        users: [],
        projects: ['view'],
        settings: ['view'],
        reports: [],
        billing: [],
        system: [],
      }
    );
  }

  saveRolePermissions(roleId: string, perms: RolePermissionsMap): void {
    const map = this.getPermissions();
    map[roleId] = perms;
    this.setItem('permissions', map);
  }

  // --- User-specific Permissions Overrides ---
  getUserCustomPermissionsMap(): Record<string, RolePermissionsMap> {
    return this.getItem<Record<string, RolePermissionsMap>>('user_permissions', {});
  }

  hasUserCustomPermissions(userId: string): boolean {
    const map = this.getUserCustomPermissionsMap();
    return Boolean(map[userId]);
  }

  getUserPermissions(userId: string): RolePermissionsMap {
    const map = this.getUserCustomPermissionsMap();
    if (map[userId]) {
      return map[userId];
    }
    const user = this.getUserById(userId);
    if (user?.roleId) {
      return this.getRolePermissions(user.roleId);
    }
    return {
      users: [],
      projects: ['view'],
      settings: ['view'],
      reports: [],
      billing: [],
      system: [],
    };
  }

  saveUserPermissions(userId: string, perms: RolePermissionsMap | null): void {
    const map = this.getUserCustomPermissionsMap();
    if (perms === null) {
      delete map[userId];
    } else {
      map[userId] = perms;
    }
    this.setItem('user_permissions', map);
  }

  // --- Sessions ---
  getSessions(): Session[] {
    return this.getItem<Session[]>('sessions', []);
  }

  getUserSessions(userId: string): Session[] {
    return this.getSessions().filter((s) => s.userId === userId);
  }

  saveSession(session: Session): Session {
    const sessions = this.getSessions();
    const index = sessions.findIndex((s) => s.id === session.id);
    if (index >= 0) {
      sessions[index] = session;
    } else {
      sessions.unshift(session);
    }
    this.setItem('sessions', sessions);
    return session;
  }

  revokeSession(sessionId: string): void {
    const sessions = this.getSessions().filter((s) => s.id !== sessionId);
    this.setItem('sessions', sessions);
  }

  revokeAllUserSessions(userId: string, exceptSessionId?: string): void {
    const sessions = this.getSessions().filter(
      (s) => s.userId !== userId || (exceptSessionId && s.id === exceptSessionId)
    );
    this.setItem('sessions', sessions);
  }

  // --- Audit Logs ---
  // Append-only: this service intentionally exposes no update/delete method
  // for audit records. LOGIN/LOGOUT (and every other audit event) are
  // permanent once created — not even a Super Admin can edit or remove one.
  getAuditLogs(): AuditLog[] {
    return this.getItem<AuditLog[]>('audit_logs', INITIAL_AUDIT_LOGS);
  }

  logEvent(log: Omit<AuditLog, 'id' | 'timestamp' | 'createdAt'>): AuditLog {
    const now = new Date().toISOString();
    const newLog: AuditLog = {
      ...log,
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      timestamp: now,
      createdAt: now,
    };
    const logs = this.getAuditLogs();
    logs.unshift(newLog);
    // Audit history must remain intact — this is a high ceiling purely to
    // protect localStorage from unbounded growth, not a retention policy.
    this.setItem('audit_logs', logs.slice(0, 20000));
    return newLog;
  }

  // --- Published URL Visits (PublishedModelPage opens) ---
  // Append-only on creation — every visit is its own record, never keyed or
  // deduped by userId+url. Only publishedUrlVisitsApi (Super Admin only) may
  // update/delete an existing record; this layer just stores whatever it's told.
  getPublishedUrlVisits(): PublishedUrlVisit[] {
    return this.getItem<PublishedUrlVisit[]>('published_url_visits', []);
  }

  createPublishedUrlVisit(data: Omit<PublishedUrlVisit, 'id' | 'createdAt' | 'updatedAt'>): PublishedUrlVisit {
    const now = new Date().toISOString();
    const visit: PublishedUrlVisit = {
      ...data,
      id: 'visit_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
      createdAt: now,
      updatedAt: now,
    };
    const visits = this.getPublishedUrlVisits();
    visits.unshift(visit);
    this.setItem('published_url_visits', visits);
    return visit;
  }

  updatePublishedUrlVisit(
    id: string,
    patch: Partial<Pick<PublishedUrlVisit, 'projectName' | 'publishedUrl'>>
  ): PublishedUrlVisit | null {
    const visits = this.getPublishedUrlVisits();
    const index = visits.findIndex((v) => v.id === id);
    if (index < 0) return null;
    // Only projectName/publishedUrl are mutable — id/userId/username/role/
    // projectId/visitedAt/createdAt are preserved untouched (original visit
    // metadata + ownership is never rewritten).
    visits[index] = { ...visits[index], ...patch, updatedAt: new Date().toISOString() };
    this.setItem('published_url_visits', visits);
    return visits[index];
  }

  deletePublishedUrlVisit(id: string): boolean {
    const visits = this.getPublishedUrlVisits();
    const next = visits.filter((v) => v.id !== id);
    const changed = next.length !== visits.length;
    this.setItem('published_url_visits', next);
    return changed;
  }

  // --- System Settings ---
  getSettings(): SystemSettings {
    return this.getItem<SystemSettings>('settings', INITIAL_SETTINGS);
  }

  saveSettings(settings: SystemSettings): SystemSettings {
    this.setItem('settings', settings);
    return settings;
  }

  // --- Organizations ---
  getOrganizations(): Organization[] {
    return this.getItem<Organization[]>('organizations', INITIAL_ORGANIZATIONS);
  }

  // --- Tokens (Verification & Reset) ---
  saveVerificationToken(email: string, tokenOrOtp: string, expiresMinutes: number = 60): void {
    const tokens = this.getItem<Record<string, { token: string; expiresAt: number }>>('verify_tokens', {});
    tokens[email.toLowerCase()] = {
      token: tokenOrOtp,
      expiresAt: Date.now() + expiresMinutes * 60 * 1000,
    };
    this.setItem('verify_tokens', tokens);
  }

  getVerificationToken(email: string): { token: string; expiresAt: number } | undefined {
    const tokens = this.getItem<Record<string, { token: string; expiresAt: number }>>('verify_tokens', {});
    return tokens[email.toLowerCase()];
  }

  removeVerificationToken(email: string): void {
    const tokens = this.getItem<Record<string, { token: string; expiresAt: number }>>('verify_tokens', {});
    delete tokens[email.toLowerCase()];
    this.setItem('verify_tokens', tokens);
  }

  savePasswordResetToken(email: string, token: string, expiresMinutes: number = 30): void {
    const tokens = this.getItem<Record<string, { token: string; email?: string; expiresAt: number }>>('reset_tokens', {});
    tokens[token] = {
      token,
      email: email.toLowerCase(),
      expiresAt: Date.now() + expiresMinutes * 60 * 1000,
    };
    // Also map by email for easy lookup
    tokens['email_' + email.toLowerCase()] = {
      token,
      expiresAt: Date.now() + expiresMinutes * 60 * 1000,
    };
    this.setItem('reset_tokens', tokens);
  }

  /** Returns the email a valid reset token was issued for and invalidates the token. */
  consumePasswordResetToken(token: string): string | null {
    const tokens = this.getItem<Record<string, { token: string; email?: string; expiresAt: number }>>('reset_tokens', {});
    const record = tokens[token];
    if (!record || !record.email || record.expiresAt <= Date.now()) return null;
    delete tokens[token];
    delete tokens['email_' + record.email];
    this.setItem('reset_tokens', tokens);
    return record.email;
  }

  verifyPasswordResetToken(token: string): boolean {
    const tokens = this.getItem<Record<string, { token: string; expiresAt: number }>>('reset_tokens', {});
    const record = tokens[token];
    if (!record) return false;
    return record.expiresAt > Date.now();
  }

  // --- Workspace Team Invitations ---
  getInvitations(): WorkspaceInvitation[] {
    return this.getItem<WorkspaceInvitation[]>('workspace_invitations', []);
  }

  getPendingInvitationsForEmail(email: string): WorkspaceInvitation[] {
    if (!email) return [];
    const normalized = email.toLowerCase().trim();
    return this.getInvitations().filter(
      (inv) => inv.status === 'PENDING' && inv.inviteeEmail.toLowerCase().trim() === normalized
    );
  }

  getInvitationsByInviter(inviterEmail: string): WorkspaceInvitation[] {
    if (!inviterEmail) return [];
    const normalized = inviterEmail.toLowerCase().trim();
    return this.getInvitations().filter(
      (inv) => inv.inviterEmail.toLowerCase().trim() === normalized
    );
  }

  createInvitation(
    data: Omit<WorkspaceInvitation, 'id' | 'createdAt' | 'status'>
  ): WorkspaceInvitation {
    const invitations = this.getInvitations();
    const newInvitation: WorkspaceInvitation = {
      ...data,
      id: 'inv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      inviteeEmail: data.inviteeEmail.toLowerCase().trim(),
      inviterEmail: data.inviterEmail.toLowerCase().trim(),
    };

    // Remove any previous pending duplicate for same recipient and workspace
    const filtered = invitations.filter(
      (inv) =>
        !(
          inv.status === 'PENDING' &&
          inv.workspaceOwnerKey === data.workspaceOwnerKey &&
          inv.inviteeEmail.toLowerCase().trim() === newInvitation.inviteeEmail
        )
    );

    filtered.unshift(newInvitation);
    this.setItem('workspace_invitations', filtered);

    // Create a notification for the invitee
    this.addNotification({
      recipientEmail: newInvitation.inviteeEmail,
      title: 'Workspace Invitation',
      message: `${data.inviterName || 'A collaborator'} invited you to join "${data.workspaceName}" as ${data.role}.`,
      type: 'INVITE_RECEIVED',
      invitationId: newInvitation.id,
    });

    // Notify other components of the change
    try {
      window.dispatchEvent(new CustomEvent('sm_invitations_updated', { detail: newInvitation }));
    } catch {}

    return newInvitation;
  }

  acceptInvitation(
    invitationId: string,
    responder: { id?: string; firstName?: string; lastName?: string; email: string }
  ): { success: boolean; invitation?: WorkspaceInvitation; error?: string } {
    const invitations = this.getInvitations();
    const invIndex = invitations.findIndex((i) => i.id === invitationId);
    if (invIndex === -1) {
      return { success: false, error: 'Invitation not found' };
    }

    const invitation = invitations[invIndex];
    if (invitation.status !== 'PENDING') {
      return { success: false, error: `Invitation already ${invitation.status.toLowerCase()}` };
    }

    invitation.status = 'ACCEPTED';
    invitation.respondedAt = new Date().toISOString();
    invitations[invIndex] = invitation;
    this.setItem('workspace_invitations', invitations);

    const responderName =
      `${responder.firstName || ''} ${responder.lastName || ''}`.trim() ||
      invitation.inviteeName ||
      responder.email;

    const words = responderName.split(/\s+/).filter(Boolean);
    const initial =
      words.length > 1
        ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
        : responderName.slice(0, 2).toUpperCase() || 'U';

    const bgColors = ['var(--blue)', 'var(--clay)', 'var(--purple)', 'var(--moss)', 'var(--ochre)'];
    const newMember: TeamMember = {
      id: 'tm-' + Date.now(),
      name: responderName,
      role: invitation.role,
      email: invitation.inviteeEmail.toLowerCase().trim(),
      initial,
      bg: bgColors[Math.floor(Math.random() * bgColors.length)],
      status: 'Active',
      addedAt: 'Just now',
    };

    // Add member to inviter's workspace team_members in localStorage
    const ownerPrefix = `supermajor_${invitation.workspaceOwnerKey}_`;
    try {
      const existingMembersRaw = localStorage.getItem(ownerPrefix + 'team_members');
      const existingMembers: TeamMember[] = existingMembersRaw ? JSON.parse(existingMembersRaw) : [];
      // Prevent duplicates by email
      const alreadyPresent = existingMembers.some(
        (m) => m.email.toLowerCase().trim() === newMember.email
      );
      if (!alreadyPresent) {
        existingMembers.push(newMember);
        localStorage.setItem(ownerPrefix + 'team_members', JSON.stringify(existingMembers));
      }
    } catch {}

    // Add notification for inviter
    this.addNotification({
      recipientEmail: invitation.inviterEmail,
      title: 'Invitation Accepted',
      message: `${responderName} (${invitation.inviteeEmail}) accepted your invitation to join "${invitation.workspaceName}" as ${invitation.role}.`,
      type: 'INVITE_ACCEPTED',
      invitationId: invitation.id,
    });

    try {
      window.dispatchEvent(new CustomEvent('sm_invitations_updated', { detail: invitation }));
      window.dispatchEvent(new CustomEvent('sm_team_members_updated', { detail: newMember }));
    } catch {}

    return { success: true, invitation };
  }

  declineInvitation(
    invitationId: string,
    responder: { id?: string; firstName?: string; lastName?: string; email: string }
  ): { success: boolean; invitation?: WorkspaceInvitation; error?: string } {
    const invitations = this.getInvitations();
    const invIndex = invitations.findIndex((i) => i.id === invitationId);
    if (invIndex === -1) {
      return { success: false, error: 'Invitation not found' };
    }

    const invitation = invitations[invIndex];
    if (invitation.status !== 'PENDING') {
      return { success: false, error: `Invitation already ${invitation.status.toLowerCase()}` };
    }

    invitation.status = 'DECLINED';
    invitation.respondedAt = new Date().toISOString();
    invitations[invIndex] = invitation;
    this.setItem('workspace_invitations', invitations);

    const responderName =
      `${responder.firstName || ''} ${responder.lastName || ''}`.trim() ||
      invitation.inviteeName ||
      responder.email;

    // Add notification for inviter
    this.addNotification({
      recipientEmail: invitation.inviterEmail,
      title: 'Invitation Declined',
      message: `${responderName} (${invitation.inviteeEmail}) declined the invitation to join "${invitation.workspaceName}".`,
      type: 'INVITE_DECLINED',
      invitationId: invitation.id,
    });

    try {
      window.dispatchEvent(new CustomEvent('sm_invitations_updated', { detail: invitation }));
    } catch {}

    return { success: true, invitation };
  }

  cancelInvitation(invitationId: string): boolean {
    const invitations = this.getInvitations();
    const next = invitations.filter((i) => i.id !== invitationId);
    const changed = next.length !== invitations.length;
    if (changed) {
      this.setItem('workspace_invitations', next);
      try {
        window.dispatchEvent(new CustomEvent('sm_invitations_updated', { detail: { id: invitationId } }));
      } catch {}
    }
    return changed;
  }

  // --- Notifications ---
  getNotificationsForUser(email: string): UserNotification[] {
    if (!email) return [];
    const normalized = email.toLowerCase().trim();
    const all = this.getItem<UserNotification[]>('user_notifications', []);
    return all.filter((n) => n.recipientEmail.toLowerCase().trim() === normalized);
  }

  addNotification(
    notif: Omit<UserNotification, 'id' | 'createdAt' | 'read'>
  ): UserNotification {
    const all = this.getItem<UserNotification[]>('user_notifications', []);
    const newNotif: UserNotification = {
      ...notif,
      id: 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      read: false,
      createdAt: new Date().toISOString(),
      recipientEmail: notif.recipientEmail.toLowerCase().trim(),
    };
    all.unshift(newNotif);
    // Keep last 100 notifications
    this.setItem('user_notifications', all.slice(0, 100));

    try {
      window.dispatchEvent(new CustomEvent('sm_notifications_updated', { detail: newNotif }));
    } catch {}

    return newNotif;
  }

  markNotificationsRead(email: string): void {
    if (!email) return;
    const normalized = email.toLowerCase().trim();
    const all = this.getItem<UserNotification[]>('user_notifications', []);
    const updated = all.map((n) =>
      n.recipientEmail.toLowerCase().trim() === normalized ? { ...n, read: true } : n
    );
    this.setItem('user_notifications', updated);
    try {
      window.dispatchEvent(new CustomEvent('sm_notifications_updated'));
    } catch {}
  }

  markNotificationRead(id: string): void {
    const all = this.getItem<UserNotification[]>('user_notifications', []);
    const updated = all.map((n) => (n.id === id ? { ...n, read: true } : n));
    this.setItem('user_notifications', updated);
    try {
      window.dispatchEvent(new CustomEvent('sm_notifications_updated'));
    } catch {}
  }

  getUnreadNotificationCount(email: string): number {
    return this.getNotificationsForUser(email).filter((n) => !n.read).length;
  }

  notifyUsers(
    recipientEmails: string[],
    notif: Omit<UserNotification, 'id' | 'createdAt' | 'read' | 'recipientEmail'>
  ): UserNotification[] {
    const seen = new Set<string>();
    const created: UserNotification[] = [];
    for (const raw of recipientEmails) {
      const email = (raw || '').toLowerCase().trim();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      created.push(this.addNotification({ ...notif, recipientEmail: email }));
    }
    return created;
  }

  // --- Live Projects Registry (For Super Admin & Admin Live URL Visibility) ---
  getLiveProjects(): LiveProjectRecord[] {
    const savedList = this.getItem<LiveProjectRecord[]>('live_projects', []);
    
    // Merge saved projects, initial seeded projects, and all user localStorages
    try {
      const mergedMap = new Map<string, LiveProjectRecord>();

      // 1. Initial seeds (always ensure baseline live projects exist)
      INITIAL_LIVE_PROJECTS.forEach((p) => mergedMap.set(p.id, p));

      // 2. Any previously saved live projects
      savedList.forEach((p) => mergedMap.set(p.id, p));

      // 3. Scan all localStorage user project buckets
      if (typeof window !== 'undefined' && window.localStorage) {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('supermajor_') && key.endsWith('_projects')) {
            try {
              const raw = localStorage.getItem(key);
              if (raw) {
                const projs = JSON.parse(raw);
                if (Array.isArray(projs)) {
                  // Resolve user from key: e.g. supermajor_usr_client_projects or supermajor_client@aerobar.com_projects
                  const userKeyPart = key.replace(/^supermajor_/, '').replace(/_projects$/, '');
                  let ownerUser = this.getUserById(userKeyPart) ||
                                  this.getUserByEmail(userKeyPart) ||
                                  this.getUserByUsername(userKeyPart);

                  const isClientKey = userKeyPart.includes('client') || userKeyPart.includes('usr_client');
                  if (!ownerUser && isClientKey) {
                    ownerUser = this.getUserByEmail('client@aerobar.com') || this.getUserByUsername('client');
                  }

                  const ownerUsername = ownerUser?.username || (isClientKey ? 'client' : userKeyPart);
                  const ownerName = ownerUser
                    ? `${ownerUser.firstName} ${ownerUser.lastName}`.trim()
                    : (ownerUsername === 'client' ? 'Sasikumar Raman (userclient)' : ownerUsername);
                  const ownerEmail = ownerUser?.email || `${ownerUsername}@supermajor.io`;
                  const ownerRole = ownerUser?.roleType || 'USER';

                  projs.forEach((p: any) => {
                    const existing = mergedMap.get(p.id);
                    const isPublished = Boolean(
                      p.publicUrl ||
                      p.status === 'published' ||
                      p.published ||
                      (p.models && p.models.some((m: any) => m.status === 'published')) ||
                      (p.models && p.models.length > 0) // if user created models in project, ensure it's accessible
                    );

                    const resolvedUsername = p.ownerUsername || ownerUsername;
                    const slug = p.projectSlug || (p.name ? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : p.id);
                    const publicUrl = p.publicUrl || `/${resolvedUsername}/${slug}`;

                    mergedMap.set(p.id, {
                      id: p.id,
                      name: p.name || 'Untitled Project',
                      desc: p.desc || existing?.desc || '',
                      category: p.cat || existing?.category || 'Eyewear',
                      ownerUsername: resolvedUsername,
                      ownerName: existing?.ownerName || (resolvedUsername === 'client' ? 'Sasikumar Raman (userclient)' : ownerName),
                      ownerEmail: existing?.ownerEmail || ownerEmail,
                      ownerRole: existing?.ownerRole || ownerRole,
                      status: isPublished ? 'Live' : (existing?.status || 'Draft'),
                      publicUrl,
                      canonicalUrl: publicUrl,
                      modelsCount: p.models?.length || existing?.modelsCount || 1,
                      trianglesBudget: existing?.trianglesBudget || 60000,
                      publishedAt: p.publishedAt || existing?.publishedAt || (isPublished ? new Date().toISOString() : undefined),
                      updatedAt: p.updatedAt || new Date().toISOString(),
                      version: p.publishedVersion || existing?.version || 'v1.0.0',
                    });
                  });
                }
              }
            } catch {}
          }
        }
      }
      const deletedSet = new Set(this.getItem<string[]>('deleted_live_projects', []));
      return Array.from(mergedMap.values()).filter((p) => !deletedSet.has(p.id));
    } catch {
      const deletedSet = new Set(this.getItem<string[]>('deleted_live_projects', []));
      const fallback = savedList.length > 0 ? savedList : INITIAL_LIVE_PROJECTS;
      return fallback.filter((p) => !deletedSet.has(p.id));
    }
  }

  saveLiveProject(project: LiveProjectRecord): LiveProjectRecord {
    const deletedList = this.getItem<string[]>('deleted_live_projects', []);
    if (deletedList.includes(project.id)) {
      this.setItem('deleted_live_projects', deletedList.filter(id => id !== project.id));
    }
    const list = this.getLiveProjects();
    const index = list.findIndex((p) => p.id === project.id);
    if (index >= 0) {
      list[index] = { ...list[index], ...project, updatedAt: new Date().toISOString() };
    } else {
      list.unshift({
        ...project,
        publishedAt: project.publishedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    this.setItem('live_projects', list);
    try {
      window.dispatchEvent(new CustomEvent('sm_live_projects_updated', { detail: project }));
    } catch {}
    return project;
  }

  deleteLiveProject(id: string): boolean {
    const deletedList = this.getItem<string[]>('deleted_live_projects', []);
    if (!deletedList.includes(id)) {
      deletedList.push(id);
      this.setItem('deleted_live_projects', deletedList);
    }
    const list = this.getLiveProjects().filter((p) => p.id !== id);
    this.setItem('live_projects', list);
    try {
      window.dispatchEvent(new CustomEvent('sm_live_projects_updated', { detail: { id } }));
    } catch {}
    return true;
  }

  // Reset entire database to factory seeds
  resetToFactory(): void {
    localStorage.removeItem(DB_PREFIX + 'users');
    localStorage.removeItem(DB_PREFIX + 'roles');
    localStorage.removeItem(DB_PREFIX + 'permissions');
    localStorage.removeItem(DB_PREFIX + 'sessions');
    localStorage.removeItem(DB_PREFIX + 'audit_logs');
    localStorage.removeItem(DB_PREFIX + 'published_url_visits');
    localStorage.removeItem(DB_PREFIX + 'live_projects');
    localStorage.removeItem(DB_PREFIX + 'settings');
    localStorage.removeItem(DB_PREFIX + 'organizations');
    localStorage.removeItem(DB_PREFIX + 'verify_tokens');
    localStorage.removeItem(DB_PREFIX + 'reset_tokens');
  }
}

export interface LiveProjectRecord {
  id: string;
  name: string;
  desc?: string;
  category: string;
  ownerUsername: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerRole?: string;
  status: 'Live' | 'Draft';
  publicUrl: string;
  canonicalUrl?: string;
  modelsCount: number;
  trianglesBudget?: number;
  publishedAt?: string;
  updatedAt?: string;
  version?: string;
}

export const INITIAL_LIVE_PROJECTS: LiveProjectRecord[] = [
  {
    id: 'proj_live_subash_1',
    name: 'Subash Pro Footwear Collection',
    desc: 'High-performance interactive 3D footwear models with material variants',
    category: 'Footwear',
    ownerUsername: 'subash.s',
    ownerName: 'Subash S',
    ownerEmail: 'subash.s@supermajor.in',
    ownerRole: 'USER',
    status: 'Live',
    publicUrl: '/subash.s/shoe-collection',
    modelsCount: 3,
    trianglesBudget: 60000,
    publishedAt: '2026-09-05T08:15:00.000Z',
    updatedAt: '2026-09-05T08:15:00.000Z',
    version: 'v1.2.0',
  },
  {
    id: 'proj_live_aerobar_1',
    name: 'SS26 Eyewear Clip-on Range',
    desc: 'Spring clip-on luxury acetate frames for the international .com launch',
    category: 'Eyewear',
    ownerUsername: 'admin',
    ownerName: 'Priya Sharma',
    ownerEmail: 'admin@supermajor.io',
    ownerRole: 'ADMIN',
    status: 'Live',
    publicUrl: '/admin/ss26-eyewear',
    modelsCount: 3,
    trianglesBudget: 45000,
    publishedAt: '2026-09-04T11:20:00.000Z',
    updatedAt: '2026-09-04T11:20:00.000Z',
    version: 'v1.0.4',
  },
  {
    id: 'proj_live_nordlys_1',
    name: 'Nordlys Minimalist Chronograph',
    desc: 'Precision stainless steel case watches with interchangeable leather straps',
    category: 'Watches',
    ownerUsername: 'client',
    ownerName: 'Sasikumar Raman (userclient)',
    ownerEmail: 'client@aerobar.com',
    ownerRole: 'USER',
    status: 'Live',
    publicUrl: '/client/nordlys-chronograph',
    modelsCount: 2,
    trianglesBudget: 40000,
    publishedAt: '2026-09-05T09:40:00.000Z',
    updatedAt: '2026-09-05T09:40:00.000Z',
    version: 'v1.1.0',
  },
  {
    id: 'proj_live_client_new2',
    name: 'New - 2 Studio Collection',
    desc: 'New02 Luxury collection with interactive 3D models and materials',
    category: 'Eyewear',
    ownerUsername: 'client',
    ownerName: 'Sasikumar Raman (userclient)',
    ownerEmail: 'client@aerobar.com',
    ownerRole: 'USER',
    status: 'Live',
    publicUrl: '/client/new-2',
    modelsCount: 3,
    trianglesBudget: 60000,
    publishedAt: '2026-09-05T09:50:00.000Z',
    updatedAt: '2026-09-05T09:50:00.000Z',
    version: 'v1.0.0',
  },
  {
    id: 'proj_live_client_prod3',
    name: 'New product-3 Collection',
    desc: 'Interactive 3D asset collection with GLTF materials and live URL',
    category: 'Other',
    ownerUsername: 'client',
    ownerName: 'Sasikumar Raman (userclient)',
    ownerEmail: 'client@aerobar.com',
    ownerRole: 'USER',
    status: 'Live',
    publicUrl: '/client/new-product-3',
    modelsCount: 1,
    trianglesBudget: 120000,
    publishedAt: '2026-09-05T10:00:00.000Z',
    updatedAt: '2026-09-05T10:00:00.000Z',
    version: 'v1.0.0',
  },
  {
    id: 'proj_live_supermajor_1',
    name: 'Kestrel Leather Crossbody Pouch',
    desc: 'Premium full-grain leather goods with custom hardware and AR placement',
    category: 'Handbags',
    ownerUsername: 'supermajor',
    ownerName: 'Alex Vance',
    ownerEmail: 'superadmin@supermajor.io',
    ownerRole: 'SUPER_ADMIN',
    status: 'Live',
    publicUrl: '/supermajor/kestrel-crossbody',
    modelsCount: 1,
    trianglesBudget: 60000,
    publishedAt: '2026-09-05T10:10:00.000Z',
    updatedAt: '2026-09-05T10:10:00.000Z',
    version: 'v2.0.0',
  },
];

export const db = new DatabaseService();

