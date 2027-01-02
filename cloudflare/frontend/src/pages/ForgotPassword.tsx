import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../services/api';
import { Field, FormError, PublicPage } from '../components/PublicPage';
import { usePageMeta } from '../lib/usePageMeta';

export function ForgotPassword() {
  usePageMeta('Reset your password', 'Get a link to choose a new password.');
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(0);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      await authApi.forgotPassword(email);
      setSent(sent + 1);
    } catch (err: any) {
      setError(err.response?.data?.error || 'That did not go through. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return sent ? (
    <PublicPage title="Check your email" sub={<>If there is an account for <bdi style={{ color: 'var(--bone)' }}>{email}</bdi>, a link to choose a new password is on its way.</>}>
      <p role="status" className="fa-note">{sent > 1 ? 'Sent again.' : 'It can take a few minutes. Please look in the spam folder too.'}</p>
      <FormError>{error}</FormError>
      <button type="button" className="fa-link" disabled={isLoading} onClick={() => void send()}>{isLoading ? 'Sending…' : 'Send it again'}</button>
      <Link className="fa-link" to="/login">Back to sign in</Link>
    </PublicPage>
  ) : (
    <PublicPage title="Reset your password" sub="We will email you a link to choose a new one.">
      <form onSubmit={send} style={{ display: 'grid', gap: 16 }}>
        <Field id="fp-email" label="Email" type="email" required autoComplete="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
        <FormError>{error}</FormError>
        <button type="submit" className="fa-btn" disabled={isLoading}>{isLoading ? 'Sending…' : 'Email me a link'}</button>
      </form>
      <Link className="fa-link" to="/login">Back to sign in</Link>
    </PublicPage>
  );
}
