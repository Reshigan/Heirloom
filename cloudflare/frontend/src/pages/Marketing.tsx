import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { leaveFirstAsk } from '../lib/firstAsk';
import type { Take } from '../lib/useRecorder';
import { SayIt } from '../voice/Recorder';
import { WhoAndWhat, missing, type Missing } from '../voice/WhoAndWhat';
import { askMessage } from '../voice/ShareAsk';
import { Disc, SiteFoot, SiteNav, Spread, useSite } from '../site/Site';
import '../voice/voice.css';

/**
 * Home, `/`. The page is the product's one loop: ask someone one question by
 * link. The form is the first thing on it and works. What the visitor writes is
 * printed on the record's label; if they say it aloud, the grooves become their
 * voice. It stays in this tab until they have an account to send it from.
 */

// Written to be answered out loud at once: a fact or a scene, no blame in it, and no marriage, job or happy home assumed.
const SIDES: [string, string[]][] = [
  ['Good first questions', [
    'What could you see from your bedroom window when you were ten?',
    'What did you do with the first money you ever earned?',
    'What song did you play until everyone was sick of it?',
    'What was an ordinary Saturday like when you were my age?',
    'What can you cook without looking anything up?',
  ]],
  ['Once you have got going', [
    'Who could always make you laugh?',
    'What did you wear when you wanted to look good?',
    'What did you get away with?',
    'What were you good at that I never got to see?',
    'What is something you changed your mind about?',
  ]],
];
const EXAMPLE = SIDES[0][1][0];

const ANSWERS: [string, React.ReactNode][] = [
  ['What does it cost?', <>Asking, answering, listening, replying, keeping, downloading and printing at home are free, for ever. We sell one thing, a <Link to="/book-of-answers">printed book</Link>, and you never have to buy it. It is one payment, postage included. It cannot be ordered yet: we will show the price once the printer has confirmed it.</>],
  ['Who can hear an answer?', 'Only people with the link, so be careful who you pass it to. Answers are encrypted on your own devices. We cannot listen.'],
  ['Do you copy voices?', 'No. We never imitate anyone. What you hear is the person, as they said it.'],
  ['Does it have to be my mother?', 'No. Ask your father, a grandparent, an aunt, an old friend.'],
  ['What do they need?', 'A phone that can open a link. They need no app, no account and no password.'],
];

