/**
 * Where to send someone right after they sign in or verify MFA.
 *
 *  - Super admins and admins land on their dashboard.
 *  - Everyone else enters the 3D tool on a fresh project (new project id +
 *    model id), even if a stale editor URL was captured as `returnUrl` (e.g. an
 *    expired session inside an old project).
 *
 * A non-editor `returnUrl` (settings, an admin screen) is still honoured for
 * every role.
 */
import type { RoleType } from '../types/auth';

export const NEW_PROJECT_EDITOR_URL = '/projects?mode=editor&new=true';

const STUDIO_PATH = /^\/(projects|studio)(\/|\?|#|$)/;

/** Landing page for a role when there's no usable returnUrl. */
export const getRoleHome = (role?: RoleType | null): string => {
  if (role === 'SUPER_ADMIN') return '/super-admin/dashboard';
  if (role === 'ADMIN') return '/admin/dashboard';
  return NEW_PROJECT_EDITOR_URL;
};

export const getPostAuthRedirect = (role?: RoleType | null, returnUrl?: string | null): string => {
  // Same-origin relative paths only — never bounce to another site.
  const safe = returnUrl && /^\/(?![/\\])/.test(returnUrl) && !/[\t\r\n]/.test(returnUrl) ? returnUrl : null;
  if (safe && !STUDIO_PATH.test(safe)) return safe;
  return getRoleHome(role);
};

/** Forget the previously open project so nothing restores it on the way in. */
export const clearStudioSession = () => {
  try {
    sessionStorage.removeItem('sm_selected_project_id');
    sessionStorage.removeItem('sm_active_model_id');
    sessionStorage.setItem('sm_app_mode', 'editor');
  } catch {
    /* storage unavailable */
  }
};
