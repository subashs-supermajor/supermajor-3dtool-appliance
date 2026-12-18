import React from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from '../../components/auth/AuthLayout';

export const ForgotPasswordPage: React.FC = () => (
  <AuthLayout title="Forgot your password?" subtitle="Your administrator can set a new one for you">
    <p style={{ fontSize: '13px', color: 'var(--ink-2)', lineHeight: 1.6, margin: '0 0 20px' }}>
      Ask your Super Major administrator to reset your password. Once you are signed in, you can change it under
      Profile. If your account uses a Google address, you can also sign in with Google and need no password.
    </p>
    <Link to="/login" className="btn btn-pri" style={{ width: '100%', height: '38px', fontSize: '13px' }}>
      Back to sign in
    </Link>
  </AuthLayout>
);