export function Marketing() {
  useSite();
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [toName, setToName] = useState('');
  // ?q= is a question someone shared: it is here, ready, before any account.
  const [params] = useSearchParams();
  const [question, setQuestion] = useState(() => (params.get('q') ?? '').slice(0, 300));
  const [take, setTake] = useState<Take | null>(null);
  const [miss, setMiss] = useState<Missing | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const m = missing(toName, question);
    setMiss(m);
    if (m) return;
    await leaveFirstAsk({ toName: toName.trim(), question: question.trim().slice(0, 300), take });
    navigate(isAuthenticated ? '/ask/new' : `/signup?redirect=${encodeURIComponent('/ask/new')}`);
  };
  /** Back to the form, with the cursor in the first field still empty. */
  const toForm = (q?: string) => {
    if (q) { setQuestion(q); setTake(null); }
    document.getElementById(toName.trim() && !(q ?? question).trim() ? 'ask-q' : 'ask-to')?.focus({ preventScroll: true });
    document.getElementById('ask')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  // The book page sends people here to write their first question.
  useEffect(() => { if (window.location.hash === '#ask') toForm(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const label = <><b dir="auto">{toName.trim() || 'Mom'}</b><span dir="auto">{question.trim() || EXAMPLE}</span></>;
  return (
    <main className="fa-page qa site">
      <div className="site-open" data-sleeve="pink">
        <SiteNav />
        <section className="fa-wrap site-hero">
          <div className="site-say">
            <h1>Ask your mother a&nbsp;question. <span>Hear her&nbsp;answer.</span></h1>
            <p className="site-lede">You send a link. She taps it and talks. You keep what she says, in her own voice.</p>
            <form id="ask" className="site-form qa-stack" onSubmit={submit} noValidate>
              <WhoAndWhat toName={toName} question={question} onName={setToName} onQuestion={setQuestion} missing={miss}>
                {question.trim() && (
                  <div className="qa-stack">
                    <p className="qa-quiet">You can say it aloud too, so they hear you ask. It stays on this device until you send it.</p>
                    <SayIt take={take} onTake={setTake} label="Say it aloud" maxSeconds={60} />
                  </div>
                )}
                <div className="qa-pin edge"><button type="submit" className="qa-btn primary">Ask this question</button></div>
                <div className="site-disc small" aria-hidden="true"><Disc levels={take?.levels}>{label}</Disc></div>
              </WhoAndWhat>
              <p className="qa-quiet">{isAuthenticated ? 'You send the link yourself.' : 'It is free. Next you make an account, then you send the link yourself.'} They need no app and no account, and they can say&nbsp;no.</p>
            </form>
          </div>
          <div className="site-disc wide" aria-hidden="true"><Disc levels={take?.levels}>{label}</Disc></div>
        </section>
      </div>

      <section className="site-band" data-sleeve="marigold">
        <div className="fa-wrap">
          <h2>All they have to do is&nbsp;talk.</h2>
          <ol className="site-steps">
            <li>
              <figure className="bubble">
                <blockquote>{askMessage({ toName: 'Mom', question: SIDES[0][1][1], from: 'Sarah', spoken: false })} <u>heirloom.blue/q/…</u></blockquote>
              </figure>
              <p><b>Your message arrives</b> in WhatsApp, or wherever you two already talk. You can change every word of it.</p>
            </li>
            <li>
              <figure className="sheet">
                <small>Sarah asked you:</small>
                <strong>{SIDES[0][1][1]}</strong>
                <i>Record my answer</i>
              </figure>
              <p><b>The link opens your question.</b> They tap a button and talk, for twenty seconds or ten minutes. There is nothing they have to type.</p>
            </li>
            <li>
              <figure className="reply"><Disc still /></figure>
              <p><b>You hear the answer.</b> Play it in the car. Play it to the children. Then answer back in your own voice.</p>
            </li>
          </ol>
          <p className="site-small">Sarah and her mother are an example.</p>
        </div>
      </section>

      <section className="site-band" data-sleeve="plum">
        <div className="fa-wrap">
          <div className="site-head">
            <h2>Start with something&nbsp;small.</h2>
            <p>“Tell me about your life” is hard to answer. A bedroom window is easy, and it often goes somewhere. Tap one to use it, then change it as you like.</p>
          </div>
          <div className="site-sides">
            {SIDES.map(([side, qs]) => (
              <div key={side}>
                <h3>{side}</h3>
                <ul>{qs.map((q) => <li key={q}><button type="button" onClick={() => toForm(q)}>{q}</button></li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="site-band" data-sleeve="pink">
        <div className="fa-wrap site-hers">
          <h2>She can say&nbsp;no.</h2>
          <div>
            <p className="site-big">She can turn down any question without giving a reason. If she wants, we let you know, kindly. We will not nag&nbsp;her.</p>
            <p>If she does answer, it is still hers. She can keep it just between the two of you. She chooses what may be printed. She can take an answer back.</p>
            <h3>If you are not close</h3>
            <p>You can still ask. You do not have to settle the past first, or pretend it was fine. Pick something with no blame in it: a street, a song, a Saturday. One answer does not commit either of you to a second.</p>
            <h3>If your child has a better question</h3>
            <p>Children ask what adults skip. With your agreement, your child can ask too, in their own voice. You will find it on the next page, under the question.</p>
          </div>
        </div>
      </section>

      <section className="site-band" data-sleeve="green">
        <div className="fa-wrap">
          <div className="site-head">
            <h2>Ten answers can become a&nbsp;book.</h2>
            <p>Your question on the left. Her words on the right, with a code. Point a phone at the code and she tells you herself. It cannot be ordered yet, but the answers can start today. <Link to="/book-of-answers">See how the book works</Link></p>
          </div>
          <Spread />
        </div>
      </section>

      <section className="site-band" data-sleeve="white">
        <div className="fa-wrap">
          <h2>Before you&nbsp;ask</h2>
          <dl className="site-answers">{ANSWERS.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        </div>
      </section>

      <section className="site-band site-last" data-sleeve="marigold">
        <div className="fa-wrap">
          <h2>What would you ask her&nbsp;tonight?</h2>
          <button type="button" className="qa-btn primary" onClick={() => toForm()}>Write my question</button>
        </div>
      </section>
      <SiteFoot />
    </main>
  );
}
