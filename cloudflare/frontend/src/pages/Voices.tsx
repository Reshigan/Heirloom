import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { sleeveOf } from '../site/Site';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi } from '../services/api';
import { forgetAskKey } from '../lib/askCrypto';
import { byPerson, day, daysSince, unheard, useAsks, voiceOf, type MyAsk } from '../lib/asks';
import { marked, setMark, setPerson } from '../lib/people';
import { closedFor, setClosed } from '../lib/askPages';
import { useAuthStore } from '../stores/authStore';
import { VoicePlayer } from '../voice/VoicePlayer';
import { VoiceShape } from '../voice/VoiceShape';
import { ShareAsk, askMessage } from '../voice/ShareAsk';
import { HerLink } from '../voice/HerLink';
import '../voice/voice.css';

/**
 * Voices — /ask/voices, everyone together, and /ask/voices/:id, one person.
 *
 * The id is one of that person's questions, so no name reaches the address bar
 * or the browser's history. Someone who has died is kept and never chased: no
 * waiting, no suggestions, and heard only when they are chosen.
 */
const WORDS = { opening: 'Getting the recording…', cannotOpen: 'This recording could not be opened. Please check your connection.', cannotPlay: 'This browser cannot play the recording.' };

export function Voices() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, isError, refetch } = useAsks();
  const [, again] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const people = byPerson(data?.asks ?? []);
  const person = id ? people.find((p) => p.asks.some((a) => a.id === id)) : null;
  return (
    <ClothShell sleeve={person ? sleeveOf(person.name) : id ? 'white' : 'marigold'} topbarLeft={<Link to="/ask" className="qa-back">Back</Link>}>
      <Helmet><title>Voices — Heirloom</title></Helmet>
      <div className="qa qa-page">
        {isLoading ? <div style={{ paddingTop: '16vh' }}><ProgressHair /></div>
          : isError ? (
            <div className="qa-stack" style={{ paddingTop: '12vh' }}>
              <p role="alert">The voices could not be loaded. Please check your connection.</p>
              <button type="button" className="qa-btn primary" onClick={() => refetch()}>Try again</button>
            </div>
          ) : !id ? <Everyone asks={people.filter((p) => !p.rest).flatMap((p) => p.answered)} />
            : person ? <One key={person.id} person={person} onChange={() => again((n) => n + 1)} />
              : <p style={{ paddingTop: '16vh', textAlign: 'center' }}>This is not here any more. <Link to="/ask" className="qa-back">Back to your people</Link></p>}
      </div>
    </ClothShell>
  );
}

function Everyone({ asks }: { asks: MyAsk[] }) {
  // Oldest first, as a story runs. Anything kept between two people stays out.
  const list = useMemo(() => asks.filter((a) => a.hasAudio && !a.justUs).sort((a, b) => (a.answeredAt! < b.answeredAt! ? -1 : 1)), [asks]);
  const [at, setAt] = useState(0);
  const now = list[at] ?? list[0];
  if (!now) return <div className="qa-stack"><h1 className="qa-question">Everyone together</h1><p>When people answer aloud, you can hear them together here.</p><Link to="/ask/new" className="qa-btn primary">Ask a question</Link></div>;
  return (
    <div className="qa-stack">
      <h1 className="qa-h2">Everyone together</h1>
      <div aria-live="polite">
        <p dir="auto" className="qa-name" style={{ fontFamily: 'var(--font-display)' }}>{now.toName}</p>
        <p dir="auto" style={{ marginTop: 10 }}>{now.question}</p>
      </div>
      <VoicePlayer items={list.map(voiceOf)} primary play={list.length > 1 ? `Hear all ${list.length}` : 'Listen'} halt="Pause" {...WORDS} onItem={setAt} />
    </div>
  );
}

