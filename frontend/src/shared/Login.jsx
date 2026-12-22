import { useEffect, useId, useState } from 'react';
import { AuthAPI } from './auth.js';

function BrandMark() {
  return (
    <div className="brand login__brand" aria-hidden="false">
      <div className="brand__mark" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
      <span>Vocari</span>
    </div>
  );
}

const MODES = {
  login: {
    title: 'Log in',
    lead: 'Welcome back. Open the voice console with your Vocari account.',
    submit: 'Log in',
    submitting: 'Logging in…',
  },
  signup: {
    title: 'Sign up',
    lead: 'Create a Vocari account to talk to AI voice agents in your browser.',
    submit: 'Create account',
    submitting: 'Creating account…',
  },
};

export default function Login({ onSuccess }) {
  const [mode, setMode] = useState('login');
  const emailId = useId();
  const passwordId = useId();
  const confirmId = useId();
  const nameId = useId();
  const rememberId = useId();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const copy = MODES[mode];
  const isSignup = mode === 'signup';

  useEffect(() => {
    document.body.classList.remove('page-scroll');
  }, []);

  const switchMode = (next) => {
    if (next === mode) return;
    setMode(next);
    setFormError('');
    setFieldErrors({});
    setConfirmPassword('');
  };

  const validateFields = () => {
    const next = {};
    const trimmed = email.trim();
    if (!trimmed) next.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Password is required.';
    else if (password.length < 8) next.password = 'Use at least 8 characters.';
    if (isSignup) {
      if (!confirmPassword) next.confirmPassword = 'Confirm your password.';
      else if (confirmPassword !== password) next.confirmPassword = 'Passwords do not match.';
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');
    if (!validateFields()) return;

    setSubmitting(true);
    try {
      const result = isSignup
        ? await AuthAPI.signup(email, password, { displayName, remember })
        : await AuthAPI.login(email, password, { remember });
      if (!result.ok) {
        if (result.error?.toLowerCase().includes('network')) {
          setFormError('We could not reach the server. Try again in a moment.');
        } else {
          setFormError(result.error || (isSignup ? 'Sign up failed. Try again.' : 'Log in failed. Check your details.'));
        }
        return;
      }
      onSuccess?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="sky" aria-hidden="true"></div>
      <div className="page login-page">
        <main className="login-main">
          <article className="login-card login-card--in" aria-labelledby="auth-title">
            <BrandMark />

            <div className="login-tabs" role="tablist" aria-label="Account">
              <button
                type="button"
                role="tab"
                id="auth-tab-login"
                className={'login-tab' + (mode === 'login' ? ' login-tab--active' : '')}
                aria-selected={mode === 'login'}
                aria-controls="auth-panel"
                onClick={() => switchMode('login')}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                id="auth-tab-signup"
                className={'login-tab' + (mode === 'signup' ? ' login-tab--active' : '')}
                aria-selected={mode === 'signup'}
                aria-controls="auth-panel"
                onClick={() => switchMode('signup')}
              >
                Sign up
              </button>
            </div>

            <h1 className="login-title" id="auth-title">
              {copy.title}
            </h1>
            <p className="login-lead">{copy.lead}</p>

            <form
              className="login-form"
              id="auth-panel"
              role="tabpanel"
              aria-labelledby={mode === 'login' ? 'auth-tab-login' : 'auth-tab-signup'}
              onSubmit={handleSubmit}
              noValidate
            >
              {formError ? (
                <div className="login-alert" role="alert">
                  {formError}
                </div>
              ) : null}

              {isSignup ? (
                <div className="login-field">
                  <label className="login-label" htmlFor={nameId}>
                    Name <span className="login-optional">(optional)</span>
                  </label>
                  <input
                    id={nameId}
                    className="login-input"
                    type="text"
                    name="name"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              ) : null}

              <div className="login-field">
                <label className="login-label" htmlFor={emailId}>
                  Email
                </label>
                <input
                  id={emailId}
                  className="login-input"
                  type="email"
                  name="email"
                  autoComplete={isSignup ? 'email' : 'username'}
                  inputMode="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
                  }}
                  aria-invalid={fieldErrors.email ? 'true' : undefined}
                  aria-describedby={fieldErrors.email ? `${emailId}-err` : undefined}
                  disabled={submitting}
                />
                {fieldErrors.email ? (
                  <p className="login-field-error" id={`${emailId}-err`} role="alert">
                    {fieldErrors.email}
                  </p>
                ) : null}
              </div>

              <div className="login-field">
                <label className="login-label" htmlFor={passwordId}>
                  Password
                </label>
                <div className="login-password-wrap">
                  <input
                    id={passwordId}
                    className="login-input login-input--password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
                    }}
                    aria-invalid={fieldErrors.password ? 'true' : undefined}
                    aria-describedby={fieldErrors.password ? `${passwordId}-err` : undefined}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    className="login-toggle-pw"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    disabled={submitting}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                {fieldErrors.password ? (
                  <p className="login-field-error" id={`${passwordId}-err`} role="alert">
                    {fieldErrors.password}
                  </p>
                ) : null}
              </div>

              {isSignup ? (
                <div className="login-field">
                  <label className="login-label" htmlFor={confirmId}>
                    Confirm password
                  </label>
                  <input
                    id={confirmId}
                    className="login-input"
                    type={showPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (fieldErrors.confirmPassword) {
                        setFieldErrors((f) => ({ ...f, confirmPassword: undefined }));
                      }
                    }}
                    aria-invalid={fieldErrors.confirmPassword ? 'true' : undefined}
                    aria-describedby={fieldErrors.confirmPassword ? `${confirmId}-err` : undefined}
                    disabled={submitting}
                  />
                  {fieldErrors.confirmPassword ? (
                    <p className="login-field-error" id={`${confirmId}-err`} role="alert">
                      {fieldErrors.confirmPassword}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <label className="login-remember" htmlFor={rememberId}>
                <input
                  id={rememberId}
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  disabled={submitting}
                />
                <span>Remember me</span>
              </label>

              <button type="submit" className="btn btn--cream login-submit" disabled={submitting}>
                {submitting ? copy.submitting : copy.submit}
              </button>

              <p className="login-switch">
                {isSignup ? (
                  <>Already have an account?{' '}
                    <button type="button" className="login-switch__btn" onClick={() => switchMode('login')}>
                      Log in
                    </button>
                  </>
                ) : (
                  <>New to Vocari?{' '}
                    <button type="button" className="login-switch__btn" onClick={() => switchMode('signup')}>
                      Sign up
                    </button>
                  </>
                )}
              </p>
            </form>
          </article>
        </main>
      </div>
    </>
  );
}
