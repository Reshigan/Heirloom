import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { askApi } from '../services/api';
import { countVisit, signupSource } from '../lib/attribution';
import { useAuthStore } from '../stores/authStore';
import { SiteFoot, SiteNav, Spread, useSite } from '../site/Site';
import { ANSWERS_FOR_A_BOOK, mayBind, BOOK_PRICES, FREE_FOR_EVER, IF_WE_CLOSE, MONEY_RULES, PRICES_PUBLISHED } from '../lib/bookOffer';

/**
 * BookOffer — /book-of-answers. The one thing Heirloom sells: a printed book of
 * a relative's answers. /pricing and every old plan and gift address land here.
 *
 * Nothing is charged on this page and there is no checkout: the first books are
 * sold by hand. Until the printer's costs are real it shows no number
 * (lib/bookOffer.ts) and takes an email address instead. A signed-in member
 * with ten answers can ask for the book here: how many copies and which
 * country (no relative's name: those stay sealed). That is a note to a person, who writes back by email about the
 * price, the address and payment. No address and no card is taken on this page.
 *
 * Words this page never uses near a price: year, plan, membership, unlock,
 * upgrade. It names no rival, and it never calls the printed book private: the
 * play codes carry the key.
 */
export function BookOffer() {
  useSite();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');

  // Every visit, not only the first page of a session (lib/attribution counts that one).
  useEffect(() => { countVisit('/book-of-answers/view'); }, []);

  // Asking for the book: open to a member with ten answers. No relative's name is sent: names stay sealed.
  const myEmail = useAuthStore((s) => s.user?.email);
  const [answers, setAnswers] = useState(0);
  const [agreed, setAgreed] = useState(0);
  const [want, setWant] = useState({ copies: '1', country: '' });
  const [asked, setAsked] = useState<'idle' | 'sending' | 'done'>('idle');
  const [problem, setProblem] = useState<{ field?: 'copies' | 'country'; text: string } | null>(null);
  useEffect(() => {
    if (!isAuthenticated) return;
    let live = true;
    void askApi.list().then(({ data }) => { if (!live) return; setAnswers(data.asks.filter((a) => a.answeredAt).length); setAgreed(data.asks.filter(mayBind).length); }).catch(() => {});
    return () => { live = false; };
  }, [isAuthenticated]);
  const canAsk = isAuthenticated && answers >= ANSWERS_FOR_A_BOOK;

  const askForBook = async (e: React.FormEvent) => {
    e.preventDefault();
    const copies = Number(want.copies);
    const bad = !Number.isInteger(copies) || copies < 1 || copies > 20 ? { field: 'copies' as const, text: 'Please choose between 1 and 20 copies.' }
      : !want.country.trim() ? { field: 'country' as const, text: 'Please say which country the book would be posted to.' }
      : null;
    if (bad) { setProblem(bad); document.getElementById(`book-${bad.field}`)?.focus(); return; }
    setProblem(null);
    setAsked('sending');
    try {
      await askApi.bookRequest({ copies, country: want.country.trim() });
      setAsked('done');
    } catch (err) {
      const said = (err as { response?: { data?: { error?: unknown } } }).response?.data?.error;
      setProblem({ text: typeof said === 'string' ? said : 'That did not go through. Nothing was sent. Please check your connection and try again.' });
      setAsked('idle');
    }
  };
  const field = (name: 'copies' | 'country', label: string, extra: React.InputHTMLAttributes<HTMLInputElement>) => (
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
    <main className="fa-page qa site">
      <Helmet>
        <title>A book of your mother’s answers that plays her voice | Heirloom</title>
        <meta name="description" content="Your question on the left page, her words on the right, and a code that plays her saying them. Asking is free. You pay once, only for the book." />
      </Helmet>
      <div data-sleeve="green">
        <SiteNav />
        <section className="fa-wrap book-open">
          <div>
            <h1>Open the book and hear her say&nbsp;it.</h1>
            <p className="site-lede">A hardcover of your mother’s answers, or your father’s, or anyone’s. Every answer has a code that plays the voice behind the words.</p>
          </div>
          {!canAsk ? (
            <div className="book-do">
              <Link className="qa-btn primary" to={isAuthenticated ? '/ask/new' : '/#ask'}>
                Ask the first question
              </Link>
              <p className="fa-note">It costs nothing to ask, and nothing for her to answer. The book cannot be ordered yet: we will show the price once the printer has confirmed it.</p>
            </div>
          ) : agreed < ANSWERS_FOR_A_BOOK ? (
            <div className="book-do">
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.45, fontWeight: 600, color: 'var(--bone)' }}>You have {answers} answers. Now the person who gave them chooses.</p>
              <p className="fa-note" style={{ color: 'var(--bone)' }}>
                {agreed ? `${agreed} may be printed so far. ` : ''}A bound book needs ten answers that they have agreed to print. Open their name, and send them their page.
              </p>
              <Link className="qa-btn primary" to="/ask">Go to your people</Link>
            </div>
          ) : asked === 'done' ? (
            <div role="status" className="book-do">
              <p style={{ margin: 0, fontSize: 18, lineHeight: 1.45, fontWeight: 600, color: 'var(--bone)' }}>
                We have your request.
              </p>
              <p className="fa-note" style={{ color: 'var(--bone)' }}>
                A person will write to you{myEmail ? <> at <bdi>{myEmail}</bdi></> : ' by email'} about the price, the address and payment.
                Nothing is charged now.
              </p>
              <Link className="fa-link" to="/ask/book?bound=1">See the pages of the book</Link>
            </div>
          ) : (
            <form onSubmit={askForBook} noValidate className="fa-form">
              <p className="fa-note" style={{ color: 'var(--bone)' }}>{agreed} answers may be printed. That is enough for a bound book.</p>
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
        <div className="fa-wrap" style={{ paddingBottom: 'clamp(64px, 9vw, 120px)' }}><Spread /></div>
      </div>

      <div className="site-band" data-sleeve="pink">
        <div className="fa-wrap site-parts">
          <Part title="It takes ten answers.">
            <p>Ask one question, then another, at whatever pace suits you both. There is no deadline. When there are ten answers she has agreed to print, you can ask for the book.</p>
          </Part>
          <Part title="Nothing is printed without her yes.">
            <p>She sees each answer as it would be printed, and chooses. Anything she keeps just between you stays out. Settle it before the book is made, because a printed page cannot be taken back.</p>
          </Part>
          <Part title="What you hold">
            <p>
              A black-and-white hardcover, 156 × 234 mm. Each question has the left page to itself. On the right are her words,
              and a code. Point a phone camera at the code and it plays her answering.
            </p>
            <p>
              Anyone holding the book can play the recordings, so it is a book to keep in the family.
              The printer can play them too while the book is being made.
            </p>
          </Part>
        </div>
      </div>

      <div className="site-band" data-sleeve="marigold">
        <div className="fa-wrap site-parts">
          <Part title="You pay once.">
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
        </div>
      </div>

      <div className="site-band" data-sleeve="white">
        <div className="fa-wrap site-parts">
          <Part title="Free, with or without a book">
            <p>{FREE_FOR_EVER}</p>
          </Part>
          <Part title="Your money">
            <ul>
              {MONEY_RULES.map((r) => <li key={r}>{r}</li>)}
              <li>{IF_WE_CLOSE}</li>
            </ul>
            <p>These promises are also in our <Link className="fa-link" style={{ minHeight: 0, display: 'inline' }} to="/terms">terms</Link>.</p>
          </Part>
        </div>
      </div>
      <SiteFoot />
    </main>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h2>{title}</h2><div className="book-text">{children}</div></section>;
}
