import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { HLogo } from '../loom/components/HLogo';
import { askApi } from '../services/api';
import { countVisit, signupSource } from '../lib/attribution';
import { useAuthStore } from '../stores/authStore';
import { BOOK_PRICES, FREE_FOR_EVER, IF_WE_CLOSE, MONEY_RULES, PRICES_PUBLISHED } from '../lib/bookOffer';

/**
 * BookOffer — /book-of-answers. The one thing Heirloom sells: a printed book of
 * a relative's answers. /pricing and every old plan and gift address land here.
 *
 * Nothing is charged on this page and there is no checkout: the first books are
 * sold by hand. Until the printer's costs are real it shows no number
 * (lib/bookOffer.ts) and takes an email address instead.
 *
 * Words this page never uses near a price: year, plan, membership, unlock,
 * upgrade. It names no rival, and it never calls the printed book private: the
 * play codes carry the key.
 */
export function BookOffer() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  // Every visit, not only the first page of a session (lib/attribution counts that one).
  useEffect(() => { countVisit('/book-of-answers/view'); }, []);

  const leaveEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setState('error'); document.getElementById('book-email')?.focus(); return; }
    setState('sending');
    try {
      await askApi.giftInterest({ email: email.trim(), ref: signupSource() });
      setState('done');
    } catch {
      setState('error');
    }
  };

  return (
    <main className="fa-page qa">
      <Helmet>
        <title>A book of your mother’s answers, in her own voice — Heirloom</title>
        <meta name="description" content="You ask on WhatsApp. She taps a link and talks. Asking is free. You pay once, only for the book." />
      </Helmet>
      <div className="fa-veil">
        <nav className="fa-wrap fa-nav" aria-label="Site">
          <HLogo size="md" wordmark href="/" />
          <Link className="fa-link" to={isAuthenticated ? '/ask' : '/login'}>{isAuthenticated ? 'Your people' : 'Sign in'}</Link>
        </nav>

        <section className="fa-wrap" style={{ display: 'grid', gap: 18, paddingTop: 6, paddingBottom: 'clamp(32px, 6vh, 64px)' }}>
          <h1 className="fa-h1" style={{ maxWidth: '18ch' }}>A book of your mother’s answers, in her own voice.</h1>
          <p className="fa-lede" style={{ color: 'var(--bone)' }}>
            You ask on WhatsApp. She taps a link and talks. Asking is free. You pay once, only for the book.
          </p>
          <p className="fa-note" style={{ maxWidth: '44ch' }}>For your mother, your father, a grandparent, or anyone whose stories you want to keep.</p>
          <div style={{ maxWidth: 460 }}>
            <Link className="qa-btn primary" to={isAuthenticated ? '/ask/new' : '/signup?redirect=%2Fask%2Fnew'}>
              Ask the first question
            </Link>
            <p className="fa-note" style={{ marginTop: 10 }}>It costs nothing to ask, and nothing for her to answer.</p>
          </div>
        </section>
      </div>

      <div className="fa-below">
        <div className="fa-wrap fa-sections">
          <section>
            <h2>Send one question.</h2>
            <p>Choose a question, or write your own, and send it as a link on WhatsApp. She needs no app and no account.</p>
          </section>
          <section>
            <h2>Hear their voice.</h2>
            <p>She taps the link and talks. You hear the answer as she said it, and you can answer back.</p>
          </section>
          <section>
            <h2>Keep it in a book.</h2>
            <p>When there are ten answers, they can be printed and bound, and posted to you.</p>
          </section>
        </div>

        <div className="fa-wrap" style={{ display: 'grid', gap: 'clamp(36px, 6vw, 64px)', paddingBottom: 'clamp(40px, 8vh, 88px)' }}>
          <Part title="What is free, for ever">
            <p>{FREE_FOR_EVER}</p>
          </Part>

          <Part title="The book">
            <p>
              A black-and-white hardcover, 156 × 234 mm. Each question has the left page to itself. On the right are her words,
              and a code. Point a phone camera at the code and it plays her answering.
            </p>
            <p>
              Anyone holding the book can play the recordings, so it is a book to keep in the family.
              The printer can play them too while the book is being made.
            </p>
          </Part>

          <Part title="The price">
            <p style={{ color: 'var(--bone)' }}>One payment, postage included. Nothing here renews.</p>
            {PRICES_PUBLISHED ? (
              <ul style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 6, listStyle: 'disc' }}>
                {BOOK_PRICES.map((p) => (
                  <li key={p.country}>Posted in {p.country}: {p.book}. A second copy of the same book: {p.copy}.</li>
                ))}
              </ul>
            ) : (
              <p>
                The price is being confirmed with the printer, and we will not name one until it is certain.
                Leave your email and we will write to you once, when the book can be ordered.
              </p>
            )}
            {state === 'done' ? (
              <p role="status" style={{ color: 'var(--bone)', fontWeight: 600 }}>We have your address. We will write once, when the book can be ordered.</p>
            ) : (
              <form onSubmit={leaveEmail} noValidate style={{ display: 'grid', gap: 12, maxWidth: 460 }}>
                <div>
                  <label className="fa-label" htmlFor="book-email">Your email</label>
                  <input
                    id="book-email" className="fa-input" type="email" required autoComplete="email" inputMode="email" autoCapitalize="none"
                    value={email} onChange={(e) => { setEmail(e.target.value); if (state === 'error') setState('idle'); }}
                    aria-invalid={state === 'error' ? 'true' : undefined} aria-describedby={state === 'error' ? 'book-email-err' : undefined}
                  />
                  {state === 'error' && (
                    <p id="book-email-err" role="alert" className="fa-error">That did not go through. Please check the address and try again.</p>
                  )}
                </div>
                <button type="submit" className="qa-btn" disabled={state === 'sending'}>
                  {state === 'sending' ? 'Sending…' : 'Tell me when it can be ordered'}
                </button>
                <p className="fa-note">Nothing is charged, and no card is asked for.</p>
              </form>
            )}
          </Part>

          <Part title="Your money">
            <ul style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 10, listStyle: 'disc' }}>
              {MONEY_RULES.map((r) => <li key={r}>{r}</li>)}
              <li>{IF_WE_CLOSE}</li>
            </ul>
            <p>These promises are also in our <Link className="fa-link" style={{ minHeight: 0, display: 'inline' }} to="/terms">terms</Link>.</p>
          </Part>
        </div>

        <footer className="fa-wrap" style={{
          borderTop: '1px solid var(--rule)', paddingBlock: 20,
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 24px',
        }}>
          <HLogo size="sm" wordmark />
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0 24px' }}>
            {[['Privacy', '/privacy'], ['Terms', '/terms'], ['Contact', '/contact']].map(([l, to]) => (
              <Link key={l} className="fa-link" style={{ fontSize: 16 }} to={to}>{l}</Link>
            ))}
          </span>
        </footer>
      </div>
    </main>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'grid', gap: 14, color: 'var(--bone-dim)', maxWidth: '60ch' }}>
      <h2 style={{ fontFamily: 'var(--serif-display)', fontWeight: 400, fontSize: 'clamp(25px, 3vw, 34px)', lineHeight: 1.15, color: 'var(--bone)', margin: 0 }}>{title}</h2>
      {children}
    </section>
  );
}
