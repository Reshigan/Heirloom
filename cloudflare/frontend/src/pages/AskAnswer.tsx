import { askStep, setOrigin } from '../lib/attribution';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi, getAuthToken, type AskOutcome, type SealedVoice } from '../services/api';
import { askLink, rememberAskKey, hashOf, isAskKey, isMyAsk, newAskKey, openBytes, openText, sealBytes, sealText } from '../lib/askCrypto';
import { decodeShape, encodeShape } from '../lib/voiceShape';
import { canRecord, useRecorder, type RecordProblem, type Take } from '../lib/useRecorder';
import { dropDraft, findDraft, keepDraft } from '../lib/voiceDraft';
import { marked, personOf, setMark } from '../lib/people';
import { setClosed } from '../lib/askPages';
import { sawReplies } from '../lib/herPage';
import { savedCode } from '../lib/askBackup';
import { opensOnPaper } from '../lib/paper';
import { sleeveOf } from '../site/Site';
import { nextQuestion } from '../lib/questions';
import { useAuthStore } from '../stores/authStore';
import { Live, SayIt, takeItem } from '../voice/Recorder';
import { VoicePlayer, type VoiceItem } from '../voice/VoicePlayer';
import { en, fill, type WordKey, type Words } from '../voice/answerWords';
import '../voice/voice.css';

/**
 * AskAnswer — /q/:token#key, the one link of the Ask loop (docs/ASK_LOOP_SPEC.md).
 *
 * One link, four readers:
 *   the person asked, before they answer   -> Answerer
 *   the same person, coming back           -> Mine: what the family said comes first
 *   the family                             -> Answered: listen, then say something back
 *   the asker, on the phone they asked from -> Answered, with what to ask next
 *
 * End-to-end encrypted. The key is the part of the link after the #, which
 * the browser keeps to itself. Everything is decrypted and encrypted here; the
 * server only ever holds what it cannot read or hear.
 *
 * Nothing plays by itself, nothing needs an account, and the person who
 * answers can decline, keep it between the two of them, or take it back.
 */

// Long enough for a story, short enough to stay well under the 10 MB upload cap.
const MAX_ANSWER = 8 * 60;
const MAX_REPLY = 3 * 60;
const SLOW_SEND_MS = 60_000;
const NAME_STORE = 'heirloom-reply-name';

interface Reply { id: string; name: string; body: string | null; hasAudio: boolean; audioType: string | null; levels: number[] | null }
interface OpenAsk {
  question: string; why: string | null; toName: string; fromName: string;
  /** This is the asker's own device, or it is now: see queryFn. */
  asker: boolean;
  answeredAt: string | null; answerText: string | null;
  hasAudio: boolean; audioType: string | null; transcript: string | null; levels: number[] | null;
  hasQuestionAudio: boolean; questionAudioType: string | null; questionLevels: number[] | null;
  outcome: AskOutcome; justUs: boolean;
  closed: number; child: string | null;
  replies: Reply[];
}
interface Room { token: string; askKey: string; ask: OpenAsk; words: Words; say: (k: WordKey, extra?: Record<string, string>) => string }

const read = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const write = (k: string, v: string | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ }
};
const triedStore = (token: string) => `ask-tried:${token}`;
const sentStore = (token: string) => `ask-sent:${token}`;
const dropStore = (token: string) => `ask-dropped:${token}`;
const dropped = (token: string): string[] => { try { return JSON.parse(read(dropStore(token)) || '[]'); } catch { return []; } };
/** Takes back what was sent under one secret. False when nothing was: 403 means that secret holds no answer. */
const takeBack = (token: string, undo: string): Promise<boolean> =>
  askApi.publicTakeBack(token, undo).then(() => true, (e) => { if (e.response?.status === 403) return false; throw e; });
/**
 * They threw away an answer that may have been sent. Each answer has a secret
 * of its own, so what is done here can never touch the one that replaces it.
 * Call withdraw() next.
 */
function drop(token: string): string | null {
  const undo = read(undoStore(token));
  if (undo) write(dropStore(token), JSON.stringify([...dropped(token), undo].slice(-3)));
  write(undoStore(token), null);
  write(triedStore(token), null);
  return undo;
}
/** Takes back everything thrown away. With no signal it throws, and is tried at the next send or the next visit. */
async function withdraw(token: string): Promise<void> {
  for (const undo of dropped(token)) {
    // Nothing there may only mean not there yet, so that secret is kept for next time.
    if (!(await takeBack(token, undo))) continue;
    const left = dropped(token).filter((u) => u !== undo);
    write(dropStore(token), left.length ? JSON.stringify(left) : null);
  }
}
const bytesHash = async (b: Blob) => String(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())));
const undoStore = (token: string) => `ask-undo:${token}`;

/** Seals a recording and its shape, ready to send. */
async function sealVoice(key: string, take: Take): Promise<SealedVoice> {
  return {
    bytes: await sealBytes(key, await take.blob.arrayBuffer()),
    type: take.blob.type,
    shape: take.levels ? await sealText(key, encodeShape(take.levels)) : null,
  };
}

/** A recording on the server, as something the player can fetch, open and play. */
const voiceAt = (r: Room, id: string, which: '' | '/question' | `/reply/${string}`, type: string | null, levels: number[] | null): VoiceItem => ({
  id, levels,
  load: async () => new Blob([await openBytes(r.askKey, (await askApi.publicAudio(r.token, which)).data)], { type: type || 'audio/webm' }),
});

/** Hands the words and the whole link to this phone's own share sheet or clipboard. Never to our server. */
function useShare(link: string, words: Words) {
  const [shared, setShared] = useState<'copied' | 'manual' | null>(null);
  const share = async (text: string) => {
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ text, url: link }); return; } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') return; // they closed the sheet
      }
    }
    try { await navigator.clipboard.writeText(`${text} ${link}`); setShared('copied'); } catch { setShared('manual'); }
  };
  const note = shared === 'copied' ? <p role="status" className="qa-quiet">{words.copied}</p>
    : shared === 'manual' ? (
      <div role="status">
        <label htmlFor="share-link" className="qa-label">{words.copyFailed}</label>
        <input id="share-link" className="qa-field" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
      </div>
    ) : null;
  return { share, note };
}

