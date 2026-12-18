import React, { createContext, useContext, useState, useEffect } from 'react';
import { SafeUser, Session, RoleType, PermissionCategory, PermissionAction, RolePermissionsMap } from '../types/auth';
import { authApi, AuthResponse } from '../services/api/authApi';
import { db } from '../services/db/database';
import type { GoogleUserProfile } from '../services/auth/googleAuth';
import { saveLocalProfile, serverAccounts } from '../services/api/serverAccounts';
import { ServerError } from '../services/api/serverApi';

interface AuthContextType {
  currentUser: SafeUser | null;
  currentSession: Session | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  role: RoleType | null;
  permissions: RolePermissionsMap;
  login: (email: string, pass: string, rememberMe?: boolean) => Promise<{ success: boolean; error?: string; errorCode?: string; requiresMfa?: boolean; mfaUserId?: string; user?: SafeUser }>;
  loginWithGoogle: (profile: GoogleUserProfile) => Promise<{ success: boolean; error?: string; errorCode?: string; user?: SafeUser }>;
  verifyMfa: (userId: string, codeOrBackup: string, isBackupCode?: boolean) => Promise<AuthResponse>;
  logout: () => Promise<void>;
  refreshUser: () => void;
  hasPermission: (category: PermissionCategory, action: PermissionAction) => boolean;
  isRole: (role: RoleType) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

const AUTH_USER_KEY = 'super_major_auth_user';
const AUTH_SESSION_KEY = 'super_major_auth_session';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<SafeUser | null>(() => {
    try {
      const saved = localStorage.getItem(AUTH_USER_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });

  const [currentSession, setCurrentSession] = useState<Session | null>(() => {
    try {
      const saved = localStorage.getItem(AUTH_SESSION_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });

  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(AUTH_USER_KEY);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentSession) {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(currentSession));
    } else {
      localStorage.removeItem(AUTH_SESSION_KEY);
    }
  }, [currentSession]);

  // This browser remembers who was signed in, but the server decides: a removed
  // or suspended account, or an expired sign-in, ends here. Without a connection
  // the editor stays usable.
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    serverAccounts
      .me()
      .then((account) => {
        if (cancelled) return;
        if (account.email !== currentUser.email.toLowerCase()) throw new ServerError(401, 'Signed in as someone else.');
        setCurrentUser(saveLocalProfile(account));
      })
      .catch((err) => {
        if (cancelled || !(err instanceof ServerError) || err.status !== 401) return;
        setCurrentUser(null);
        setCurrentSession(null);
      });
    return () => {
      cancelled = true;
    };
    // Only for the sign-in remembered from before; a new one was just checked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshUser = () => {
    try {
      const savedUser = localStorage.getItem(AUTH_USER_KEY);
      const savedSession = localStorage.getItem(AUTH_SESSION_KEY);
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        const fresh = db.getUserById(parsed.id);
        setCurrentUser(fresh || parsed);
      }
      if (savedSession) {
        setCurrentSession(JSON.parse(savedSession));
      }
    } catch {}

    if (currentUser) {
      const fresh = db.getUserById(currentUser.id);
      if (fresh) setCurrentUser(fresh);
    }
  };

  const login = async (email: string, pass: string, rememberMe: boolean = false) => {
    setIsLoading(true);
    try {
      const res = await authApi.login(email, pass, rememberMe);
      if (res.success && res.user && res.sessionId) {
        setCurrentUser(res.user);
        const session = db.getSessions().find((s) => s.id === res.sessionId) || null;
        setCurrentSession(session);
        return { success: true, user: res.user };
      }
      return {
        success: false,
        error: res.error,
        requiresMfa: res.requiresMfa,
        mfaUserId: res.mfaUserId,
        errorCode: res.errorCode,
      };
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithGoogle = async (profile: GoogleUserProfile) => {
    setIsLoading(true);
    try {
      const res = await authApi.loginWithGoogle(profile);
      if (res.success && res.user && res.sessionId) {
        setCurrentUser(res.user);
        const session = db.getSessions().find((s) => s.id === res.sessionId) || null;
        setCurrentSession(session);
        return { success: true, user: res.user };
      }
      return { success: false, error: res.error, errorCode: res.errorCode };
    } finally {
      setIsLoading(false);
    }
  };

  const verifyMfa = async (userId: string, codeOrBackup: string, isBackupCode: boolean = false) => {
    setIsLoading(true);
    try {
      const res = await authApi.verifyMfa(userId, codeOrBackup, isBackupCode);
      if (res.success && res.user && res.sessionId) {
        setCurrentUser(res.user);
        const session = db.getSessions().find((s) => s.id === res.sessionId) || null;
        setCurrentSession(session);
      }
      return res;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    if (currentSession) {
      await authApi.logout(currentSession.id);
    }
    setCurrentUser(null);
    setCurrentSession(null);
  };

  // Idle timeout (System Settings → Session timeout): activity in any tab
  // counts; after that many minutes without any, this session signs out.
  useEffect(() => {
    if (!currentSession) return;
    const ACTIVITY_KEY = 'sm_last_activity_at';
    const markActive = () => {
      try {
        localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
      } catch { }
    };
    let lastMark = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastMark > 30_000) {
        lastMark = now;
        markActive();
      }
    };
    markActive();
    const events = ['mousedown', 'keydown', 'touchstart', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const check = window.setInterval(() => {
      const minutes = db.getSettings().authentication.sessionTimeoutMinutes;
      if (!(minutes > 0)) return;
      const last = Number(localStorage.getItem(ACTIVITY_KEY)) || Date.now();
      if (Date.now() - last > minutes * 60_000) logout();
    }, 60_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.clearInterval(check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSession?.id]);

  const permissions: RolePermissionsMap = currentUser
    ? db.getUserPermissions(currentUser.id)
    : {
        users: [],
        projects: [],
        settings: [],
        reports: [],
        billing: [],
        system: [],
      };

  const hasPermission = (category: PermissionCategory, action: PermissionAction): boolean => {
    if (!currentUser) return false;
    if (currentUser.roleType === 'SUPER_ADMIN') return true;
    const catPerms = permissions[category] || [];
    return catPerms.includes(action) || catPerms.includes('manage');
  };

  const isRole = (role: RoleType): boolean => {
    return currentUser?.roleType === role;
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        currentSession,
        isAuthenticated: Boolean(currentUser),
        isLoading,
        role: currentUser?.roleType || null,
        permissions,
        login,
        loginWithGoogle,
        verifyMfa,
        logout,
        refreshUser,
        hasPermission,
        isRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
