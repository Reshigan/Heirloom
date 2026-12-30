import { useEffect, useState } from 'react';
import { demoWater, shown } from '../lib/memoryWater';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { HLogo } from '../loom/components/HLogo';
import { useAuthStore } from '../stores/authStore';
import { leaveFirstAsk } from '../lib/firstAsk';
import { decodeShape } from '../lib/voiceShape';
import type { Take } from '../lib/useRecorder';
import { SayIt } from '../voice/Recorder';
import { VoiceShape } from '../voice/VoiceShape';
import { WhoAndWhat } from '../voice/WhoAndWhat';
import '../voice/voice.css';

/**
 * Home — `/`. The page is the product's one loop: ask someone one question by
 * link. The ask form is the hero, readable on first paint. A visitor can say
 * the question aloud right here and watch their own voice move the water; it
 * stays in this tab until they have an account to send it from.
 */

// A drawing, not a recording: the water the visitor's own voice will bend.
const WATER = decodeShape('58bdeca86543469ceffdb853234579bdca8642248bdfeb9753345798642358ac');

const SECTIONS: [string, React.ReactNode][] = [
  ['Their own voice.',
    'Hear every answer as they said it. Save the recording, answer back in your own voice, and turn the answers into a printed book that speaks.'],
  ['Closed to everyone else.',
    'Questions and answers are encrypted on your devices. Only people with the link can open them. We cannot. And we never imitate anyone’s voice.'],
  ['Kept until you remove it.',
    <>The person who answers can take an answer back too. Free to start. <Link className="fa-link" style={{ minHeight: 0, display: 'inline' }} to="/pricing">See pricing</Link></>],
];

export function Marketing() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [toName, setToName] = useState('');
  // ?q= is a question someone shared: it is here, ready, before any account.
  const [params] = useSearchParams();
  const [question, setQuestion] = useState(() => (params.get('q') ?? '').slice(0, 300));
  const [take, setTake] = useState<Take | null>(null);
  const [error, setError] = useState('');
  // The water shows what it is: an invented family's answers arrive one by one.
  const FAMILY = 9;
  const [answers, setAnswers] = useState(() => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? FAMILY : 0));
  useEffect(() => {
    if (isAuthenticated) return; // their own water is already here
    shown.water = demoWater(answers);
    window.dispatchEvent(new Event('deep:memories'));
    if (answers >= FAMILY) return;
    const next = setTimeout(() => setAnswers(answers + 1), answers ? 4000 : 1500);
    return () => clearTimeout(next);
  }, [answers, isAuthenticated]);
  useEffect(() => () => { shown.water = null; window.dispatchEvent(new Event('deep:memories')); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) {
      setError('Write your question, or tap one of the questions below.');
      document.getElementById('ask-q')?.focus();
      return;
    }
    await leaveFirstAsk({ toName: toName.trim(), question: question.trim().slice(0, 300), take });
    navigate(isAuthenticated ? '/ask/new' : `/signup?redirect=${encodeURIComponent('/ask/new')}`);
  };

  return (
    <main className="fa-page qa">
      <div className={`fa-veil fa-water${!isAuthenticated && answers >= 2 ? ' fa-lit' : ''}`}>
        <div className="fa-ripple" aria-hidden="true"><VoiceShape levels={WATER} drift /></div>
        <nav className="fa-wrap fa-nav" aria-label="Site">
          <HLogo size="md" wordmark href="/" />
          <Link className="fa-link" to={isAuthenticated ? '/ask' : '/login'}>
            {isAuthenticated ? 'Your people' : 'Sign in'}
          </Link>
        </nav>

        <section className="fa-wrap fa-hero">
          <div>
            <h1 className="fa-h1">Ask someone you love one question. Hear the answer in their own voice.</h1>
            <p className="fa-lede">
              Send them a link in any messaging app. They tap it and talk. They need no app and no account.
            </p>
            {!isAuthenticated && (
              <p className="fa-water-note">
                {answers
                  ? `The water behind this page is one family’s: ${answers} ${answers === 1 ? 'answer' : 'answers'} so far. Each voice adds a current in that person’s colour. Yours will be the only one like it.`
                  : 'The water behind this page is waiting for a family’s first answer.'}
              </p>
            )}
          </div>

          <form className="fa-form qa-stack" style={{ gap: 20 }} onSubmit={submit} noValidate>
            <WhoAndWhat toName={toName} question={question} onName={setToName} error={error}
              onQuestion={(v) => { setQuestion(v); if (error) setError(''); }} />
            {question.trim() && (
              <div className="qa-stack">
                <p className="qa-quiet">You can say it aloud too, so they hear you ask. It stays on this device until you send it.</p>
                <SayIt take={take} onTake={setTake} label="Say it aloud" maxSeconds={60} />
              </div>
            )}
            <button type="submit" className="qa-btn primary">{take ? 'Keep it and go on' : 'Ask this question'}</button>
            {!isAuthenticated && <p className="qa-quiet">Next you make a free account, so the answer has somewhere to come back to.</p>}
          </form>
        </section>
      </div>

      <div className="fa-below">
        <div className="fa-wrap fa-sections">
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
