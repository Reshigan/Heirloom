import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { HLogo } from '../loom/components/HLogo';
import { askApi } from '../services/api';
import { countVisit, signupSource } from '../lib/attribution';
import { useAuthStore } from '../stores/authStore';
import { askKeyFor, openText } from '../lib/askCrypto';
import { ANSWERS_FOR_A_BOOK, BOOK_PRICES, FREE_FOR_EVER, IF_WE_CLOSE, MONEY_RULES, PRICES_PUBLISHED } from '../lib/bookOffer';

/**
 * BookOffer — /book-of-answers. The one thing Heirloom sells: a printed book of
 * a relative's answers. /pricing and every old plan and gift address land here.
 *
 * Nothing is charged on this page and there is no checkout: the first books are
 * sold by hand. Until the printer's costs are real it shows no number
 * (lib/bookOffer.ts) and takes an email address instead. A signed-in member
 * with ten answers can ask for the book here: whose it is, how many copies and
 * which country. That is a note to a person, who writes back by email about the
 * price, the address and payment. No address and no card is taken on this page.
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

  // Asking for the book: open to a member with ten answers. The name is the person most of them came from.
  const myEmail = useAuthStore((s) => s.user?.email);
  const [answers, setAnswers] = useState(0);
  const [want, setWant] = useState({ relative: '', copies: '1', country: '' });
  const [asked, setAsked] = useState<'idle' | 'sending' | 'done'>('idle');
  const [problem, setProblem] = useState<{ field?: 'relative' | 'copies' | 'country'; text: string } | null>(null);
  useEffect(() => {
    if (!isAuthenticated) return;
    let live = true;
    void askApi.list().then(async ({ data }) => {
      const answered = data.asks.filter((a) => a.answeredAt);
      const tally = new Map<string, number>();
      for (const a of answered) {
        const key = askKeyFor(a.id);
        const name = key && await openText(key, a.toName).catch(() => null);
        if (name) tally.set(name, (tally.get(name) ?? 0) + 1);
      }
      if (!live) return;
      setAnswers(answered.length);
      const most = [...tally].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (most) setWant((w) => (w.relative ? w : { ...w, relative: most }));
    }).catch(() => {});
    return () => { live = false; };
  }, [isAuthenticated]);
  const canAsk = isAuthenticated && answers >= ANSWERS_FOR_A_BOOK;

  const askForBook = async (e: React.FormEvent) => {
    e.preventDefault();
    const copies = Number(want.copies);
    const bad = !want.relative.trim() ? { field: 'relative' as const, text: 'Please say whose book it is.' }
      : !Number.isInteger(copies) || copies < 1 || copies > 20 ? { field: 'copies' as const, text: 'Please choose between 1 and 20 copies.' }
      : !want.country.trim() ? { field: 'country' as const, text: 'Please say which country the book would be posted to.' }
      : null;
    if (bad) { setProblem(bad); document.getElementById(`book-${bad.field}`)?.focus(); return; }
    setProblem(null);
    setAsked('sending');
    try {
      await askApi.bookRequest({ relative: want.relative.trim(), copies, country: want.country.trim() });
      setAsked('done');
    } catch (err) {
      const said = (err as { response?: { data?: { error?: unknown } } }).response?.data?.error;
      setProblem({ text: typeof said === 'string' ? said : 'That did not go through. Nothing was sent. Please check your connection and try again.' });
      setAsked('idle');
    }
  };
  const field = (name: 'relative' | 'copies' | 'country', label: string, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label className="fa-label" htmlFor={`book-${name}`}>{label}</label>
      <input
        id={`book-${name}`} className="fa-input" required value={want[name]} {...extra}
        onChange={(e) => { setWant({ ...want, [name]: e.target.value }); if (problem) setProblem(null); }}
        aria-invalid={problem?.field === name ? 'true' : undefined} aria-describedby={problem?.field === name ? 'book-ask-err' : undefined}
      />
    </div>
  );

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
          {!canAsk ? (
            <div style={{ maxWidth: 460 }}>
              <Link className="qa-btn primary" to={isAuthenticated ? '/ask/new' : '/signup?redirect=%2Fask%2Fnew'}>
                Ask the first question
              </Link>
              <p className="fa-note" style={{ marginTop: 10 }}>It costs nothing to ask, and nothing for her to answer.</p>
            </div>
          ) : asked === 'done' ? (
            <div role="status" style={{ display: 'grid', gap: 10, maxWidth: 460 }}>
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.45, fontWeight: 600, color: 'var(--bone)' }}>
                We have your request for <bdi>{want.relative.trim()}</bdi>’s book.
              </p>
              <p className="fa-note" style={{ color: 'var(--bone)' }}>
                A person will write to you{myEmail ? <> at <bdi>{myEmail}</bdi></> : ' by email'} about the price, the address and payment.
                Nothing is charged now.
              </p>
              <Link className="fa-link" to="/ask/book">See the pages of the book</Link>
            </div>
          ) : (
            <form onSubmit={askForBook} noValidate className="fa-form">
              <p className="fa-note" style={{ color: 'var(--bone)' }}>You have {answers} answers. That is enough for a bound book.</p>
              {field('relative', 'Whose book is it?', { type: 'text', maxLength: 60, autoComplete: 'off' })}
              {field('copies', 'How many copies?', { type: 'number', min: 1, max: 20, inputMode: 'numeric' })}
              {field('country', 'Which country would it be posted to?', { type: 'text', maxLength: 60, autoComplete: 'country-name' })}
              {problem && <p id="book-ask-err" role="alert" className="fa-error" style={{ margin: 0 }}>{problem.text}</p>}
              <button type="submit" className={`qa-btn primary${asked === 'sending' ? ' busy' : ''}`} disabled={asked === 'sending'}>
                {asked === 'sending' ? 'Sending…' : 'Ask for this book'}
              </button>
              <p className="fa-note">
                Nothing is charged now, and no card or address is asked for. A person will write to
                you{myEmail ? <> at <bdi>{myEmail}</bdi></> : ' by email'} about the price, the address and payment.
              </p>
            </form>
          )}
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
                The price is being confirmed with the printer, and we will not name one until it is certain.{' '}
                {canAsk
                  ? 'Ask for the book at the top of this page and a person will write to you with it.'
                  : 'Leave your email and we will write to you once, when the book can be ordered.'}
              </p>
            )}
            {canAsk ? null : state === 'done' ? (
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