const playerWords = (w: Words) => ({ opening: w.gettingIt, cannotOpen: w.cannotOpen, cannotPlay: w.cannotPlay });

// ── the person asked, before they answer ────────────────────────────────────

function Answerer({ room, onDone, onDeclined }: { room: Room; onDone: (mine: boolean, typed?: boolean) => void; onDeclined: () => void }) {
  const { token, askKey, ask, words, say } = room;
  const [mode, setMode] = useState<'idle' | 'review' | 'typing' | 'decline'>(() => (canRecord() ? 'idle' : 'typing'));
  const [take, setTake] = useState<Take | null>(null);
  const [kept, setKept] = useState(false);
  const [text, setText] = useState('');
  const [justUs, setJustUs] = useState(false);
  const [heardAsk, setHeardAsk] = useState(false);
  const [sending, setSending] = useState(false);
  const [slow, setSlow] = useState(false);
  const [failedOnce, setFailedOnce] = useState(false);
  const [beaten, setBeaten] = useState(false);
  const [redo, setRedo] = useState(false);
  const [notice, setNotice] = useState<string | null>(() => (canRecord() ? null : en.cannot));
  // The microphone will not work in this window: offer the way to one where it does.
  const [noMic, setNoMic] = useState(() => !canRecord());
  const [denied, setDenied] = useState(false);
  // Refused the microphone: the way back to it comes first, and the text field opens only when asked for.
  const [typeOpen, setTypeOpen] = useState(false);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState(''); // spoken once to screen readers; the clock is not

  const root = useRef<HTMLDivElement>(null);
  // The pinned button gets an edge only while it is held up over the question (voice.css, .qa-pin.stuck).
  // What follows it in the page is where it would rest: while that is off the foot of the scroller, it is stuck.
  // The edge then sits just under a whole line of the question (--lift), so no line is cut through its letters
  // when the page is at its top. Scrolled, the words pass under the rule as under any edge.
  const unpin = useRef<(() => void) | null>(null);
  const pin = useCallback((el: HTMLDivElement | null) => {
    unpin.current?.();
    unpin.current = null;
    const after = el?.nextElementSibling;
    const main = el?.closest('main');
    const q = el?.parentElement?.querySelector('.qa-question');
    if (!el || !after || !main || !q || !('IntersectionObserver' in window)) return;
    const align = () => {
      el.style.setProperty('--lift', '0px');
      if (!el.classList.contains('stuck')) return;
      const line = parseFloat(getComputedStyle(q).lineHeight);
      const edge = el.getBoundingClientRect().top;
      const box = q.getBoundingClientRect();
      const top = box.top + main.scrollTop; // where the question starts with the page at its top
      if (!(line > 0) || edge >= top + box.height) return;
      // 4px under the line: room for a descender, and short of the next line's ink.
      const cut = ((edge - top) % line) - 4;
      if (cut > 0) el.style.setProperty('--lift', `${cut}px`);
    };
    const io = new IntersectionObserver(([e]) => {
      el.classList.toggle('stuck', !e.isIntersecting && e.boundingClientRect.top >= (e.rootBounds?.bottom ?? window.innerHeight));
      align();
    }, { root: main, rootMargin: '0px 0px 12px 0px' }); // 12px: lifted far enough to touch the words
    io.observe(after);
    const ro = new ResizeObserver(align);
    ro.observe(q);
    unpin.current = () => { io.disconnect(); ro.disconnect(); };
  }, []);
  const discards = useRef(0);
  /** Secrets thrown away since this page opened. */
  const thrownAway = useRef<string[]>([]);
  const attempts = useRef(0);
  const done = useRef(false);
  // On the asker's own phone the two of them are together. That phone stays the asker's.
  const settle = () => { done.current = true; write(`ask-typed:${token}`, null); void dropDraft(token); if (!ask.asker) setMark('mine', token); };
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (slowTimer.current) clearTimeout(slowTimer.current); }, []);

  const rec = useRecorder({
    maxSeconds: MAX_ANSWER,
    onTake: (t) => {
      setTake(t);
      setNotice(t.cut ? words.cut : null);
      setSaid(words.recFinished);
      setMode('review');
      void keepDraft(token, askKey, t).then(setKept);
    },
    // Kept as it is spoken: even a phone that dies mid-sentence loses only seconds.
    onPart: (t) => { void keepDraft(token, askKey, t); },
    onProblem: (p: RecordProblem) => {
      if (p === 'empty') { void dropDraft(token); setNotice(words.empty); setMode('idle'); return; }
      setNotice(`${words[p]} ${p === 'failed' ? words.otherWindow : ''}`.trim());
      setMode('typing');
      setNoMic(true);
      setDenied(p === 'denied');
    },
  });

  // "Open in browser" carries the address bar, so the key has to be in it.
  useEffect(() => {
    if (noMic) window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#${askKey}`);
  }, [noMic, askKey]);

  // Typed words are kept too, sealed, a moment after each pause.
  const typedStore = `ask-typed:${token}`;
  useEffect(() => {
    const kept = read(typedStore);
    if (kept) openText(askKey, kept).then((t) => { setText((now) => now || t); setMode((m) => (m === 'idle' ? 'typing' : m)); }).catch(() => {});
  }, [typedStore, askKey]);
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => { sealText(askKey, text).then((v) => { if (!done.current) write(typedStore, v); }).catch(() => {}); }, 600);
    return () => clearTimeout(t);
  }, [text, typedStore, askKey]);

  // A recording made here before and never sent.
  useEffect(() => {
    let gone = false;
    void findDraft(token, askKey).then((d) => {
      if (gone || !d) return;
      setTake({ ...d, cut: false });
      setKept(true);
      setNotice(words.stillHere);
      setMode((m) => (m === 'idle' ? 'review' : m));
    });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, askKey]);

  // Each step puts focus on what to read or press next.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    root.current?.querySelector<HTMLElement>('[data-step-focus]')?.focus();
  }, [mode, redo, typeOpen]);

  const start = () => {
    setError(null);
    setNotice(null);
    window.dispatchEvent(new CustomEvent('voice:start')); // hushes the asker's voice, so it is not recorded
    setSaid(words.recStarted);
    if (!ask.asker) askStep(token, 'started');
    void rec.start();
  };

  /** Throws away the answer in hand, wherever it has got to. False when it was sent and confirmed: this tab is out of date. */
  const discard = (): boolean => {
    if (read(sentStore(token))) { window.location.reload(); return false; }
    discards.current++;
    const undo = drop(token);
    if (undo) thrownAway.current.push(undo);
    return true;
  };

  const send = async () => {
    const mine = ++attempts.current;
    const typed = mode === 'typing';
    let thrown = discards.current;
    setSending(true); setSlow(false); setError(null);
    if (slowTimer.current) clearTimeout(slowTimer.current);
    slowTimer.current = setTimeout(() => setSlow(true), SLOW_SEND_MS);
    try {
      // What this try holds, the wish for privacy included. If an earlier try
      // held something else, that one is thrown away first.
      const print = await hashOf(`${justUs}:${mode === 'typing' ? text.trim() : await bytesHash(take!.blob)}`);
      const tried = read(triedStore(token));
      if (tried && tried !== print) {
        // Sent and confirmed from another tab. That one stands.
        if (read(sentStore(token))) throw { response: { status: 409 } };
        discard();
        thrown = discards.current;
      }
      await withdraw(token);
      // One secret for every try of the same answer, kept before sending: if a
      // try got through and only its reply was lost, this phone still has it.
      const undo = read(undoStore(token)) || newAskKey();
      write(undoStore(token), undo);
      write(triedStore(token), print);
      // Encrypted on this device, before anything leaves it.
      const answer = mode === 'typing' ? { text: await sealText(askKey, text.trim()) } : await sealVoice(askKey, take!);
      const put = async () => askApi.publicAnswer(token, answer, { undoHash: await hashOf(undo), justUs, together: ask.asker });
      try { await put(); } catch (e) {
        // What stands in the way may be their own: thrown away while on its way, and only now arrived.
        if ((e as { response?: { status?: number } }).response?.status !== 409 || !thrownAway.current.length) throw e;
        await Promise.all(thrownAway.current.map((u) => takeBack(token, u)));
        await put();
      }
      if (thrown !== discards.current) {
        // Thrown away while it was on its way, and it arrived.
        await takeBack(token, undo).catch(() => write(dropStore(token), JSON.stringify([...dropped(token), undo])));
        return;
      }
      write(sentStore(token), '1');
      write(dropStore(token), null); // answered once: nothing thrown away can arrive now
      if (slowTimer.current) clearTimeout(slowTimer.current);
      settle();
      onDone(true, typed);
    } catch (e) {
      if (thrown !== discards.current) {
        // Its reply was lost, but it may have arrived. Still on the list if this fails too.
        await withdraw(token).catch(() => { /* the next visit */ });
        return;
      }
      const status = (e as { response?: { status?: number } }).response?.status;
      if (status === 409) {
        // Our own second try is told "success", so this really is somebody
        // else's answer. What was said here stays here until they decide.
        if (slowTimer.current) clearTimeout(slowTimer.current);
        setSlow(false); setSending(false); setBeaten(true);
        return;
      }
      if (mine !== attempts.current) return; // a newer try is still going
      if (slowTimer.current) clearTimeout(slowTimer.current);
      setSlow(false); setFailedOnce(true); setSending(false);
      setError(status === 413 ? words.tooLong : !navigator.onLine ? words.offline : words.notSentError);
    }
  };

  const busy = sending && !slow;
  const sendLabel = busy ? words.sending : slow || failedOnce ? words.sendAgain : say('send');
  const between = (
      <label className="qa-tick">
        <input type="checkbox" checked={justUs} disabled={busy} onChange={(e) => setJustUs(e.target.checked)} />
        <span>{words.justUs}{justUs && <span className="qa-quiet" style={{ display: 'block' }}>{say('justUsNote')}</span>}</span>
      </label>
  );
  const before = (
    <>
      {slow && <p role="alert" className="qa-warn">{words.slow}</p>}
      {error && <p role="alert" className="qa-warn">{error}</p>}
      {beaten && (
        <>
          <p role="alert" className="qa-warn">{words.someoneFirst}</p>
          <button type="button" className="qa-btn primary" onClick={() => onDone(false)}>{words.seeTheirs}</button>
        </>
      )}
    </>
  );
  const noticeLine = notice && <p role="alert" tabIndex={-1} data-step-focus className="qa-warn qa-focus">{notice}</p>;

  if (mode === 'decline') {
    return (
      <div ref={root} className="qa-stack qa-rise" style={{ paddingTop: '4vh' }}>
        <h1 tabIndex={-1} data-step-focus className="qa-focus qa-question">{words.declineTitle}</h1>
        <p style={{ marginBottom: 8 }}>{say('declineNote')}</p>
        {error && <p role="alert" className="qa-warn">{error}</p>}
        <button type="button" className="qa-btn primary" disabled={sending} onClick={async () => {
          setSending(true); setError(null);
          if (!discard()) return;
          try { await withdraw(token); await askApi.publicDecline(token); done.current = true; write(typedStore, null); void dropDraft(token); onDeclined(); } catch { setError(words.notSentError); setSending(false); }
        }}>{say('declineYes')}</button>
        <button type="button" className="qa-btn" onClick={onDeclined}>{words.declineNo}</button>
        <button type="button" className="qa-btn plain" onClick={() => { setError(null); setMode(take ? 'review' : canRecord() ? 'idle' : 'typing'); }}>{words.declineBack}</button>
      </div>
    );
  }

  return (
    <div ref={root}>
      <p dir="auto" className="qa-asked">{say(ask.child ? 'askedChild' : 'asked', { child: ask.child ?? '' })}</p>
      {/* Stays in view at every step, for anyone who cannot hear the voice. */}
      <h1 dir="auto" className="qa-question" style={{ margin: '6px 0 20px' }}>{ask.question}</h1>
      {ask.why && <p dir="auto" style={{ marginBottom: 24 }}>{ask.why}</p>}
      <p role="status" className="qa-sr">{said}</p>

      {rec.recording ? <Live rec={rec} maxSeconds={MAX_ANSWER} words={words} /> : mode === 'idle' ? (
        <>
          <div className="qa-stack">
            {noticeLine}
            {ask.outcome === 'declined' && <p>{words.saidNo}</p>}
            {ask.hasQuestionAudio && (
              <VoicePlayer items={[voiceAt(room, `q-${token}`, '/question', ask.questionAudioType, ask.questionLevels)]}
                small primary={!heardAsk} play={say('hearAsk')} halt={words.stop} {...playerWords(words)} onEnded={() => setHeardAsk(true)} onPaused={() => setHeardAsk(true)} onStuck={() => setHeardAsk(true)} />
            )}
            {ask.hasQuestionAudio && heardAsk && <p role="status">{words.yourTurn}</p>}
          </div>
          {/* Never off the first screen, however long the question or large the text. It is
              a child of the block that holds the question, so it can stay in view over it. */}
          <div ref={pin} className="qa-pin">
            <button type="button" className={`qa-btn big${ask.outcome !== 'declined' && (!ask.hasQuestionAudio || heardAsk) ? ' primary' : ''}`} data-step-focus={notice ? undefined : true} onClick={start}>{words.record}</button>
          </div>
          <div className="qa-stack">
            <p className="qa-quiet">{words.allowMic}</p>
            <p className="qa-quiet">{words.noAccount}</p>
            <button type="button" className="qa-btn plain" onClick={() => { setNotice(null); setMode('typing'); }}>{words.type}</button>
            <button type="button" className="qa-btn plain" onClick={() => setMode('decline')}>{words.notThisOne}</button>
            <p className="qa-quiet" style={{ borderTop: '1px solid var(--rule)', paddingTop: 20, marginTop: 8 }}>{say('whoHears')}</p>
          </div>
        </>
      ) : mode === 'review' && take ? (
        <div className="qa-stack">
          {noticeLine}
          {/* On its way: "not sent yet" is no longer true, and nothing that would undo it is offered. All three come back if it fails. */}
          {busy ? <p role="status">{say('sendingTo')}</p> : !notice && !error && <p tabIndex={-1} data-step-focus className="qa-focus">{say('notSent')}</p>}
          <VoicePlayer small disabled={busy} items={[takeItem(take)]} total={take.seconds} play={words.listenIt} halt={words.pause} {...playerWords(words)}
            save={beaten ? { name: ask.toName, label: words.save } : undefined} />
          {!beaten && between}
          {before}
          {!beaten && <button type="button" className={`qa-btn primary${busy ? ' busy' : ''}`} disabled={busy} onClick={send}>{sendLabel}</button>}
          {!(busy && !kept) && <p className="qa-quiet">{kept ? words.kept : words.keepOpen}</p>}
          {redo ? (
            <>
              <p style={{ marginTop: 16 }}>{words.againSure}</p>
              <button type="button" className="qa-btn" data-step-focus onClick={() => setRedo(false)}>{words.keepOne}</button>
              <button type="button" className="qa-btn" onClick={() => {
                // A slow try may still be on its way. It no longer speaks for them.
                if (!discard()) return;
                void withdraw(token).catch(() => { /* remembered, and tried again */ });
                if (slowTimer.current) clearTimeout(slowTimer.current);
                setSending(false); setSlow(false);
                setRedo(false); setTake(null); setKept(false); setNotice(null); setError(null); setFailedOnce(false);
                void dropDraft(token); setMode('idle');
              }}>{words.yesAgain}</button>
            </>
          ) : !busy && <button type="button" className="qa-btn plain" onClick={() => setRedo(true)}>{words.again}</button>}
        </div>
      ) : denied && !take && !beaten && !typeOpen && !text ? (
        // The microphone was refused: what happened, the way to try again, then the way round it.
        <div className="qa-stack">
          {noticeLine}
          <button type="button" className="qa-btn primary" style={{ marginTop: 8 }} onClick={start}>{words.micAgain}</button>
          <p className="qa-quiet">{/iPhone|iPad|iPod/.test(navigator.userAgent) ? words.deniedHelpIphone : /Android/.test(navigator.userAgent) ? words.deniedHelpAndroid : words.deniedHelpOther}</p>
          <button type="button" className="qa-btn" onClick={() => setTypeOpen(true)}>{words.typeInstead}</button>
          <button type="button" className="qa-btn plain" onClick={() => setMode('decline')}>{words.notThisOne}</button>
          <p className="qa-quiet">{say('whoHears')}</p>
        </div>
      ) : (
        <div className="qa-stack">
          {/* Typing after a refused microphone: the warning told them to tap a button that is no longer the next one. */}
          {!beaten && (denied && typeOpen ? <p style={{ color: 'var(--bone-dim)' }}>{say('typeHere')}</p> : noticeLine)}
          {/* Only under the sentence that explains it: this window cannot record, another browser can. */}
          {noMic && !denied && !beaten && notice && (
            <>
              <button type="button" className="qa-btn plain" onClick={async () => {
                try { await navigator.clipboard.writeText(askLink(token, askKey)); setLinkNote(words.linkCopied); } catch { setLinkNote(words.copyFailed); }
              }}>{words.copyLink}</button>
              {linkNote && <p role="status" className="qa-quiet">{linkNote}</p>}
              {linkNote === words.copyFailed && <input aria-label={words.copyLink} className="qa-field" readOnly value={askLink(token, askKey)} onFocus={(e) => e.currentTarget.select()} />}
            </>
          )}
          <div>
            <label htmlFor="ask-answer" className="qa-label">{words.yourAnswer}</label>
            <textarea id="ask-answer" dir="auto" className="qa-field" rows={5} maxLength={5000} value={text}
              readOnly={sending} onChange={(e) => setText(e.target.value)} style={{ resize: 'vertical' }} data-step-focus={notice && !typeOpen ? undefined : true} />
          </div>
          {!beaten && between}
          {before}
          {!beaten && <button type="button" className={`qa-btn primary${busy ? ' busy' : ''}`} disabled={busy || !text.trim()} onClick={send}>{sendLabel}</button>}
          {canRecord() && !beaten && (
            <button type="button" className="qa-btn" style={{ marginTop: 16 }} disabled={sending}
              onClick={() => (take ? setMode('review') : notice ? start() : setMode('idle'))}>{take ? words.stillHereBack : notice ? words.micAgain : words.ratherRecord}</button>
          )}
          <button type="button" className="qa-btn plain" onClick={() => setMode('decline')}>{words.notThisOne}</button>
          <p className="qa-quiet">{say('whoReads')}</p>
        </div>
      )}
    </div>
  );
}

