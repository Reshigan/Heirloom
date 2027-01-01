import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi } from '../services/api';
import { askLink, newAskKey, rememberAskKey, sealBytes, sealText } from '../lib/askCrypto';
import { colourOfLink } from '../lib/memoryWater';
import { byPerson, day, daysSince, unheard, useAsks, type PersonAsks } from '../lib/asks';
import { dropFirstAsk, leaveFirstAsk, readFirstAsk } from '../lib/firstAsk';
import { marked, personOf, setMark } from '../lib/people';
import { freshQuestion, guessRelation, thisWeek } from '../lib/questions';
import { savedCode } from '../lib/askBackup';
import { encodeShape } from '../lib/voiceShape';
import type { Take } from '../lib/useRecorder';
import { useAuthStore } from '../stores/authStore';
import { SayIt } from '../voice/Recorder';
import { VoiceShape } from '../voice/VoiceShape';
import { WhoAndWhat, missing, type Missing } from '../voice/WhoAndWhat';
import { ShareAsk, TellMe, askMessage } from '../voice/ShareAsk';
import '../voice/voice.css';

/**
 * Ask — the member's home (docs/ASK_LOOP_SPEC.md).
 *
 *   /ask      the people you have asked, each with the shape of their voice.
 *             An answer nobody has heard yet comes before everything.
 *   /ask/new  one question for one person, written and, if you like, spoken.
 *
 * End-to-end encrypted. Each ask gets a key made here. It goes into the link
 * and into this device's storage, and nowhere else, so this page can only open
 * the asks this device made.
 */

const MAX_QUESTION_SECONDS = 60;

export function Ask() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const { data, isLoading, isError, refetch } = useAsks();
  // ?q= is how a social post opens a ready question.
  const composing = pathname === '/ask/new' || params.has('q');
  const people = useMemo(() => byPerson(data?.asks ?? []), [data]);
  const nobody = Boolean(data) && !data!.asks.length && !data!.locked.length;

  // Its own address: a form shown only while the list is empty would vanish,
  // link and all, the moment the first question is saved.
  if (nobody && !composing) return <Navigate to="/ask/new" replace />;
  return (
    <ClothShell topbarCenter={<HLogo size={22} />}
      topbarLeft={composing && !nobody ? <Link to="/ask" className="qa-back">Back</Link> : undefined}>
      <Helmet><title>{composing || nobody ? 'Ask a question' : 'Your people'} — Heirloom</title></Helmet>
      <div className="qa qa-page">
        {composing || nobody ? <Compose people={people} />
          : isLoading ? <div style={{ paddingTop: '16vh' }}><ProgressHair /></div>
            : isError ? (
              <div className="qa-stack" style={{ paddingTop: '12vh' }}>
                <p role="alert">Your people could not be loaded. Please check your connection.</p>
                <button type="button" className="qa-btn primary" onClick={() => refetch()}>Try again</button>
              </div>
            ) : <Home people={people} locked={data!.locked.length} />}
      </div>
    </ClothShell>
  );
}

/** What is true about one person right now, in one line. */
export function standing(p: PersonAsks): string {
  const n = p.answered.length;
  if (p.rest === 'died') return n ? `${n} ${n === 1 ? 'answer' : 'answers'}, kept` : 'Kept here';
  if (p.asks.some(unheard)) return 'A new answer to hear';
  const open = p.asks.find((a) => !a.answeredAt);
  if (open && open === p.asks[0] && !p.rest) {
    if (open.outcome === 'declined') return 'Would rather not answer the last one';
    if (open.outcome === 'taken_back') return 'Took an answer back';
    if (!marked('resting', open.token)) return daysSince(open.createdAt) >= 21 ? 'No answer here yet' : `Asked ${day(open.createdAt)}`;
  }
  return n ? `${n} ${n === 1 ? 'answer' : 'answers'}` : 'No answers yet';
}

