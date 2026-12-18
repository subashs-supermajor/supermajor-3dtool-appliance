import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { AuthLayout } from '../../components/auth/AuthLayout';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { AlertCircleIcon, MailIcon, ArrowRightIcon } from '../../components/icons';
import { serverAccounts } from '../../services/api/serverAccounts';

export const CreateAccountPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email || '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const address = email.trim().toLowerCase();
    const problem = !address
      ? 'Please enter your email address.'
      : password.length < 8
        ? 'The password needs at least 8 characters.'
        : password !== confirm
          ? 'The two passwords are not the same.'
          : null;
    setErrorMessage(problem);
    if (problem) return;

    setSaving(true);
    try {
      await serverAccounts.signUp(address, password);
      navigate('/login', { replace: true, state: { email: address, created: true } });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'The account was not created.');
      setSaving(false);
    }
  };

  return (
    <AuthLayout title="Create account" subtitle="Create your account, then sign in to open the 3D studio.">
      {errorMessage && (
        <div className="auth-alert error" role="alert">
          <AlertCircleIcon size={16} />
          <span>{errorMessage}</span>
          <button type="button" className="auth-alert__close" aria-label="Close message" title="Close" onClick={() => setErrorMessage(null)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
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

        <PasswordInput
          id="new-password"
          placeholder="Password (at least 8 characters)"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <PasswordInput
          id="confirm-password"
          placeholder="Type the password again"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />

        <button type="submit" className="auth-btn-primary" disabled={saving}>
          <span>{saving ? 'Creating…' : 'Create account'}</span>
          <ArrowRightIcon size={16} />
        </button>
      </form>

      <div className="auth-card-footer">
        <span>
          Already have an account?{' '}
          <Link to="/login" state={{ email: email.trim() }} className="auth-forgot-link">
            Sign in
          </Link>
        </span>
      </div>
    </AuthLayout>
  );
};