/** She came here from the page she keeps (pages/HerPage.tsx). Its key is on this phone already. */
function Return({ words }: { words: Words }) {
  const [from] = useState(() => { try { return sessionStorage.getItem('from-page'); } catch { return null; } });
  return from ? <a className="qa-btn plain" style={{ marginTop: 16 }} href={`/p/${from}`}>{words.herReturn}</a> : null;
}

/** A plain ending: a line to read, and nothing that has to be done. */
function Ending({ title, lines, children }: { title: string; lines: string[]; children?: React.ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div className="qa-stack qa-rise" style={{ paddingTop: '5vh' }}>
      <h1 ref={heading} tabIndex={-1} className="qa-focus qa-question">{title}</h1>
      {lines.map((l) => <p key={l}>{l}</p>)}
      {children}
      <Return words={en} />
    </div>
  );
}

function TakeBack({ room, onGone }: { room: Room; onGone: () => void }) {
  const { token, words, say } = room;
  const [sure, setSure] = useState(false);
  const [failed, setFailed] = useState(false);
  const undo = read(undoStore(token));
  // Another phone, or its memory was cleared. Never hide the way out.
  if (!undo) return <p className="qa-quiet">{say('exitElsewhere')}</p>;
  if (!sure) return <button type="button" className="qa-btn plain" onClick={() => setSure(true)}>{words.takeBack}</button>;
  return (
    <div className="qa-stack">
      <p>{say('takeBackSure')}</p>
      <button type="button" className="qa-btn" autoFocus onClick={() => setSure(false)}>{words.takeBackNo}</button>
      <button type="button" className="qa-btn" onClick={async () => {
        setFailed(false);
        try {
          await takeBack(token, undo); // false: an earlier try did it, and only its reply was lost
          for (const store of [undoStore, triedStore, sentStore]) write(store(token), null);
          setMark('mine', token, false);
          onGone();
        } catch { setFailed(true); }
      }}>{words.takeBackYes}</button>
      {failed && <p role="alert" className="qa-warn">{words.takeBackFailed}</p>}
    </div>
  );
}