function Home({ people, locked }: { people: PersonAsks[]; locked: number }) {
  const me = useAuthStore((s) => s.user?.firstName) || 'me';
  const news = people.filter((p) => !p.rest).flatMap((p) => p.asks).find(unheard);
  const voices = people.filter((p) => !p.rest).flatMap((p) => p.answered).filter((a) => a.hasAudio && !a.justUs);
  const week = news ? undefined : thisWeek(people, daysSince, (a) => marked('hard', a.token));
  const weekly = week && freshQuestion(week.asks.map((a) => a.question), personOf(week.name).relation ?? guessRelation(week.name));
  const navigate = useNavigate();
  const answers = people.reduce((n, p) => n + p.answered.length, 0);
  // A reply they saved but may not have sent on. Said once more here, then never again.
  const [unsent, setUnsent] = useState(() => people.filter((p) => !p.rest).flatMap((p) => p.asks).find((a) => marked('unsent', a.token)));
  useEffect(() => { if (unsent) setMark('unsent', unsent.token, false); }, [unsent]);
  return (
    <>
      {news && (
        <section className="qa-stack qa-rise" style={{ marginBottom: 44 }}>
          <VoiceShape levels={news.levels} />
          <h1 className="qa-name" style={{ textAlign: 'center' }}><bdi>{news.toName}</bdi> answered</h1>
          <p dir="auto" style={{ textAlign: 'center' }}>{news.question}</p>
          <a className="qa-btn primary" href={news.url}>{news.hasAudio ? 'Listen' : 'Read it'}</a>
          <p className="qa-quiet" style={{ textAlign: 'center' }}>Kept. You can {news.hasAudio ? 'hear' : 'read'} it any time.</p>
        </section>
      )}
      {unsent && (
        <section className="qa-stack" style={{ marginBottom: 36 }}>
          <p><bdi>{unsent.toName}</bdi> does not know about your reply yet.</p>
          <ShareAsk compact url={unsent.url.replace('#', '?r=1#')} message={`${unsent.toName}, it’s ${me}. I listened to your answer and left you a reply. Tap the link to hear it.`} />
          <button type="button" className="qa-btn plain" onClick={() => setUnsent(undefined)}>I told them myself</button>
        </section>
      )}
      {news ? <h2 className="qa-h2">Your people</h2> : <h1 className="qa-question">Your people</h1>}
      <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 28px' }}>
        {people.map((p) => (
          <li key={p.id}>
            {/* Their colour in the water, as a thread beside the name. */}
            <Link to={`/ask/voices/${p.id}`} className="qa-person" style={p.answered.length ? { borderLeft: `3px solid rgb(${colourOfLink(p.asks[p.asks.length - 1].token).map((v) => Math.round(v * 255)).join(' ')})`, paddingLeft: 14 } : undefined}>
              <VoiceShape levels={p.latest.levels} small />
              <span style={{ minWidth: 0 }}>
                <span dir="auto" style={{ display: 'block', fontFamily: 'var(--font-display)', fontSize: 28, lineHeight: 1.15, overflowWrap: 'anywhere', textAlign: 'left' }}>{p.name}</span>
                <span className="qa-quiet">{standing(p)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {locked > 0 && (
        <section className="qa-stack" style={{ marginBottom: 28 }}>
          <p>{locked}{people.length ? ' more' : ''} {locked === 1 ? 'question was' : 'questions were'} asked from another phone or browser. Everything is safe. Open the chat where you sent the question and tap your own link, or use your recovery code.</p>
          <Link to="/ask/keep" className="qa-btn">Use my recovery code</Link>
        </section>
      )}
      {week && weekly && (
        <section className="qa-stack" style={{ marginBottom: 36 }}>
          <h2 className="qa-h2">This week, you could ask <bdi>{week.name}</bdi></h2>
          <p>{weekly}</p>
          <button type="button" className="qa-btn" onClick={() => void leaveFirstAsk({ toName: week.name, question: weekly, take: null }).then(() => navigate('/ask/new'))}><span>Ask <bdi>{week.name}</bdi> this</span></button>
        </section>
      )}
      <div className="qa-stack">
        <Link to="/ask/new" className={`qa-btn${news ? '' : ' primary'}`}>Ask a question</Link>
        {voices.length > 1 && <Link to="/ask/voices" className="qa-btn">Hear everyone together</Link>}
        {answers > 0 && <Link to="/ask/book" className="qa-btn">Make a book of the answers</Link>}
        {answers > 0 && <Link to="/ask/keep" className="qa-btn plain">{savedCode() ? 'Recovery code, and a copy of everything' : 'If you lose this phone, you lose these voices. Make a recovery code'}</Link>}
        {answers > 0 && <p className="qa-quiet" style={{ marginTop: 20 }}>{answers === 1 ? 'The water here is made from your answer. Each new one changes it.' : `The water here is made from your ${answers} answers. It is the only one like it.`}</p>}
      </div>
    </>
  );
}

interface Fresh { url: string; toName: string; question: string; spoken: boolean }

function Compose({ people }: { people: PersonAsks[] }) {
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const me = useAuthStore((s) => s.user?.firstName) || 'me';
  // A question that came with the link is a new one: nothing left over may attach to it.
  const [first] = useState(() => {
    const waiting = readFirstAsk();
    const q = params.get('q');
    return q && waiting?.question !== q ? null : waiting;
  });
  const [toName, setToName] = useState(first?.toName ?? '');
  const [why, setWhy] = useState('');
  const [question, setQuestion] = useState((params.get('q') || first?.question || '').slice(0, 300));
  const [take, setTake] = useState<Take | null>(first?.take ?? null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Fresh | null>(null);
  const [miss, setMiss] = useState<Missing | null>(null);

  // The form was scrolled down. What follows starts at its own top.
  const ready = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!fresh) return;
    document.getElementById('main-content')?.scrollTo(0, 0);
    ready.current?.focus({ preventScroll: true });
  }, [fresh]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const m = missing(toName, question);
    setMiss(m);
    if (m) return;
    setSending(true);
    setError(null);
    try {
      const plain = { question: question.trim(), toName: toName.trim() };
      const key = newAskKey();
      const { data } = await askApi.create({
        question: await sealText(key, plain.question),
        toName: await sealText(key, plain.toName),
        ...(why.trim() ? { why: await sealText(key, why.trim()) } : {}),
      });
      rememberAskKey(data.ask.id, key);
      let spoken = false;
      if (take) {
        // The written question is already safe. A voice that will not upload must not lose it.
        try {
          await askApi.sayQuestion(data.ask.id, {
            bytes: await sealBytes(key, await take.blob.arrayBuffer()), type: take.blob.type,
            shape: take.levels ? await sealText(key, encodeShape(take.levels)) : null,
          });
          spoken = true;
        } catch { setError('Your voice did not upload, so the link carries the written question only.'); }
      }
      setFresh({ url: askLink(data.ask.token, key), ...plain, spoken });
      setQuestion(''); setWhy(''); setTake(null); dropFirstAsk();
      queryClient.invalidateQueries({ queryKey: ['asks'] });
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } }).response?.data?.error
        ?? 'That did not save. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (fresh) {
    return (
      <section className="qa-stack qa-rise" aria-live="polite">
        <h1 ref={ready} tabIndex={-1} dir="auto" className="qa-question qa-focus">Ready for {fresh.toName}</h1>
        {error && <p role="alert" className="qa-warn">{error}</p>}
        <ShareAsk url={fresh.url} message={askMessage({ ...fresh, from: me })} />
        <p className="qa-quiet">{fresh.toName} needs no app and no account.</p>
        <p>Ask the way you would normally ask them. You can call first, or be with them when they open it. We will never message them.</p>
        <a className="qa-btn" href={fresh.url}>With them now? Record it together on this phone</a>
        <TellMe name={fresh.toName} />
        <Link to="/ask" className="qa-btn plain" onClick={() => setFresh(null)}>Your people</Link>
      </section>
    );
  }
  const name = toName.trim();
  return (
    <form onSubmit={create} className="qa-stack" style={{ gap: 20 }}>
      <div className="qa-asktop">
        <h1 className="qa-question">Ask someone you love one question.</h1>
        <p className="qa-quiet" style={{ marginTop: 14 }}>They tap a link and talk. They need no app and no account.</p>
      </div>
      <WhoAndWhat toName={toName} question={question} onName={setToName} onQuestion={setQuestion}
        known={people.filter((p) => !p.rest).map((p) => p.name).slice(0, 6)} missing={miss}>
        {name && question.trim() && (
          <div>
            <label htmlFor="ask-why" className="qa-label">Why you are asking them. You can leave this out.</label>
            <input id="ask-why" dir="auto" className="qa-field" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} />
          </div>
        )}
        {name && question.trim() && (
          <section className="qa-stack">
            <h2 dir="auto" className="qa-h2">Let {name} hear you ask it</h2>
            <p className="qa-quiet">Your own voice says more than the words. You can leave this out.</p>
            <SayIt take={take} onTake={setTake} label="Say it aloud" maxSeconds={MAX_QUESTION_SECONDS} />
          </section>
        )}
        {sending && <ProgressHair />}
        {error && <p role="alert" className="qa-warn">{error}</p>}
        <div className="qa-pin edge over-nav">
          <button type="submit" className="qa-btn primary" aria-busy={sending || undefined}>{sending ? 'Saving…' : 'Ask this question'}</button>
        </div>
      </WhoAndWhat>
      <p className="qa-quiet">The question and the answer are encrypted on your devices. Only people with the link can open them, and we cannot.</p>
    </form>
  );
}
