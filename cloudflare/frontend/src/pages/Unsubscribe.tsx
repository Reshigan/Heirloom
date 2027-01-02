import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Field, FormError, PublicPage } from '../components/PublicPage';
import { usePageMeta } from '../lib/usePageMeta';

const API_BASE = import.meta.env.VITE_API_URL || 'https://api.heirloom.blue/api';

type Status = 'idle' | 'working' | 'done' | 'error';

/**
 * Public opt-out page. Email footers link here (`/unsubscribe`); marketing
 * campaigns add `?email=&tracking=`. When a recipient is identifiable from the
 * query we suppress immediately; otherwise we fall back to an email-entry form
 * so the link is never a dead end. Calls GET /api/marketing/unsubscribe, which
 * writes marketing_suppression + clears users.marketing_consent + email_preferences.
 */
export function Unsubscribe() {
  usePageMeta('Unsubscribe', 'Stop receiving emails from Heirloom.');
  const [params] = useSearchParams();
  const tracking = params.get('tracking') || '';
  const token = params.get('token') || '';
  const emailParam = params.get('email') || '';

  const [email, setEmail] = useState(emailParam);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const submit = async (addr: string, tok?: string) => {
    if (inFlight.current) return;
    setError('');
    if (!tok && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) {
      setError('Please check the email address.');
      return;
    }
    inFlight.current = true;
    setStatus('working');
    try {
      const qs = new URLSearchParams();
      if (tok) qs.set('token', tok);
      else qs.set('email', addr);
      if (tracking) qs.set('tracking', tracking);
      const res = await fetch(`${API_BASE}/marketing/unsubscribe?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        setStatus('done');
      } else {
        setStatus('error');
        setError('That did not go through. Please try again.');
      }
    } catch {
      setStatus('error');
      setError('That did not go through. Please try again.');
    } finally {
      inFlight.current = false;
    }
  };

  // One-click path: a recipient identifiable from the link is suppressed on load.
  useEffect(() => {
    if (emailParam || token) void submit(emailParam, token || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (status === 'done') {
    return (
      <PublicPage title="You are off the list" sub="We will send you no more marketing email. Your account, and everything in it, stays as it is.">
        <p role="status"><Link className="fa-link" to="/">Back to the start</Link></p>
      </PublicPage>
    );
  }
  return (
    <PublicPage title="Stop our marketing email" sub="Your account, and everything in it, stays as it is.">
      <form onSubmit={(e) => { e.preventDefault(); void submit(email); }} aria-label="Unsubscribe form" noValidate style={{ display: 'grid', gap: 16 }}>
        <Field id="u-email" label="The address we write to" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
        <FormError>{error}</FormError>
        <button type="submit" className="fa-btn" disabled={status === 'working'}>{status === 'working' ? 'One moment…' : 'Unsubscribe'}</button>
      </form>
    </PublicPage>
  );
}

export default Unsubscribe;