// ── answering back, for everyone ────────────────────────────────────────────

/** Voice first, typing beside it at the same size. */
function SayBack({ room, as, fromAsker, onSaid }: { room: Room; as: string | null; fromAsker: boolean; onSaid: (kind: 'voice' | 'text', name: string) => void }) {
  const { token, askKey, words } = room;
  const [name, setName] = useState(() => as ?? read(NAME_STORE));
  const [naming, setNaming] = useState(() => !(as ?? read(NAME_STORE)));
  const [typing, setTyping] = useState(() => !canRecord());
  const [take, setTake] = useState<Take | null>(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true); setError(null);
    try {
      const who = name.trim();
      await askApi.publicReply(token, await sealText(askKey, who),
        typing ? { body: await sealText(askKey, body.trim()) } : await sealVoice(askKey, take!), fromAsker);
      if (!as) write(NAME_STORE, who);
      onSaid(typing ? 'text' : 'voice', who);
    } catch { setError(words.replyFailed); setSending(false); }
  };

  return (
    <form onSubmit={send} className="qa-stack">
      {typing ? (
        <div>
          <label htmlFor="reply-body" className="qa-label">{words.yourReply}</label>
          <textarea id="reply-body" dir="auto" className="qa-field" style={{ resize: 'vertical' }} rows={3} value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} />
        </div>
      ) : <SayIt take={take} onTake={setTake} label={words.backVoice} maxSeconds={MAX_REPLY} words={words} />}
      {!take && canRecord() && (
        <button type="button" className="qa-btn" onClick={() => setTyping((v) => !v)}>{typing ? words.ratherRecord : words.typeReply}</button>
      )}
      {(typing || take) && (
        <>
          {as ? null : naming ? (
            <div>
              <label htmlFor="reply-name" className="qa-label">{words.yourName}</label>
              <input id="reply-name" dir="auto" className="qa-field" value={name} maxLength={60} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
            </div>
          ) : (
            <p className="qa-quiet" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 12px' }}>
              <span>{fill(words.fromYou, { name })}</span>
              <button type="button" className="qa-btn plain" onClick={() => setNaming(true)}>{words.changeName}</button>
            </p>
          )}
          {sending && <ProgressHair />}
          {error && <p role="alert" className="qa-warn">{error}</p>}
          <button type="submit" className="qa-btn primary" disabled={sending || !name.trim() || (typing ? !body.trim() : !take)}>
            {sending ? words.sending : words.sendReply}
          </button>
        </>
      )}
    </form>
  );
}

