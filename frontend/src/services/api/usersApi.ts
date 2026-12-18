import { db } from '../db/database';
import { passwordPolicyError } from '../auth/passwordPolicy';
import { User, SafeUser, UserStatus, RoleType } from '../../types/auth';
import { DEFAULT_ROLE_ID, saveLocalProfile, serverAccounts } from './serverAccounts';

export interface UserFilters {
  search?: string;
  role?: string;
  status?: string;
  organization?: string;
  sortBy?: 'name' | 'email' | 'role' | 'created' | 'status';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

/** The account's id on the server, where sign-in and roles are decided. */
function serverIdOf(user: User): string {
  if (!user.serverId) throw new Error(`${user.email} is an example user without an account on the server.`);
  return user.serverId;
}

/** True when both users belong to the same workspace (organization). */
export function sameOrganization(
  a: Pick<User, 'organizationId' | 'organizationName'>,
  b: Pick<User, 'organizationId' | 'organizationName'>
): boolean {
  if (a.organizationId && b.organizationId) return a.organizationId === b.organizationId;
  // Accounts from before organizations were linked by id: match by name.
  const an = (a.organizationName || '').trim().toLowerCase();
  const bn = (b.organizationName || '').trim().toLowerCase();
  return Boolean(an) && an === bn;
}

/**
 * Whether `caller` may see and manage `target`. Super Admins manage everyone;
 * an Admin manages only the regular users of their own workspace.
 */
export function canManageUser(caller: SafeUser, target: Pick<User, 'roleType' | 'organizationId' | 'organizationName'>): boolean {
  if (caller.roleType === 'SUPER_ADMIN') return true;
  if (caller.roleType !== 'ADMIN') return false;
  return target.roleType === 'USER' && sameOrganization(caller, target);
}

/** Resolves the role a user should get: an explicit role id wins, else the default for the type. */
function resolveRole(roleId: string | undefined, roleType: RoleType | undefined): { roleId: string; roleType: RoleType } {
  if (roleId) {
    const role = db.getRoleById(roleId);
    if (!role) throw new Error('That role no longer exists.');
    return { roleId: role.id, roleType: role.key };
  }
  const type = roleType || 'USER';
  return { roleId: DEFAULT_ROLE_ID[type], roleType: type };
}

/** The organization's id and name, from its id (Super Admin forms pick from the list). */
function resolveOrganization(organizationId?: string, organizationName?: string): { organizationId?: string; organizationName?: string } {
  if (organizationId) {
    const org = db.getOrganizations().find((o) => o.id === organizationId);
    if (!org) throw new Error('That workspace no longer exists.');
    return { organizationId: org.id, organizationName: org.name };
  }
  return { organizationName };
}

export const usersApi = {
  // Server-side authorization check
  checkPermission(caller: SafeUser, action: 'view' | 'create' | 'edit' | 'delete'): void {
    if (caller.roleType === 'SUPER_ADMIN') return;
    const permissions = db.getUserPermissions(caller.id);
    if (!permissions.users.includes(action)) {
      throw new Error(`Unauthorized: User lacks '${action}' permission for users.`);
    }
  },

  async listUsers(caller: SafeUser, filters: UserFilters = {}): Promise<{
    users: SafeUser[];
    total: number;
    page: number;
    totalPages: number;
  }> {
    this.checkPermission(caller, 'view');
    // Only people who can really sign in are listed.
    const accounts = await serverAccounts.list();
    // An Admin gets only the people they added, who share the Admin's workspace.
    const workspace =
      caller.roleType === 'SUPER_ADMIN'
        ? {}
        : { organizationId: caller.organizationId, organizationName: caller.organizationName };
    let users = accounts.map((account) => saveLocalProfile(account, workspace));

    // Scoped restriction: Admins cannot see Super Admins unless Super Admin themselves
    if (caller.roleType !== 'SUPER_ADMIN') {
      users = users.filter((u) => canManageUser(caller, u));
    }

    // Search filter
    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      users = users.filter(
        (u) =>
          u.firstName.toLowerCase().includes(q) ||
          u.lastName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.organizationName && u.organizationName.toLowerCase().includes(q))
      );
    }

    // Role filter
    if (filters.role && filters.role !== 'ALL') {
      users = users.filter((u) => u.roleType === filters.role || u.roleId === filters.role);
    }

    // Status filter
    if (filters.status && filters.status !== 'ALL') {
      users = users.filter((u) => u.status === filters.status);
    }

