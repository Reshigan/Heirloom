import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../services/api';
import { Field, FormError, PublicPage } from '../components/PublicPage';
import { usePageMeta } from '../lib/usePageMeta';

export function ResetPassword() {
  usePageMeta('Choose a new password', 'Choose a new password for Heirloom.');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const navigateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (navigateTimer.current) clearTimeout(navigateTimer.current);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsLoading(true);

    try {
      await authApi.resetPassword({ token: token!, password });
      setSuccess(true);
      navigateTimer.current = setTimeout(() => navigate('/login'), 3000);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to reset password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  if (!token) {
    return (
      <PublicPage title="This link does not work" sub="It has expired, or part of it is missing. You can ask for a new one.">
        <Link className="fa-btn" to="/forgot-password">Get a new link</Link>
      </PublicPage>
    );
  }
  if (success) {
    return (
      <PublicPage title="Your password is changed" sub="Taking you to sign in.">
        <p role="status"><Link className="fa-link" to="/login">Sign in now</Link></p>
      </PublicPage>
    );
  }
  return (
    <PublicPage title="Choose a new password">
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
        <Field id="rp-password" label="New password, at least 8 characters" type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Field id="rp-confirm" label="The same password again" type="password" required autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
        <FormError>{error}</FormError>
        <button type="submit" className="fa-btn" disabled={isLoading}>{isLoading ? 'Saving…' : 'Save my new password'}</button>
      </form>
    </PublicPage>
  );
}