/** What was said back, newest last. A voice shows its ripples; words are set as words. */
function Said({ room, replies }: { room: Room; replies: Reply[] }) {
  const { words } = room;
  return (
    <div className="qa-stack" style={{ gap: 28 }}>
      {replies.map((r) => r.hasAudio ? (
        <VoicePlayer key={r.id} small items={[voiceAt(room, r.id, `/reply/${r.id}`, r.audioType, r.levels)]}
          play={fill(words.hearName, { name: r.name })} halt={words.pause} save={{ name: r.name, label: words.save }} {...playerWords(words)} />
      ) : (
        <p key={r.id} dir="auto">{r.name && <span style={{ color: 'var(--bone-dim)' }}>{r.name}: </span>}{r.body}</p>
      ))}
    </div>
  );
}

// ── the person asked, coming back ───────────────────────────────────────────

function Mine({ room, onChanged, onGone, onNotMe }: { room: Room; onChanged: () => void; onGone: () => void; onNotMe: () => void }) {
  const { token, ask, words, say } = room;
  const [answering, setAnswering] = useState(false);
  const [sent, setSent] = useState(false);
  // Everything here has now been on her screen, her own reply included: her page need not announce it.
  useEffect(() => { sawReplies(token, ask.replies[ask.replies.length - 1]?.id); }, [token, ask.replies]);
  const last = [...ask.replies].reverse().find((r) => r.name && r.name !== ask.toName);
  return (
    <article>
      <h1 dir="auto" className="qa-question qa-rise">{say('hello')} {last ? fill(words.someoneSaid, { name: last.name }) : ''}</h1>
      <div style={{ marginTop: 28 }}>
        {ask.replies.length ? <Said room={room} replies={ask.replies} /> : <p>{words.nobodyYet}</p>}
      </div>
      {ask.replies.length > 0 && (
        <div style={{ marginTop: 28 }}>
          {sent ? <p role="status">{say('replySentFrom')}</p>
            : answering ? <SayBack room={room} as={ask.toName} fromAsker={false} onSaid={() => { setSent(true); setAnswering(false); onChanged(); }} />
              : <button type="button" className="qa-btn primary" onClick={() => setAnswering(true)}>{words.sayBackShort}</button>}
        </div>
      )}
      <section className="qa-section qa-stack">
        <h2 className="qa-h2">{words.myAnswer}</h2>
        <p dir="auto" className="qa-quiet">{ask.question}</p>
        {ask.hasAudio && (
          <VoicePlayer items={[voiceAt(room, `a-${token}`, '', ask.audioType, ask.levels)]} play={words.hearMine} halt={words.pause} save={{ name: ask.toName, label: words.save }} {...playerWords(words)} />
        )}
        {ask.answerText && <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{ask.answerText}</p>}
        <TakeBack room={room} onGone={onGone} />
      </section>
      <button type="button" className="qa-btn plain" style={{ marginTop: 24 }} onClick={onNotMe}>{say('notThem')}</button>
      <div><Return words={words} /></div>
    </article>
  );
}