    // Organization filter
    if (filters.organization && filters.organization !== 'ALL') {
      users = users.filter((u) => u.organizationId === filters.organization || u.organizationName === filters.organization);
    }

    // Sort
    const sortBy = filters.sortBy || 'created';
    const sortOrder = filters.sortOrder || 'desc';
    users.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'name') cmp = `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
      else if (sortBy === 'email') cmp = a.email.localeCompare(b.email);
      else if (sortBy === 'role') cmp = a.roleType.localeCompare(b.roleType);
      else if (sortBy === 'status') cmp = a.status.localeCompare(b.status);
      else cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return sortOrder === 'desc' ? -cmp : cmp;
    });

    const total = users.length;
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const totalPages = Math.ceil(total / limit) || 1;
    const paginated = users.slice((page - 1) * limit, page * limit);

    return { users: paginated, total, page, totalPages };
  },

  async createUser(caller: SafeUser, data: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    password: string;
    roleType: RoleType;
    roleId?: string;
    organizationId?: string;
    organizationName?: string;
    jobTitle?: string;
    country?: string;
    status?: UserStatus;
  }): Promise<SafeUser> {
    this.checkPermission(caller, 'create');

    const role = resolveRole(data.roleId, data.roleType);
    let org = resolveOrganization(data.organizationId, data.organizationName);
    if (caller.roleType !== 'SUPER_ADMIN') {
      // Admins add regular users to their own workspace only.
      if (role.roleType !== 'USER') throw new Error('Admins can only add regular users.');
      org = { organizationId: caller.organizationId, organizationName: caller.organizationName };
    }

    const policyError = passwordPolicyError(data.password);
    if (policyError) throw new Error(policyError);

    const account = await serverAccounts.create({
      email: data.email,
      password: data.password,
      role: role.roleType,
      firstName: data.firstName,
      lastName: data.lastName,
    });

    const newUser: User = {
      ...saveLocalProfile(account),
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      phone: data.phone?.trim(),
      roleId: role.roleId,
      organizationId: org.organizationId,
      organizationName: org.organizationName || caller.organizationName,
      jobTitle: data.jobTitle || '',
      country: data.country || 'United States',
    };
    db.saveUser(newUser);

    db.logEvent({
      userId: caller.id,
      userEmail: caller.email,
      userName: `${caller.firstName} ${caller.lastName}`,
      action: 'USER_CREATED',
      resource: `User: ${newUser.id}`,
      resourceId: newUser.id,
      ip: '127.0.0.1',
      device: 'Admin Console',
      status: 'SUCCESS',
      details: `Created new user ${newUser.email} with role ${newUser.roleType}.`,
    });

    return newUser;
  },

  async updateUser(caller: SafeUser, userId: string, data: Partial<User>): Promise<SafeUser> {
    this.checkPermission(caller, 'edit');
    const target = db.getUserById(userId);
    if (!target) throw new Error('User not found.');

    if (!canManageUser(caller, target)) {
      throw new Error('You can only manage users in your own workspace.');
    }

    // A role change always changes the permission set with it.
    const changes: Partial<User> = { ...data };
    if (data.roleId !== undefined || (data.roleType && data.roleType !== target.roleType)) {
      const role = resolveRole(data.roleId, data.roleType);
      changes.roleId = role.roleId;
      changes.roleType = role.roleType;
    }
    if (data.organizationId !== undefined) {
      Object.assign(changes, resolveOrganization(data.organizationId, data.organizationName));
    }
    if (caller.roleType !== 'SUPER_ADMIN') {
      if (changes.roleType && changes.roleType !== 'USER') throw new Error('Admins can only manage regular users.');
      delete changes.organizationId;
      delete changes.organizationName;
    }
    if (caller.id === target.id && changes.roleType && changes.roleType !== target.roleType) {
      throw new Error('You cannot change your own role.');
    }

    const updatedUser: User = {
      ...target,
      ...changes,
      id: target.id,
      updatedAt: new Date().toISOString(),
    };

    await serverAccounts.update(serverIdOf(target), {
      firstName: updatedUser.firstName,
      lastName: updatedUser.lastName,
      ...(updatedUser.roleType !== target.roleType ? { role: updatedUser.roleType } : {}),
    });
    db.saveUser(updatedUser);

    db.logEvent({
      userId: caller.id,
      userEmail: caller.email,
      userName: `${caller.firstName} ${caller.lastName}`,
      action: 'USER_UPDATED',
      resource: `User: ${userId}`,
      resourceId: userId,
      ip: '127.0.0.1',
      device: 'Admin Console',
      status: 'SUCCESS',
      details: `Updated details for ${target.email}.`,
    });

    return updatedUser;
  },

  async setUserStatus(caller: SafeUser, userId: string, status: UserStatus): Promise<SafeUser> {
    this.checkPermission(caller, 'edit');
    const target = db.getUserById(userId);
    if (!target) throw new Error('User not found.');

    if (!canManageUser(caller, target)) {
      throw new Error('You can only manage users in your own workspace.');
    }

    if (caller.id === userId && status !== 'ACTIVE') {
      throw new Error('Cannot change status of your own active account.');
    }

    await serverAccounts.update(serverIdOf(target), { disabled: status !== 'ACTIVE' });
    target.status = status;
    if (status === 'ACTIVE') {
      target.failedLoginAttempts = 0;
      target.lockedUntil = null;
    }
    db.saveUser(target);

    if (status === 'SUSPENDED' || status === 'LOCKED') {
      db.revokeAllUserSessions(userId);
    }

    db.logEvent({
      userId: caller.id,
      userEmail: caller.email,
      userName: `${caller.firstName} ${caller.lastName}`,
      action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : status === 'ACTIVE' ? 'USER_ACTIVATED' : 'USER_UPDATED',
      resource: `User: ${userId}`,
      resourceId: userId,
      ip: '127.0.0.1',
      device: 'Admin Console',
      status: 'SUCCESS',
      details: `Changed status of ${target.email} to ${status}.`,
    });

    return target;
  },

  async resetUserPassword(caller: SafeUser, userId: string, newPass: string): Promise<void> {
    this.checkPermission(caller, 'edit');
    const target = db.getUserById(userId);
    if (!target) throw new Error('User not found.');

    if (!canManageUser(caller, target)) {
      throw new Error('You can only manage users in your own workspace.');
    }
    const policyError = passwordPolicyError(newPass);
    if (policyError) throw new Error(policyError);

    await serverAccounts.update(serverIdOf(target), { password: newPass });
    target.failedLoginAttempts = 0;
    target.lockedUntil = null;
    db.saveUser(target);
    db.revokeAllUserSessions(userId);

    db.logEvent({
      userId: caller.id,
      userEmail: caller.email,
      userName: `${caller.firstName} ${caller.lastName}`,
      action: 'PASSWORD_RESET_SUCCESS',
      resource: `User: ${userId}`,
      resourceId: userId,
      ip: '127.0.0.1',
      device: 'Admin Console',
      status: 'SUCCESS',
      details: `Administrator manually reset password for ${target.email}.`,
    });
  },

  async deleteUser(caller: SafeUser, userId: string): Promise<boolean> {
    this.checkPermission(caller, 'delete');
    const target = db.getUserById(userId);
    if (!target) throw new Error('User not found.');

    if (target.roleType === 'SUPER_ADMIN') {
      throw new Error('Forbidden: Super Administrator accounts cannot be deleted.');
    }

    if (caller.id === userId) {
      throw new Error('Cannot delete your own active account.');
    }

    await serverAccounts.remove(serverIdOf(target));
    db.deleteUser(userId);
    db.revokeAllUserSessions(userId);

    db.logEvent({
      userId: caller.id,
      userEmail: caller.email,
      userName: `${caller.firstName} ${caller.lastName}`,
      action: 'USER_DELETED',
      resource: `User: ${userId}`,
      resourceId: userId,
      ip: '127.0.0.1',
      device: 'Admin Console',
      status: 'SUCCESS',
      details: `Deleted user account ${target.email}.`,
    });

    return true;
  },

  exportUsersCsv(caller: SafeUser): string {
    this.checkPermission(caller, 'export');
    let users = db.getUsers();
    if (caller.roleType !== 'SUPER_ADMIN') {
      users = users.filter((u) => canManageUser(caller, u));
    }

    const isSuper = caller.roleType === 'SUPER_ADMIN';
    const headers = isSuper
      ? ['ID', 'First Name', 'Last Name', 'Email', 'Role', 'Organization', 'Status', 'Email Verified', 'Created At']
      : ['ID', 'First Name', 'Last Name', 'Email', 'Role', 'Organization', 'Status', 'Email Verified', 'Created At'];

    const rows = users.map((u) => {
      const row = [
        u.id,
        `"${u.firstName}"`,
        `"${u.lastName}"`,
        `"${u.email}"`,
        u.roleType,
      ];
      row.push(
        `"${u.organizationName || ''}"`,
        u.status,
        u.emailVerified ? 'Yes' : 'No',
        u.createdAt
      );
      return row;
    });

    return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  },
};
