import React, { useState } from 'react';
import { EyeIcon, EyeOffIcon, LockIcon } from '../icons';

interface PasswordInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  showLockIcon?: boolean;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  label,
  error,
  showLockIcon = true,
  ...props
}) => {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="auth-form-group">
      {label && <label>{label}</label>}
      <div className="auth-input-wrapper">
        {showLockIcon && (
          <span className="auth-input-left-icon">
            <LockIcon size={16} />
          </span>
        )}
        <input
          {...props}
          type={showPassword ? 'text' : 'password'}
          style={{
            paddingLeft: showLockIcon ? '38px' : undefined,
            paddingRight: '38px',
            borderColor: error ? 'var(--red)' : undefined,
            ...props.style,
          }}
        />
        <button
          type="button"
          className="toggle-pw"
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          aria-pressed={showPassword}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShowPassword((prev) => !prev)}
          tabIndex={-1}
        >
          {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
        </button>
      </div>
      {error && <span style={{ color: 'var(--red)', fontSize: '11px', marginTop: '4px', display: 'block' }}>{error}</span>}
    </div>
  );
};