// ── the family, and the asker ───────────────────────────────────────────────

function Answered({ room, onChanged, onMine }: { room: Room; onChanged: () => void; onMine: () => void }) {
  const { token, askKey, ask, words, say } = room;
  const { asker } = ask;
  // Nothing here may invite an answer from someone who has died. The asker's phone knows; any other
  // phone is told only that this one is closed.
  const died = ask.closed === 2 || (asker && personOf(ask.toName).rest === 'died');
  // What comes next waits until the answer has been heard once. A later visit does not wait.
  const [heardBefore] = useState(() => !ask.hasAudio || marked('heard', token));
  const [heard, setHeard] = useState(heardBefore);
  const [said, setSaid] = useState<{ kind: 'voice' | 'text'; name: string } | null>(null);
  const [hard, setHard] = useState(() => marked('hard', token) || ask.closed === 1);
  const isAuthenticated = useAuthStore((st) => st.isAuthenticated);
  const link = askLink(token, askKey);
  // The marker only chooses which page greets them. It opens nothing by itself.
  const tell = useShare(link.replace('#', '?r=1#'), words);
  const [told, setTold] = useState(false);
  const spread = useShare(link, words);

  const markHeard = () => { setHeard(true); setMark('heard', token); };
  useEffect(() => { if (!ask.hasAudio) setMark('heard', token); }, [ask.hasAudio, token]);

  return (
    <article>
      <header className="qa-rise">
        <h1>
          <span dir="auto" className="qa-name" style={{ display: 'block' }}>{ask.toName}</span>
          <span style={{ display: 'block', fontFamily: 'var(--serif)', fontSize: 22, lineHeight: 1.4, color: 'var(--bone-dim)', marginTop: 6 }}>{words.answered}</span>
        </h1>
        <p dir="auto" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.4rem, 5.6vw, 1.9rem)', lineHeight: 1.22, marginTop: 16, textWrap: 'balance' }}>{ask.question}</p>
        {!asker && (
          <p className="qa-quiet" style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 14px' }}>
            <span>{say('askedBy')}</span>
            <button type="button" className="qa-btn plain" onClick={onMine}>{say('iAmThem')}</button>
          </p>
        )}
      </header>

      <div className="qa-rise" style={{ marginTop: 20, animationDelay: '360ms' }}>
        {ask.hasAudio && (
          <VoicePlayer items={[{ ...voiceAt(room, `a-${token}`, '', ask.audioType, ask.levels), water: token }]} primary={!heard} play={words.listen} halt={words.pause} save={{ name: `${ask.toName} ${ask.question}`, label: words.save }} {...playerWords(words)} onEnded={markHeard} onPaused={() => setHeard(true)} onStuck={() => setHeard(true)} />
        )}
        {!heard && <button type="button" className="qa-btn plain" onClick={() => setHeard(true)}>{words.goOn}</button>}
        {heard && asker && ask.hasAudio && !savedCode() && <p className="qa-quiet">{words.saveNow}</p>}
        {ask.transcript && <p dir="auto" style={{ marginTop: 24, whiteSpace: 'pre-wrap' }}>{ask.transcript}</p>}
        {ask.answerText && <p dir="auto" style={{ whiteSpace: 'pre-wrap', fontSize: 21, lineHeight: 1.7 }}>{ask.answerText}</p>}
      </div>

      {ask.replies.length > 0 && <section className="qa-section"><Said room={room} replies={ask.replies} /></section>}

      {heard && (
        <div className="qa-rise">
          {!died && <section className="qa-section qa-stack">
            {told ? <p role="status">{words.told}</p> : said ? (
              // They have no account and we have no way to reach them. Only a message from family can.
              <>
                <p role="status">{say('replyKept')}</p>
                <button type="button" className="qa-btn primary" onClick={() => { setMark('unsent', token, false); void tell.share(say(said.kind === 'voice' ? 'tellVoice' : 'tellText', { name: said.name })); }}>{say('tellThem')}</button>
                <button type="button" className="qa-btn plain" onClick={() => { setMark('unsent', token, false); setTold(true); }}>{words.toldThem}</button>
                {tell.note}
              </>
            ) : (
              <>
                <h2 dir="auto" className="qa-h2">{say('sayBack')}</h2>
                <SayBack room={room} as={asker ? ask.fromName : null} fromAsker={asker} onSaid={(kind, name) => { setSaid({ kind, name }); if (asker) setMark('unsent', token); onChanged(); }} />
              </>
            )}
          </section>}

          {asker && !died && <Next ask={ask} hard={hard} ready={Boolean(said) || heardBefore} onHard={() => {
            setHard(true); setMark('hard', token);
            // The other phones stop suggesting more too. If this does not get through, the next visit to /ask sends it.
            void askApi.list().then(({ data }) => { const a = data.asks.find((x) => x.token === token); return a && setClosed([a], 1); }).catch(() => {});
          }} />}

          <section className="qa-section qa-stack">
            {ask.justUs ? <p>{say('askedJustUs')}</p> : (
              <button type="button" className="qa-btn" onClick={() => spread.share(say(ask.hasAudio ? 'shareText' : 'shareWritten', { question: ask.question }))}>{words.share}</button>
            )}
            {spread.note}
            {/* Not after something private, something hard, or a death. */}
            {!asker && !ask.justUs && !ask.closed && (
              <>
                <p style={{ marginTop: 24 }}>{words.whoElse}</p>
                {isAuthenticated ? <Link to="/ask/new" className="qa-btn" onClick={() => setOrigin(token)}>{words.askThem}</Link> : (
                  // A full page load on purpose: captureRef() reads ?ref= at boot, which
                  // is how a signup that started on this page gets counted.
                  // Someone who came by a printed code (?ref=book) is counted as that, not as 'answer'.
                  <a href={`/signup?redirect=%2Fask%2Fnew&ref=${new URLSearchParams(window.location.search).get('ref') === 'book' ? 'book' : 'answer'}`} className="qa-btn" onClick={() => setOrigin(token)}>{words.askThem}</a>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </article>
  );
}

/**
 * One question to ask next, about the same person. Only after answering back,
 * or on a later visit: straight after listening it would feel like not being
 * heard. This device cannot know a hard answer from an easy one, so the asker
 * can say, and then nothing is suggested.
 */
function Next({ ask, hard, ready, onHard }: { ask: OpenAsk; hard: boolean; ready: boolean; onHard: () => void }) {
  if (hard) {
    return (
      <section className="qa-section qa-stack">
        <p>There is no need to ask anything more. “Thank you for telling me” is enough, or a call when you are ready.</p>
      </section>
    );
  }
  if (!ready) return <section className="qa-section"><button type="button" className="qa-btn plain" onClick={onHard}>This was a hard one to hear</button></section>;
  const next = nextQuestion(ask.question);
  return (
    <section className="qa-section qa-stack">
      <h2 className="qa-h2">When you are ready, you could ask</h2>
      <p dir="auto" style={{ fontSize: 21 }}>{next}</p>
      <Link to="/ask/new" className="qa-btn" onClick={() => {
        try { sessionStorage.setItem('hl-first-ask', JSON.stringify({ toName: ask.toName, question: next })); } catch { /* they can type it */ }
      }}>Ask {ask.toName} this</Link>
      <button type="button" className="qa-btn plain" onClick={onHard}>Not after this one</button>
    </section>
  );
}

export function AskAnswer() {
  const { token } = useParams<{ token: string }>();
  const queryClient = useQueryClient();
  const words: Words = en;
  const [end, setEnd] = useState<'sent' | 'declined' | 'gone' | null>(null);
  // A typed answer is read, not heard: the thanks says which.
  const [sentTyped, setSentTyped] = useState(false);
  // Sent back to hear a reply (?r=1): greet them by name even on a phone that forgot them.
  const [params] = useSearchParams();
  const [mine, setMine] = useState(() => marked('mine', token!) || params.get('r') === '1');
  // Read once: the fragment is the key, and it never goes to the server.
  // A reload finds it in this tab's session storage.
  const [askKey] = useState(() => {
    const fromLink = window.location.hash.slice(1);
    if (isAskKey(fromLink)) return fromLink;
    try { return sessionStorage.getItem(`ask-key:${token}`) ?? ''; } catch { return ''; }
  });
  const hasKey = isAskKey(askKey);
  // Then take it out of the address bar, so it is not kept in browser history
  // (which browsers sync to their makers).
  useEffect(() => {
    if (!hasKey || !window.location.hash || !canRecord()) return; // cannot record: "open in browser" needs it
    try { sessionStorage.setItem(`ask-key:${token}`, askKey); } catch { /* private mode: a reload will need the link again */ }
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [hasKey, askKey, token]);

  // The link tapped again in this same tab changes only the part after the #.
  useEffect(() => {
    if (hasKey) return;
    const tapped = () => { if (isAskKey(window.location.hash.slice(1))) window.location.reload(); };
    window.addEventListener('hashchange', tapped);
    return () => window.removeEventListener('hashchange', tapped);
  }, [hasKey]);

  const { data, isLoading, isError, error, refetch } = useQuery<OpenAsk>({
    queryKey: ['ask', token],
    queryFn: async () => {
      await withdraw(token!).catch(() => { /* still no signal */ });
      const { data: s } = await askApi.publicGet(token!);
      if (!s.answeredAt) write(sentStore(token!), null);
      // Signed in, and it is their own question on a new phone: take the key back in.
      let asker = isMyAsk(askKey);
      if (!asker && getAuthToken()) {
        const own = await askApi.list().then((r) => r.data.asks.find((a) => a.token === token), () => null);
        if (own) { await openText(askKey, own.question); rememberAskKey(own.id, askKey); asker = true; }
      }
      if (!asker && !s.answeredAt) askStep(token!, 'opened');
      const open = (v: string | null) => (v ? openText(askKey, v) : null);
      const shape = async (v: string | null) => (v ? decodeShape(await openText(askKey, v).catch(() => null)) : null);
      return {
        asker, why: await open(s.why ?? null),
        question: await openText(askKey, s.question), toName: await openText(askKey, s.toName), fromName: s.fromName,
        answeredAt: s.answeredAt, answerText: await open(s.answerText),
        hasAudio: s.hasAudio, audioType: s.audioType, transcript: await open(s.transcript), levels: await shape(s.shape),
        hasQuestionAudio: s.hasQuestionAudio, questionAudioType: s.questionAudioType, questionLevels: await shape(s.questionShape),
        outcome: s.outcome, justUs: s.justUs,
        closed: s.closed ?? 0, child: await open(s.forName ?? null),
        // Anyone with the link can add a reply. A broken one must not hide the answer.
        replies: await Promise.all(s.replies.map(async (r) => {
          try {
            return { id: r.id, name: await openText(askKey, r.name), body: await open(r.body), hasAudio: r.hasAudio, audioType: r.audioType, levels: await shape(r.shape) };
          } catch { return { id: r.id, name: '', body: words.badReply, hasAudio: false, audioType: null, levels: null }; }
        })),
      };
    },
    enabled: Boolean(token) && hasKey,
    retry: false,
    // A refetch as the signal returns must never disturb someone mid-answer.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['ask', token] });
  const room = useMemo<Room | null>(() => data ? {
    token: token!, askKey, ask: data, words,
    say: (k, extra) => fill(words[k], { from: data.fromName, to: data.toName, ...extra }),
  } : null, [data, token, askKey, words]);
  // Paper for everyone but the person who asked (voice.css .qa-paper). No water
  // behind it (ClothBackdrop listens), and the browser's own bar matches.
  const paper = data ? !data.asker : opensOnPaper();
  useLayoutEffect(() => {
    const root = document.documentElement;
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    root.toggleAttribute('data-paper', paper);
    metas.forEach((m) => { m.content = paper ? '#f4ecdc' : '#f7b3c8'; });
    window.dispatchEvent(new Event('hl:paper'));
    return () => {
      root.removeAttribute('data-paper');
      metas.forEach((m) => { m.content = '#070d14'; });
      window.dispatchEvent(new Event('hl:paper'));
    };
  }, [paper]);

  return (
    <ClothShell noTopbar={paper} className={paper ? 'qa-paper' : undefined} sleeve={paper ? undefined : room ? sleeveOf(room.ask.toName) : 'white'}
      topbarLeft={room?.ask.asker ? <Link to="/ask" className="qa-back">People</Link> : undefined}>
      <Helmet>
        {/* The title stays generic: titles reach browser history and sync. */}
        <title>{words.pageTitle} — Heirloom</title>
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      {/* In the shell's own scroller, below its topbar: no second offset, so
          the record button is on the first screen of a small phone. */}
      <div className="qa qa-page">
        {/* A link that cannot be opened reads where a question would, at a question's size. */}
        {!hasKey ? <h1 className="qa-question qa-lone">{words.noKey}</h1>
          : isLoading ? (
            <div className="qa-lone">
              <ProgressHair />
              <p style={{ marginTop: 16 }}>{words.opening}</p>
            </div>
          ) : !room && isError && (error as { response?: { status?: number } })?.response?.status !== 404 ? (
            // Not a dead link: no signal, or the server is busy. Say so, and let them try again.
            <div className="qa-lone">
              <h1 role="alert" className="qa-question">{words.noSignalOpen}</h1>
              <button type="button" className="qa-btn primary" style={{ marginTop: 24 }} onClick={() => refetch()}>{words.tryAgain}</button>
            </div>
          ) : !room ? (
            <div className="qa-lone">
              <h1 className="qa-question">{words.dead}</h1>
              <p style={{ marginTop: 16 }}>{words.deadNext}</p>
            </div>
          )
            : end === 'sent' ? (
              <Ending title={room.say(sentTyped ? 'thanksRead' : 'thanks')} lines={[words.thanksKept, room.say('thanksBack')]}>
                <p className="qa-quiet">{words.close}</p>
                <TakeBack room={room} onGone={() => { setMine(false); setEnd('gone'); refresh(); }} />
                {room.ask.asker && <Link to="/ask" className="qa-btn plain">Your people</Link>}
              </Ending>
            ) : end === 'declined' ? <Ending title={words.declineTitle} lines={[words.declined, words.close]} />
              : end === 'gone' ? <Ending title={words.takenBack} lines={[words.takenBackNote]} />
                : !room.ask.answeredAt ? (
                  <Answerer room={room} onDeclined={() => setEnd('declined')} onDone={(ours, typed) => { setMine(ours); setSentTyped(Boolean(typed)); setEnd(ours ? 'sent' : null); refresh(); }} />
                ) : mine && !room.ask.asker ? <Mine room={room} onNotMe={() => { setMark('mine', token!, false); setMine(false); }} onChanged={refresh} onGone={() => { setMine(false); setEnd('gone'); refresh(); }} />
                  : <Answered room={room} onChanged={refresh} onMine={() => { setMark('mine', token!); setMine(true); }} />}
        {paper && <footer className="qa-foot"><HLogo size="md" /></footer>}
      </div>
    </ClothShell>
  );
}
