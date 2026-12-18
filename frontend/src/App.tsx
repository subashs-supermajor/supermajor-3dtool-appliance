import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { isChunkLoadError, reloadForNewVersion } from './utils/chunkReload';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';

// Helper for lazy loading named exports
const lazyNamed = <T extends Record<string, any>, K extends keyof T>(
  loader: () => Promise<T>,
  name: K
) =>
  lazy(() =>
    loader()
      // No module = the load failed and main.tsx's vite:preloadError handler is reloading the page.
      .then((m) => (m ? { default: m[name] } : new Promise<never>(() => {})))
      .catch((err) => {
        // Old build still open after a redeploy: its page files are gone. Reload to the new version.
        if (isChunkLoadError(err) && reloadForNewVersion()) return new Promise<never>(() => {});
        throw err;
      })
  );

// Auth Pages
const LoginPage = lazyNamed(() => import('./pages/auth/LoginPage'), 'LoginPage');
const CreateAccountPage = lazyNamed(() => import('./pages/auth/CreateAccountPage'), 'CreateAccountPage');
const ForgotPasswordPage = lazyNamed(() => import('./pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage');
const MfaVerifyPage = lazyNamed(() => import('./pages/auth/MfaVerifyPage'), 'MfaVerifyPage');

// Super Admin Pages
const SuperAdminDashboard = lazyNamed(() => import('./pages/superAdmin/SuperAdminDashboard'), 'SuperAdminDashboard');
const SuperAdminUsersPage = lazyNamed(() => import('./pages/superAdmin/SuperAdminUsersPage'), 'SuperAdminUsersPage');
const SuperAdminAdminsPage = lazyNamed(() => import('./pages/superAdmin/SuperAdminAdminsPage'), 'SuperAdminAdminsPage');
const SuperAdminRolesPage = lazyNamed(() => import('./pages/superAdmin/SuperAdminRolesPage'), 'SuperAdminRolesPage');
const SuperAdminSettingsPage = lazyNamed(() => import('./pages/superAdmin/SuperAdminSettingsPage'), 'SuperAdminSettingsPage');
const SuperAdminAuditLogsPage = lazyNamed(() => import('./pages/superAdmin/SuperAdminAuditLogsPage'), 'SuperAdminAuditLogsPage');

// Admin Pages
const AdminDashboard = lazyNamed(() => import('./pages/admin/AdminDashboard'), 'AdminDashboard');
const AdminUsersPage = lazyNamed(() => import('./pages/admin/AdminUsersPage'), 'AdminUsersPage');
const AdminProjectsPage = lazyNamed(() => import('./pages/admin/AdminProjectsPage'), 'AdminProjectsPage');

// User Pages
const UserDashboard = lazyNamed(() => import('./pages/user/UserDashboard'), 'UserDashboard');
const ProfilePage = lazyNamed(() => import('./pages/common/ProfilePage'), 'ProfilePage');
const SettingsPage = lazyNamed(() => import('./pages/common/SettingsPage'), 'SettingsPage');
const ForbiddenPage = lazyNamed(() => import('./pages/common/ForbiddenPage'), 'ForbiddenPage');
const NotFoundPage = lazyNamed(() => import('./pages/common/NotFoundPage'), 'NotFoundPage');

// Studio 3D Workspace
const StudioWorkspacePage = lazyNamed(() => import('./pages/studio/StudioWorkspacePage'), 'StudioWorkspacePage');
const PublishedModelPage = lazyNamed(() => import('./pages/common/PublishedModelPage'), 'PublishedModelPage');


// Layout & Route Guards
import { AdminLayout } from './components/layout/AdminLayout';
import { PublicRoute, ProtectedRoute, RoleRoute, PermissionRoute } from './components/auth/ProtectedRoute';
import { getRoleHome } from './utils/authRedirect';

export const App: React.FC = () => {
  const { role, isAuthenticated } = useAuth();
  const getDefaultRedirect = () => {
    if (!isAuthenticated) return '/login';
    return getRoleHome(role);
  };

  return (
    <AppErrorBoundary>
    <Suspense fallback={null}>
      <Routes>
      {/* ── PUBLIC AUTHENTICATION ROUTES ── */}
      <Route
        path="/login"
        element={
          <PublicRoute>
            <LoginPage />
          </PublicRoute>
        }
      />
      <Route path="/create-account" element={<CreateAccountPage />} />
      {/* Old sign-up links. */}
      {['/create-account/:step', '/signup', '/signup/:step', '/onboarding', '/verify-email'].map((path) => (
        <Route key={path} path={path} element={<Navigate to="/create-account" replace />} />
      ))}
      <Route path="/reset-password" element={<Navigate to="/forgot-password" replace />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/mfa-verify" element={<MfaVerifyPage />} />

      {/* ── PUBLIC 3D PUBLISHED VIEWER ROUTES (NO AUTH REQUIRED) ── */}
      <Route path="/v/:modelId" element={<PublishedModelPage />} />
      <Route path="/published/:modelId" element={<PublishedModelPage />} />
      <Route path="/e/:modelId" element={<PublishedModelPage />} />
      <Route path="/experience/:modelId" element={<PublishedModelPage />} />
      <Route path="/:username/:projectSlug" element={<PublishedModelPage />} />
      <Route path="/:username/:projectSlug/:modelSlug" element={<PublishedModelPage />} />

      {/* ── ERROR & ACCESS RESTRICTION ROUTES ── */}
      <Route path="/403" element={<ForbiddenPage />} />

      {/* ── 3D STUDIO FULLSCREEN WORKSPACE ── */}
      <Route
        path="/projects/*"
        element={
          <ProtectedRoute>
            <StudioWorkspacePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/studio"
        element={
          <ProtectedRoute>
            <StudioWorkspacePage />
          </ProtectedRoute>
        }
      />

      {/* ── PROTECTED APPLICATION SHELL ROUTES ── */}
      <Route
        element={
          <ProtectedRoute>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        {/* SUPER ADMIN SPECIFIC ROUTES */}
        <Route
          path="/super-admin/dashboard"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SuperAdminDashboard />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin/users"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SuperAdminUsersPage />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin/admins"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SuperAdminAdminsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin/roles"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SuperAdminRolesPage />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin/settings"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SuperAdminSettingsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin/workspace-settings"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SettingsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin/audit-logs"
          element={
            <RoleRoute allowedRoles={['SUPER_ADMIN']}>
              <SuperAdminAuditLogsPage />
            </RoleRoute>
          }
        />

        {/* WORKSPACE ADMIN ROUTES */}
        <Route
          path="/admin/dashboard"
          element={
            <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
              <AdminDashboard />
            </RoleRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
              <PermissionRoute category="users" action="view">
                <AdminUsersPage />
              </PermissionRoute>
            </RoleRoute>
          }
        />
        <Route
          path="/admin/projects"
          element={
            <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
              <PermissionRoute category="projects" action="view">
                <AdminProjectsPage />
              </PermissionRoute>
            </RoleRoute>
          }
        />
        <Route
          path="/admin/audit-logs"
          element={
            <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN']}>
              <PermissionRoute category="reports" action="view">
                <SuperAdminAuditLogsPage />
              </PermissionRoute>
            </RoleRoute>
          }
        />

        {/* USER / CLIENT ROUTES */}
        <Route
          path="/dashboard"
          element={<Navigate to="/projects" replace />}
        />

        {/* COMMON PROFILE & SECURITY */}
        <Route
          path="/profile"
          element={
            <RoleRoute allowedRoles={['USER', 'ADMIN', 'SUPER_ADMIN']}>
              <ProfilePage />
            </RoleRoute>
          }
        />

        {/* WORKSPACE SETTINGS */}
        <Route
          path="/settings"
          element={
            <RoleRoute allowedRoles={['USER', 'ADMIN', 'SUPER_ADMIN']}>
              <PermissionRoute category="settings" action="view">
                <SettingsPage />
              </PermissionRoute>
            </RoleRoute>
          }
        />
      </Route>

      {/* ROOT REDIRECT */}
      <Route path="/" element={<Navigate to={getDefaultRedirect()} replace />} />

      {/* 404 CATCH-ALL */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  </Suspense>
    </AppErrorBoundary>
  );
};
