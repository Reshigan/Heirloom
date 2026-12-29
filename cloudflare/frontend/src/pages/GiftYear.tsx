import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { askApi } from '../services/api';
import { signupSource } from '../lib/attribution';

/**
 * GiftYear — /gift/year. A demand test for the gift: a year of questions for
 * one relative and a bound book of their answers.
 *
 * It is not on sale yet, and the page says so the moment someone asks for it.
 * No payment details are taken. What we count: visits, "I want this", emails.
 */

const PRICE = '$79';
const prose: React.CSSProperties = { fontFamily: 'var(--serif)', fontSize: 19, lineHeight: 1.65, color: 'var(--bone-dim)', margin: 0 };
const big: React.CSSProperties = { minHeight: 56, fontSize: 13, width: '100%' };

export function GiftYear() {
  const [step, setStep] = useState<'offer' | 'wanted' | 'done'>('offer');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Every visit, not only the first page of a session (lib/attribution counts that one).
  useEffect(() => {
    const base = import.meta.env.VITE_API_URL || 'https://api.heirloom.blue/api';
    navigator.sendBeacon?.(`${base}/metrics/visit`, new Blob(
      [JSON.stringify({ ref: signupSource() ?? '', path: '/gift/year/view' })], { type: 'application/json' },
    ));
  }, []);

  const want = async () => {
    setStep('wanted');
    try { await askApi.giftInterest({ ref: signupSource() }); } catch { /* the count is ours to lose, not theirs */ }
  };

  const leaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await askApi.giftInterest({ email, ref: signupSource() });
      setStep('done');
    } catch {
      setError('That did not go through. Please check the address and try again.');
    }
  };

  return (
    <ClothShell topbarCenter={<HLogo size={22} />}>
      <Helmet>
        <title>A year of questions for someone you love — Heirloom</title>
        <meta name="description" content="Every week you ask them one question. They answer out loud, in their own voice. At the end of the year the answers become a bound book." />
      </Helmet>
      <div style={{
        position: 'absolute', top: 'calc(56px + env(safe-area-inset-top, 0px))', bottom: 0, left: 0, right: 0,
        overflowY: 'auto', padding: 'var(--page-pad-top) var(--page-pad-x) var(--page-clear)', maxWidth: '40rem', margin: '0 auto',
      }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, fontSize: 'clamp(2rem, 7vw, 2.8rem)', lineHeight: 1.1, color: 'var(--bone)', margin: '0 0 24px' }}>
          A year of questions for your mother. Her answers, in her voice, in a book.
        </h1>
        <p style={prose}>
          Once a week you send her one question on WhatsApp. She taps it and talks. No app, no account, nothing to learn.
        </p>
        <p style={{ ...prose, color: 'var(--bone)', marginTop: 20 }}>{PRICE}, once. Not a subscription. For your mother, father, a grandparent, or anyone whose stories you want to keep.</p>

        <div style={{ marginTop: 28 }}>
          {step === 'offer' && (
            <button type="button" className="hl-btn" style={big} onClick={want}>I want this for someone</button>
          )}
          {step === 'wanted' && (
            <form onSubmit={leaveEmail}>
              <p role="status" style={{ ...prose, color: 'var(--warm)', marginBottom: 20 }}>
                Thank you. The gift is not on sale yet, and nothing has been charged. Leave your email and we will write to you once, on the day it is ready.
              </p>
              <label htmlFor="gift-email" style={{ ...prose, fontSize: 16, display: 'block', marginBottom: 8 }}>Your email</label>
              <input id="gift-email" type="email" required autoComplete="email" className="hl-input" value={email}
                onChange={(e) => setEmail(e.target.value)} style={{ fontSize: 18, minHeight: 48, width: '100%' }} />
              {error && <p role="alert" style={{ ...prose, color: 'var(--warm)', marginTop: 12 }}>{error}</p>}
              <button type="submit" className="hl-btn" style={{ ...big, marginTop: 20 }}>Tell me when it is ready</button>
            </form>
          )}
          {step === 'done' && (
            <p role="status" style={{ ...prose, color: 'var(--warm)' }}>We have your address and will write once, when the gift is ready.</p>
          )}
        </div>

        <ol style={{ ...prose, paddingLeft: 24, margin: '40px 0 0', display: 'grid', gap: 12 }}>
          <li>A question for every week of the year, chosen by you or suggested by us.</li>
          <li>Every answer kept in her own voice, for the whole family to hear.</li>
          <li>At the end, a bound hardcover book of her words, posted to you. A code beside each answer plays the recording.</li>
        </ol>
        <p style={{ ...prose, marginTop: 40 }}>
          You do not have to wait. Asking is free today:{' '}
          <Link to="/signup?redirect=%2Fask&ref=gift" style={{ color: 'var(--warm)' }}>ask someone one question now</Link>.
        </p>
      </div>
    </ClothShell>
  );
}
