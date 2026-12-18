import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../state/store';
import { AlertTriangleIcon, AlertCircleIcon, MailIcon, ArrowRightIcon } from '../../components/icons';
import { triggerGoogleLogin } from '../../services/auth/googleAuth';
import { clearStudioSession, getPostAuthRedirect } from '../../utils/authRedirect';

const GoogleIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" className="auth-social-icon">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.36 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.17 0 10.03 0 12s.45 3.83 1.25 5.42l4.03-3.15z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.36 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
    />
  </svg>
);

export const LoginPage: React.FC = () => {
  const { login, loginWithGoogle, isLoading } = useAuth();
  const { showToast } = useStore();
  const navigate = useNavigate();
  const location = useLocation();

  // Coming from the sign-up page: the email is filled in; the password is typed.
  const signedUp = location.state as { email?: string; created?: boolean } | null;
  const [email, setEmail] = useState(signedUp?.email || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // The address that has no account yet, so the message can offer to create it.
  const [noAccountFor, setNoAccountFor] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState(Boolean(signedUp?.created));
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const queryParams = new URLSearchParams(location.search);
  const returnUrl = queryParams.get('returnUrl');
  const [expiredClosed, setExpiredClosed] = useState(false);
  const sessionExpired = queryParams.get('expired') === 'true' && !expiredClosed;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setNoAccountFor(null);
    setCreatedNotice(false);

    if (!email.trim()) {
      setErrorMessage('Please enter your email address.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    const res = await login(email.trim().toLowerCase(), password, rememberMe);
    if (res.success) {
      showToast('Welcome back to Super Major');
      clearStudioSession();
      navigate(getPostAuthRedirect(res.user?.roleType, returnUrl), { replace: true });
    } else if (res.requiresMfa && res.mfaUserId) {
      navigate(`/mfa-verify?userId=${res.mfaUserId}`);
    } else {
      setErrorMessage(res.error || 'Authentication failed. Please try again.');
      if (res.errorCode === 'NO_ACCOUNT') setNoAccountFor(email.trim().toLowerCase());
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMessage(null);
    setNoAccountFor(null);
    setCreatedNotice(false);
    setIsGoogleLoading(true);
    try {
      showToast('Connecting with Google…');
      const profile = await triggerGoogleLogin();
      const res = await loginWithGoogle(profile);
      if (res.success && res.user) {
        showToast(`Welcome, ${res.user.firstName || 'Creator'}!`);
        clearStudioSession();
        navigate(getPostAuthRedirect(res.user.roleType, returnUrl), { replace: true });
      } else {
        setErrorMessage(res.error || 'Google authentication failed.');
        if (res.errorCode === 'NO_ACCOUNT') setNoAccountFor(profile.email.toLowerCase());
      }
    } catch (err: any) {
      const msg = err?.message || 'Google sign-in was cancelled or failed.';
      console.warn('[GoogleAuth] error:', err);
      if (msg.includes('popup_closed') || msg.includes('cancel') || msg.includes('closed')) {
        showToast('Google sign-in was cancelled.');
      } else {
        setErrorMessage(msg);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to access your 3D studio workspace and continue creating amazing experiences."
    >
      {sessionExpired && (
        <div className="auth-alert warning">
          <AlertTriangleIcon size={16} />
          <span>Your session has expired. Please sign in again to continue.</span>
          <button type="button" className="auth-alert__close" aria-label="Close message" title="Close" onClick={() => setExpiredClosed(true)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {createdNotice && (
        <div className="auth-alert success" role="status">
          <span>Account created. Enter your password to sign in.</span>
          <button type="button" className="auth-alert__close" aria-label="Close message" title="Close" onClick={() => setCreatedNotice(false)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="auth-alert error" role="alert">
          <AlertCircleIcon size={16} />
          <span>
            {errorMessage}
            {noAccountFor && (
              <>
                {' '}
                <Link to="/create-account" state={{ email: noAccountFor }} className="auth-forgot-link">
                  Create account
                </Link>
              </>
            )}
          </span>
          <button type="button" className="auth-alert__close" aria-label="Close message" title="Close" onClick={() => setErrorMessage(null)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        {/* Email Address with Left Icon */}
        <div className="auth-form-group">
          <div className="auth-input-wrapper">
            <span className="auth-input-left-icon">
              <MailIcon size={16} />
            </span>
            <input
              id="email"
              type="email"
              className="has-left-icon"
              placeholder="Email address"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
        </div>

        {/* Password with Lock Icon and Eye Toggle */}
        <PasswordInput
          id="password"
          placeholder="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          showLockIcon={true}
        />

        {/* Remember me & Forgot password */}
        <div className="auth-row-actions">
          <label className="auth-checkbox">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>Remember me</span>
          </label>

          <Link to="/forgot-password" className="auth-forgot-link">
            Forgot password?
          </Link>
        </div>

        {/* Vibrant Gradient Sign In Button */}
        <button
          type="submit"
          className="auth-btn-primary"
          disabled={isLoading}
        >
          <span>{isLoading ? 'Signing in…' : 'Sign in'}</span>
          <ArrowRightIcon size={16} />
        </button>
      </form>

      {/* Hairline Divider */}
      <div className="auth-divider">
        <span>OR CONTINUE WITH</span>
      </div>

      {/* Social SSO Stack */}
      <div className="auth-social-stack">
        <button
          type="button"
          className="btn-social-auth"
          onClick={handleGoogleLogin}
          disabled={isGoogleLoading || isLoading}
          style={{ opacity: isGoogleLoading ? 0.7 : 1, cursor: isGoogleLoading ? 'wait' : 'pointer' }}
        >
          <GoogleIcon />
          <span>{isGoogleLoading ? 'Signing in with Google…' : 'Continue with Google'}</span>
        </button>
      </div>

      <div className="auth-card-footer">
        <span>
          Need an account?{' '}
          <Link to="/create-account" state={{ email: email.trim() }} className="auth-forgot-link">
            Create one
          </Link>
        </span>
      </div>
    </AuthLayout>
  );
};
