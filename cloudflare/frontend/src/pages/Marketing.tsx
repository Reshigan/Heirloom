import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HLogo } from '../loom/components/HLogo';
import { useAuthStore } from '../stores/authStore';

/**
 * Home — `/`. The page is the product's one loop: ask a relative one question
 * by link. The ask form is the hero, readable on first paint (no entrance, no
 * wait). Signed out, the two values are kept and the visitor goes to the short
 * signup, then lands on /ask with the question filled in.
 */

/** Read by whoever picks the ask up after signup: JSON { toName, question }. */
export const FIRST_ASK_KEY = 'hl-first-ask';

const STARTERS = [
  'What did your mother cook on Sundays?',
  'What was your first job?',
  'How did you and Dad meet?',
  'What were you like at my age?',
];

const SECTIONS: [string, React.ReactNode][] = [
  ['Their voice, kept.',
    'Every answer is kept as a recording. Your family can listen, reply, and turn the answers into a printed book.'],
  ['Letters for later.',
    'Write a letter now and seal it for a birthday, a wedding or a date years away. It arrives on the day you chose.'],
  ['Yours to keep.',
    <>Nothing is deleted, and you can export everything at any time. Free to start. <Link className="fa-link" style={{ minHeight: 0, display: 'inline' }} to="/pricing">See pricing</Link></>],
];

export function Marketing() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [toName, setToName] = useState('');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim().slice(0, 300);
    if (!q) {
      setError('Write your question, or tap one of the questions below.');
      document.getElementById('fa-question')?.focus();
      return;
    }
    try {
      sessionStorage.setItem(FIRST_ASK_KEY, JSON.stringify({ toName: toName.trim(), question: q }));
    } catch { /* storage refused: the question still travels in the address */ }
    const ask = `/ask?q=${encodeURIComponent(q)}`;
    navigate(isAuthenticated ? ask : `/signup?redirect=${encodeURIComponent(ask)}&ref=home`);
  };

  return (
    <main className="fa-page">
      <div className="fa-veil">
        <nav className="fa-wrap fa-nav" aria-label="Site">
          <HLogo size="md" wordmark href="/" />
          <Link className="fa-link" to={isAuthenticated ? '/ask' : '/login'}>
            {isAuthenticated ? 'Your questions' : 'Sign in'}
          </Link>
        </nav>

        <section className="fa-wrap fa-hero">
          <div>
            <h1 className="fa-h1">Ask your mother one question. She answers in her own voice.</h1>
            <p className="fa-lede">
              You send a link on WhatsApp. She taps it and talks. No app and no account for her.
            </p>
          </div>

          <form className="fa-form" onSubmit={submit} noValidate>
            <div>
              <label className="fa-label" htmlFor="fa-to">Who are you asking?</label>
              <input
                id="fa-to" className="fa-input" type="text" maxLength={60} autoComplete="off"
                placeholder="Mom, Grandpa Joe, Aunt Lindiwe"
                value={toName} onChange={(e) => setToName(e.target.value)}
              />
            </div>
            <div>
              <label className="fa-label" htmlFor="fa-question">Your question</label>
              <input
                id="fa-question" className="fa-input" type="text" maxLength={300} autoComplete="off"
                placeholder="Type it, or tap one below"
                value={question}
                onChange={(e) => { setQuestion(e.target.value); if (error) setError(''); }}
                aria-invalid={error ? 'true' : undefined}
                aria-describedby={error ? 'fa-question-err' : undefined}
              />
              {error ? <p id="fa-question-err" role="alert" className="fa-error">{error}</p> : null}
            </div>
            <ul className="fa-starters" aria-label="Questions to start with">
              {STARTERS.map((s, i) => (
                <li key={s} className={i === 3 ? 'fa-starter-extra' : undefined}>
                  <button
                    type="button" className="fa-starter" aria-pressed={question === s}
                    onClick={() => { setQuestion(s); setError(''); }}
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
            <button type="submit" className="fa-btn">Ask this question</button>
          </form>
        </section>
      </div>

      <div className="fa-below">
        <div className="fa-wrap" style={{ paddingBlock: 'clamp(32px, 6vh, 64px)', display: 'grid', gap: 20 }}>
          <ol className="fa-steps">
            <li>1. Ask one question.</li>
            <li>2. They tap the link and talk.</li>
            <li>3. Their voice is kept for your family.</li>
          </ol>
          <p className="fa-note">
            <Link className="fa-link" to="/gift/year">Or give a year of questions and a bound book</Link>
          </p>
        </div>

        <div className="fa-wrap fa-sections" style={{ borderTop: '1px solid var(--rule)' }}>
          {SECTIONS.map(([title, body]) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{body}</p>
            </section>
          ))}
        </div>

        <footer className="fa-wrap" style={{
          borderTop: '1px solid var(--rule)', paddingBlock: 20,
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 24px',
        }}>
          <HLogo size="sm" wordmark />
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0 24px' }}>
            {[['Pricing', '/pricing'], ['Privacy', '/privacy'], ['Terms', '/terms'], ['Contact', '/contact']].map(([l, to]) => (
              <Link key={l} className="fa-link" style={{ fontSize: 16 }} to={to}>{l}</Link>
            ))}
          </span>
        </footer>
      </div>
    </main>
  );
}