function One({ person, onChange }: { person: ReturnType<typeof byPerson>[number]; onChange: () => void }) {
  const queryClient = useQueryClient();
  const me = useAuthStore((s) => s.user?.firstName) || 'me';
  const died = person.rest === 'died';
  const [open, setOpen] = useState(!died || !person.answered.length);
  const [settling, setSettling] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { name, answered } = person;
  const navigate = useNavigate();
  const spoken = answered.filter((a) => a.hasAudio);
  const waiting = person.asks.filter((a) => !a.answeredAt);
  // Every device showing these answers stops inviting more, or may again. The server is told that, and never why.
  const [unsaved, setUnsaved] = useState(false);
  const rest = async (r: 'died' | 'quiet' | undefined) => {
    setPerson(name, { rest: r }); setSettling(false); setUnsaved(false); onChange();
    // A rest from asking is this member's own affair, beginning and end.
    if (r === 'quiet' || (!r && !died)) return;
    try {
      for (const level of [0, 1, 2] as const) {
        await setClosed(person.asks.filter((a) => closedFor(a) === level && a.closed !== level), level);
      }
      await queryClient.invalidateQueries({ queryKey: ['asks'] });
    } catch { setUnsaved(true); }
  };

  if (!open) {
    const last = spoken[0] ?? answered[0];
    return (
      <div className="qa-stack" style={{ paddingTop: '6vh' }}>
        <h1 className="qa-question"><bdi>{name}</bdi>’s voice</h1>
        {last && <p dir="auto">This is a recording of {name}, made on {day(last.answeredAt!)}, answering: “{last.question}”</p>}
        <p>Hearing it may bring up a lot. You can stop at any time, and it will be here whenever you want it.</p>
        <button type="button" className="qa-btn" onClick={() => setOpen(true)}>Go on</button>
        <Link to="/ask" className="qa-btn">Not now</Link>
      </div>
    );
  }

  const remove = async (a: MyAsk) => {
    setFailed(false);
    try {
      await askApi.revoke(a.id); forgetAskKey(a.id); setRemoving(null);
      // This page may be addressed by the question that just went.
      const left = person.asks.find((x) => x.id !== a.id);
      navigate(left ? `/ask/voices/${left.id}` : '/ask', { replace: true });
      queryClient.invalidateQueries({ queryKey: ['asks'] }); } catch { setFailed(true); }
  };
  const removal = (a: MyAsk) => removing === a.id ? (
    <div className="qa-stack">
      <p>Remove this question? The link stops working, and anything recorded for it is deleted for everyone.</p>
      <button type="button" className="qa-btn" autoFocus onClick={() => setRemoving(null)}>Keep it</button>
      <button type="button" className="qa-btn" onClick={() => remove(a)}>Yes, remove it</button>
      {failed && <p role="alert" className="qa-warn">That did not work. Please check your connection and try again.</p>}
    </div>
  ) : <button type="button" className="qa-btn plain" onClick={() => setRemoving(a.id)}>Remove</button>;

  return (
    <article>
      <h1 dir="auto" className="qa-name" style={{ marginBottom: 20 }}>{name}</h1>
      {spoken.length > 1 ? <VoicePlayer items={[...spoken].reverse().map(voiceOf)} primary={!died} play={`Hear all ${spoken.length}`} halt="Pause" {...WORDS} /> : null}

      {answered.map((a) => (
        <section key={a.id} className={spoken.length > 1 || a !== answered[0] ? 'qa-section' : undefined} style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
          {a.hasAudio && <VoiceShape levels={a.levels} small />}
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 dir="auto" className="qa-h2">{a.question}</h2>
            <p className="qa-quiet" style={{ marginTop: 4 }}>
              {day(a.answeredAt!)}{a.replies ? `, ${a.replies} ${a.replies === 1 ? 'reply' : 'replies'}` : ''}{a.justUs ? '. Kept between you' : ''}
            </p>
            <a className="qa-btn plain" href={a.url}>{unheard(a) && !died ? (a.hasAudio ? 'New. Hear it' : 'New. Read it') : a.hasAudio ? 'Listen' : 'Read it'}</a>
          </div>
        </section>
      ))}

      {died && !answered.length && (
        <section className="qa-section qa-stack">
          <p><bdi>{name}</bdi> did not answer here. {waiting.length === 1 ? 'The question you asked is' : 'The questions you asked are'} still kept.</p>
          {waiting.map((a) => <p key={a.id} dir="auto" className="qa-quiet">{a.question}</p>)}
        </section>
      )}

      {!died && waiting.map((a) => {
        const resting = marked('resting', a.token);
        const late = daysSince(a.createdAt) >= 21;
        return (
          <section key={a.id} className="qa-section qa-stack">
            <h2 dir="auto" className="qa-h2">{a.question}</h2>
            {a.outcome === 'declined' ? (
              <p><bdi>{name}</bdi> would rather not answer this one. That can happen with any question. You could ask something lighter another day, or just say hello.{a.child ? <> If <bdi>{a.child}</bdi> wants to know, you could say this one is not for now, and choose another together.</> : null}</p>
            ) : a.outcome === 'taken_back' ? <p><bdi>{name}</bdi> took this answer back.</p>
              : resting || person.rest ? <p dir="auto" className="qa-quiet">Resting. The link still works if {name} ever wants to answer.</p>
                : (
                  <>
                    <p dir="auto" className="qa-quiet">{late
                      ? 'No answer here yet. Messages get missed, and some questions take time. It can mean busy, unsure, or no. It may help to ask in person or on a call.'
                      : `Asked ${day(a.createdAt)}. There is a place here for ${name}’s voice.`}</p>
                    <ShareAsk compact url={a.url} message={askMessage({ toName: name, question: a.question, from: me, spoken: false, child: a.child })} />
                    {late && <button type="button" className="qa-btn plain" onClick={() => { setMark('resting', a.token); onChange(); }}>Let this one rest</button>}
                    {late && <a className="qa-btn plain" href={a.url}>Record it together, next time you are with them</a>}
                  </>
                )}
            {removal(a)}
          </section>
        );
      })}

      <section className="qa-section qa-stack">
        {!person.rest && (
          <Link to="/ask/new" className="qa-btn primary" onClick={() => {
            try { sessionStorage.setItem('hl-first-ask', JSON.stringify({ toName: name, question: '' })); } catch { /* they can type it */ }
          }}>Ask {name} another question</Link>
        )}
        {person.rest ? <button type="button" className="qa-btn plain" onClick={() => void rest(undefined)}>{died ? `Undo “${name} has died”` : `Start asking ${name} again`}</button>
          : settling ? (
            <div className="qa-stack">
              <p>Heirloom will stop waiting for {name} and stop suggesting questions. They will not play when you hear everyone together. Nothing is deleted, nobody is told, and you can undo it.</p>
              <button type="button" className="qa-btn" onClick={() => void rest('died')}>{name} has died</button>
              <button type="button" className="qa-btn" onClick={() => void rest('quiet')}>I would like a rest from asking</button>
              <button type="button" className="qa-btn plain" onClick={() => setSettling(false)}>Never mind</button>
            </div>
          ) : <button type="button" className="qa-btn plain" onClick={() => setSettling(true)}>Stop asking {name}</button>}
        {unsaved && <p role="alert" className="qa-warn">This phone has it, but it did not reach the family’s phones. Please check your connection and open this page again.</p>}
      </section>
      {!person.rest && <HerLink name={name} asks={person.asks} me={me} />}
      {answered.length > 0 && (
        <details className="qa-section">
          <summary className="qa-quiet" style={{ cursor: 'pointer', minHeight: 48 }}>Remove an answer</summary>
          {answered.map((a) => <div key={a.id} style={{ marginTop: 20 }}><p dir="auto">{a.question}</p>{removal(a)}</div>)}
        </details>
      )}
    </article>
  );
}
