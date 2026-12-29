import { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi } from '../services/api';
import { askLink, isAskKey, openBytes, openText, sealBytes, sealText } from '../lib/askCrypto';
import { useAuthStore } from '../stores/authStore';

/**
 * AskAnswer — /q/:token#key, the one link of the Ask loop (docs/ASK_LOOP_SPEC.md).
 *
 * Before an answer: the question and one way to answer it, by voice or text,
 * with no account. After: the answer, the family's replies, and a way to ask
 * a question of your own.
 *
 * End-to-end encrypted. The key is the part of the link after the #, which
 * the browser keeps to itself. Everything is decrypted here and encrypted
 * here; the server only ever holds what it cannot read.
 *
 * The reader arrives cold from a chat message and is often 70 to 85, alone,
 * on a phone. So this page breaks from the house voice on purpose: plain
 * words, body text at 18px or larger, sentence-case serif buttons 60px tall,
 * one filled button per step, and a recording that survives a lost signal, a
 * locked screen and a refused microphone.
 */

// Long enough for a story, short enough to stay well under the 10 MB upload cap.
const MAX_SECONDS = 8 * 60;
const SLOW_SEND_MS = 60_000;
const NAME_STORE = 'heirloom-reply-name';

interface OpenAsk {
  question: string;
  toName: string;
  fromName: string;
  answeredAt: string | null;
  answerText: string | null;
  hasAudio: boolean;
  transcript: string | null;
  audioType: string | null;
  replies: { name: string; body: string }[];
}

// Page-local on purpose: these controls are larger and plainer than the house
// `.hl-btn`, and only this page should carry them.
const CSS = `
.qa { font-family: var(--serif); color: var(--bone); font-size: 19px; line-height: 1.55; }
.qa ::selection { background: var(--warm); color: var(--ink); }
.qa p { margin: 0; }
.qa-quiet { font-size: 18px; color: var(--bone-dim); }
.qa-warn { font-size: 19px; color: var(--warm); }
.qa-time { font-size: 18px; color: var(--bone-dim); font-variant-numeric: tabular-nums; }
.qa-btn {
  display: flex; align-items: center; justify-content: center; width: 100%;
  min-height: 60px; padding: 12px 20px; box-sizing: border-box;
  font-family: var(--serif); font-size: 20px; font-weight: 600; line-height: 1.25;
  letter-spacing: 0; text-transform: none; text-align: center; text-decoration: none;
  color: var(--bone); background: transparent; border: 2px solid var(--bone); border-radius: 0;
  cursor: pointer; touch-action: manipulation;
  transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease),
    border-color var(--dur-fast) var(--ease), transform var(--dur-fast) var(--ease);
}
.loom .qa a.qa-btn { color: var(--bone) !important; }
.qa-btn.primary { background: var(--warm); border-color: var(--warm); color: var(--ink); }
.qa-btn:active { transform: scale(0.98); }
.qa-btn:focus-visible, .qa-focus:focus-visible { outline: 3px solid var(--bone); outline-offset: 3px; }
.qa-focus:focus { outline: none; }
.qa-btn:disabled { background: transparent; border-color: var(--bone-faint); color: var(--bone-faint); cursor: not-allowed; }
.qa-btn.plain { width: auto; min-height: 56px; padding: 0; border: 0; justify-content: flex-start;
  font-size: 18px; font-weight: 400; text-decoration: underline; text-underline-offset: 4px; }
@media (hover: hover) and (pointer: fine) {
  .qa-btn:not(:disabled):not(.primary):hover { border-color: var(--warm); color: var(--warm); }
  .qa-btn.primary:not(:disabled):hover { background: var(--warm-bright); border-color: var(--warm-bright); }
}
.loom .qa .qa-field {
  display: block; width: 100%; box-sizing: border-box; min-height: 56px; padding: 12px 14px !important;
  font-size: 19px !important; line-height: 1.55; color: var(--bone) !important;
  background: transparent !important; border: 2px solid var(--bone-dim) !important; caret-color: var(--warm);
}
.loom .qa .qa-field:focus, .loom .qa .qa-field:focus-visible { border-color: var(--warm) !important; box-shadow: 0 0 0 2px var(--warm) !important; }
.qa-label { display: block; font-size: 18px; color: var(--bone-dim); margin-bottom: 8px; }
.qa-level { height: 6px; background: var(--rule); overflow: hidden; }
.qa-level > div { height: 100%; background: var(--warm); transform-origin: left center; transform: scaleX(0.03); }
.qa-mark { display: none; width: 12px; height: 12px; background: var(--warm); margin-right: 12px; }
.qa-rise { animation: hl-rise 720ms var(--ease) both; }
.qa-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .qa-rise { animation: none; }
  .qa-btn { transition: none; }
  .qa-level, .qa-level-note { display: none; }
  .qa-mark { display: inline-block; }
}
`;

const display: React.CSSProperties = { fontFamily: 'var(--font-display)', fontWeight: 400, color: 'var(--bone)', textWrap: 'balance' };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';

const CANNOT_RECORD = "This window cannot record. Tap the three dots or the share button and choose 'Open in Chrome' or 'Open in Safari'. Or type your answer here.";
const MIC_OFF = "The microphone is switched off for this page. Tap the lock or 'aA' beside the address at the top, allow the microphone, then try again. Or type your answer instead.";
const NO_MIC = 'No microphone was found on this phone. You can type your answer instead.';
const STOPPED_EARLY = 'The recording stopped by itself. What you said up to then is saved. Listen to it, then send it or record again.';

/** A single bar that grows with the voice: proof the phone can hear them. */
function Level({ stream }: { stream: MediaStream }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    void ctx.resume().catch(() => { /* stays flat; the clock still runs */ });
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    let raf = 0;
    let shown = 0;
    const draw = () => {
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
      const level = Math.min(1, (peak / 128) * 2.5); // speech rarely peaks past 40%
      shown = level > shown ? level : shown * 0.92;
      if (bar.current) bar.current.style.transform = `scaleX(${(0.03 + shown * 0.97).toFixed(3)})`;
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(raf); void ctx.close().catch(() => {}); };
  }, [stream]);
  return (
    <>
      <div className="qa-level" aria-hidden="true"><div ref={bar} data-testid="level" /></div>
      <p className="qa-quiet qa-level-note" style={{ marginTop: 8 }}>The line moves when your phone hears you.</p>
    </>
  );
}

/** One large button in place of the browser's audio player, with a time readout. */
function ListenButton({ src, play, halt, rewind, total, primary, focusFirst, onEnded }: {
  src: string; play: string; halt: string;
  /** Stop goes back to the start; Pause holds its place. */
  rewind?: boolean;
  /** Length in seconds when we know it: a fresh recording often reports none. */
  total?: number;
  primary?: boolean; focusFirst?: boolean; onEnded?: () => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(total ?? 0);
  const [failed, setFailed] = useState(false);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) {
      a.pause();
      if (rewind) { a.currentTime = 0; setAt(0); }
    } else {
      a.play().catch(() => setFailed(true));
    }
  };

  return (
    <div>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration); }}
        onEnded={() => { setPlaying(false); setAt(0); onEnded?.(); }}
        onError={() => setFailed(true)}
      />
      <button type="button" className={`qa-btn${primary ? ' primary' : ''}`} onClick={toggle} {...(focusFirst ? { 'data-step-focus': true } : {})}>
        {playing ? halt : play}
      </button>
      {failed ? (
        <p role="alert" className="qa-warn" style={{ marginTop: 10 }}>This phone cannot play the recording.</p>
      ) : (
        <p className="qa-time" style={{ marginTop: 10 }}>
          {clock(at)}{length >= 1 ? ` of ${clock(length)}` : ''}
        </p>
      )}
    </div>
  );
}

function Answerer({ token, askKey, ask, onDone }: { token: string; askKey: string; ask: OpenAsk; onDone: (mine: boolean) => void }) {
  const [mode, setMode] = useState<'idle' | 'recording' | 'review' | 'typing'>(() => (canRecord() ? 'idle' : 'typing'));
  const [seconds, setSeconds] = useState(0);
  const [live, setLive] = useState<MediaStream | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [slow, setSlow] = useState(false);
  const [failedOnce, setFailedOnce] = useState(false);
  const [redo, setRedo] = useState(false);
  // What went wrong with recording, shown above the next step's controls.
  const [notice, setNotice] = useState<string | null>(() => (canRecord() ? null : CANNOT_RECORD));
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState(''); // spoken once to screen readers; the clock is not

  const root = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const wake = useRef<WakeLockSentinel | null>(null);
  const endNote = useRef<string | null>(null);
  const attempts = useRef(0);
  const slowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTick = () => { if (tick.current) clearInterval(tick.current); tick.current = null; };
  const requestWake = () => {
    // Keeps the screen on while they talk: a phone that locks stops the microphone.
    navigator.wakeLock?.request('screen').then((w) => { wake.current = w; }).catch(() => { /* not allowed: carry on */ });
  };
  const releaseWake = () => { wake.current?.release().catch(() => {}); wake.current = null; };
  /** Ends the take. Whatever was said so far goes to the review step. */
  const stop = (why?: string) => {
    if (why) endNote.current = why;
    stopTick();
    const rec = recorder.current;
    if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* already stopping */ } }
  };

  useEffect(() => () => {
    stopTick();
    releaseWake();
    if (slowTimer.current) clearTimeout(slowTimer.current);
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  // A hidden page (screen lock, a phone call, another app) loses the
  // microphone on most phones. Stop cleanly so the take is kept, not lost.
  useEffect(() => {
    if (mode !== 'recording') return;
    const onVisibility = () => { if (document.hidden) stop(STOPPED_EARLY); else requestWake(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Each step puts focus on what to read or press next.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    root.current?.querySelector<HTMLElement>('[data-step-focus]')?.focus();
  }, [mode, redo]);

  const start = async () => {
    setError(null);
    setNotice(null);
    endNote.current = null;
    if (!canRecord()) { setNotice(CANNOT_RECORD); setMode('typing'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // AAC in MP4 first: it is the one format every phone and both apps can play.
      const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onerror = () => stop(STOPPED_EARLY);
      rec.onstop = () => {
        stopTick();
        releaseWake();
        stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
        setLive(null);
        const made = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
        if (made.size === 0) {
          setNotice('Nothing was recorded that time. Please try once more, or type your answer.');
          setMode('idle');
          return;
        }
        setBlob(made);
        setPreviewUrl(URL.createObjectURL(made));
        setNotice(endNote.current);
        setSaid('Recording finished');
        setMode('review');
      };
      // The microphone was taken away (a call, headphones pulled out).
      stream.getAudioTracks().forEach((t) => { t.onended = () => stop(STOPPED_EARLY); });
      recorder.current = rec;
      // A slice each second, so an interruption costs a second and not the take.
      rec.start(1000);
      requestWake();
      setLive(stream);
      setSeconds(0);
      setSaid('Recording started');
      setMode('recording');
      // From the wall clock, not a count of ticks: phones slow timers down.
      const began = Date.now();
      tick.current = setInterval(() => {
        const s = Math.floor((Date.now() - began) / 1000);
        setSeconds(Math.min(s, MAX_SECONDS));
        if (s >= MAX_SECONDS - 60) setSaid('One minute left');
        if (s >= MAX_SECONDS) stop();
      }, 1000);
    } catch (e) {
      const name = (e as { name?: string }).name;
      setNotice(
        name === 'NotAllowedError' || name === 'SecurityError' ? MIC_OFF
          : name === 'NotFoundError' || name === 'OverconstrainedError' ? NO_MIC
            : 'The microphone could not be started. Please try again, or type your answer instead.',
      );
      setMode('typing');
    }
  };

  const send = async () => {
    const mine = ++attempts.current;
    setSending(true);
    setSlow(false);
    setError(null);
    if (slowTimer.current) clearTimeout(slowTimer.current);
    slowTimer.current = setTimeout(() => setSlow(true), SLOW_SEND_MS);
    try {
      // Encrypted on this device, before anything leaves it.
      if (mode === 'typing') {
        await askApi.publicAnswerText(token, await sealText(askKey, text.trim()));
      } else if (blob) {
        await askApi.publicAnswerAudio(token, await sealBytes(askKey, await blob.arrayBuffer()), blob.type);
      }
      if (slowTimer.current) clearTimeout(slowTimer.current);
      onDone(true);
    } catch (e) {
      const status = (e as { response?: { status?: number } }).response?.status;
      if (status === 409) {
        if (slowTimer.current) clearTimeout(slowTimer.current);
        // Already answered. After a second try of ours, the first one is what
        // got through, so it is ours; on a first try, somebody else was first.
        // ponytail: a guess by attempt count; give each send an id if two
        // people answering the same link at once ever really happens.
        return onDone(mine > 1);
      }
      if (mine !== attempts.current) return; // a newer try is still going
      if (slowTimer.current) clearTimeout(slowTimer.current);
      setSlow(false);
      setFailedOnce(true);
      setError(
        status === 413 ? 'That recording is too long to send. Please record a shorter one.'
          : !navigator.onLine ? 'Your phone has no signal right now. Your answer is safe here. Keep this page open, and when the signal is back, tap the button again.'
            : 'It did not send. Your answer is safe here. Please check your connection and try again.',
      );
      setSending(false);
    }
  };

  const sendLabel = sending && !slow ? 'Sending…' : slow || failedOnce ? 'Try sending again' : `Send to ${ask.fromName}`;
  const sendStatus = (
    <>
      {sending && <div style={{ marginTop: 16 }}><ProgressHair /></div>}
      {slow && (
        <p role="alert" className="qa-warn" style={{ marginTop: 16 }}>
          This is taking longer than it should. Your answer is safe on this phone. You can try sending again.
        </p>
      )}
      {error && <p role="alert" className="qa-warn" style={{ marginTop: 16 }}>{error}</p>}
    </>
  );
  const noticeLine = notice && (
    <p role="alert" tabIndex={-1} data-step-focus className="qa-warn qa-focus" style={{ marginBottom: 20 }}>{notice}</p>
  );

  return (
    <div ref={root}>
      <p className="qa-quiet">
        {ask.fromName} sent you this through Heirloom, a private place for family stories.
      </p>
      <p style={{ marginTop: 16 }}>{ask.fromName} asked you:</p>
      <h1 style={{ ...display, fontSize: 'clamp(1.75rem, 7vw, 2.6rem)', lineHeight: 1.15, margin: '6px 0 24px' }}>
        {ask.question}
      </h1>
      <p role="status" className="qa-sr">{said}</p>

      {mode === 'idle' && (
        <>
          {noticeLine}
          <button type="button" className="qa-btn primary" data-step-focus onClick={start}>Record my answer</button>
          <p className="qa-quiet" style={{ marginTop: 12 }}>Your phone will ask to use the microphone. Tap Allow.</p>
          <p className="qa-quiet" style={{ marginTop: 20 }}>
            Then just talk, the way you would on the phone. Only your family can hear it.
          </p>
          <button type="button" className="qa-btn" style={{ marginTop: 24 }} onClick={() => { setNotice(null); setMode('typing'); }}>
            I would rather type
          </button>
        </>
      )}

      {mode === 'recording' && (
        <>
          <p tabIndex={-1} data-step-focus className="qa-focus" style={{ fontSize: 26, fontVariantNumeric: 'tabular-nums', display: 'flex', alignItems: 'center' }}>
            <span className="qa-mark" aria-hidden="true" />
            <span>Recording</span>
            <span style={{ marginLeft: 'auto' }}>{clock(seconds)}</span>
          </p>
          <div style={{ marginTop: 12 }}>{live && <Level stream={live} />}</div>
          {seconds >= MAX_SECONDS - 60 && (
            <p className="qa-warn" style={{ marginTop: 16 }}>
              One minute left. Finish what you are saying, then tap the button.
            </p>
          )}
          <button type="button" className="qa-btn primary" style={{ marginTop: 24 }} onClick={() => stop()}>I am finished</button>
        </>
      )}

      {mode === 'review' && previewUrl && (
        <>
          {noticeLine}
          <p className="qa-quiet" style={{ marginBottom: 16 }}>Listen back if you like, then send it.</p>
          <ListenButton src={previewUrl} play="Listen to it" halt="Stop" rewind total={seconds} />
          {sendStatus}
          <button type="button" className="qa-btn primary" style={{ marginTop: 20 }} {...(notice || redo ? {} : { 'data-step-focus': true })} disabled={sending && !slow} onClick={send}>
            {sendLabel}
          </button>
          <div style={{ marginTop: 40 }}>
            {redo ? (
              <>
                <p style={{ marginBottom: 16 }}>Record again? This recording will be thrown away.</p>
                <button type="button" className="qa-btn" data-step-focus onClick={() => setRedo(false)}>Keep this one</button>
                <button
                  type="button"
                  className="qa-btn"
                  style={{ marginTop: 16 }}
                  onClick={() => { setRedo(false); setBlob(null); setPreviewUrl(null); setNotice(null); setError(null); setFailedOnce(false); setMode('idle'); }}
                >
                  Yes, record again
                </button>
              </>
            ) : (
              <button type="button" className="qa-btn" disabled={sending && !slow} onClick={() => setRedo(true)}>Record it again</button>
            )}
          </div>
        </>
      )}

      {mode === 'typing' && (
        <>
          {noticeLine}
          <label htmlFor="ask-answer" className="qa-label">Your answer</label>
          <textarea
            id="ask-answer"
            className="qa-field"
            rows={5}
            maxLength={5000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            style={{ resize: 'vertical' }}
            {...(notice ? {} : { 'data-step-focus': true })}
          />
          {sendStatus}
          <button type="button" className="qa-btn primary" style={{ marginTop: 20 }} disabled={(sending && !slow) || !text.trim()} onClick={send}>
            {sendLabel}
          </button>
          {canRecord() && (
            <button type="button" className="qa-btn" style={{ marginTop: 40 }} disabled={sending && !slow} onClick={() => (notice ? start() : setMode('idle'))}>
              {notice ? 'Try the microphone again' : 'I would rather record'}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Fetches the sealed recording, opens it here, and plays it from memory. */
function Recording({ token, askKey, type, onHeard }: { token: string; askKey: string; type: string | null; onHeard: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let made: string | null = null;
    let gone = false;
    askApi.publicAudio(token)
      .then((r) => openBytes(askKey, r.data))
      .then((plain) => {
        if (gone) return;
        made = URL.createObjectURL(new Blob([plain], { type: type || 'audio/webm' }));
        setUrl(made);
      })
      .catch(() => { if (!gone) { setFailed(true); onHeard(); } });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, askKey, type]);

  if (failed) return <p role="alert" className="qa-warn">The recording could not be opened. Go back to the message and tap the link again.</p>;
  if (!url) return <div><ProgressHair /><p className="qa-quiet" style={{ marginTop: 12 }}>Getting the recording…</p></div>;
  return <ListenButton src={url} play="Listen" halt="Pause" primary onEnded={onHeard} />;
}

const readName = () => { try { return localStorage.getItem(NAME_STORE) ?? ''; } catch { return ''; } };

/** What a family member sees when they open an answered link. */
function Answered({ token, askKey, ask, onReplied }: { token: string; askKey: string; ask: OpenAsk; onReplied: () => void }) {
  const heardKey = `ask-heard:${token}`;
  // The reply waits until the answer has been heard once. A second visit does not wait.
  const [heard, setHeard] = useState(() => {
    if (!ask.hasAudio) return true;
    try { return localStorage.getItem(heardKey) === '1'; } catch { return false; }
  });
  const [name, setName] = useState(readName);
  const [askName, setAskName] = useState(() => !readName());
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState<'copied' | 'manual' | null>(null);
  const isAuthenticated = useAuthStore((st) => st.isAuthenticated);

  const markHeard = () => {
    setHeard(true);
    try { localStorage.setItem(heardKey, '1'); } catch { /* private mode */ }
  };

  const reply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    setSent(false);
    try {
      await askApi.publicReply(token, {
        name: await sealText(askKey, name.trim()),
        body: await sealText(askKey, body.trim()),
      });
      try { localStorage.setItem(NAME_STORE, name.trim()); } catch { /* private mode */ }
      setAskName(false);
      setBody('');
      setSent(true);
      onReplied();
    } catch {
      setError('Your reply did not send. Please check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  // The whole link, key included, goes only to this phone's own share sheet
  // or clipboard. It is never sent to our server.
  const link = askLink(token, askKey);
  const shareWords = `${ask.toName} answered: "${ask.question}" Tap to listen.`;
  const share = async () => {
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ text: shareWords, url: link }); return; } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') return; // they closed the sheet
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareWords} ${link}`);
      setShared('copied');
    } catch {
      setShared('manual');
    }
  };

  return (
    <article>
      <header className="qa-rise">
        <h1 style={{ ...display, margin: 0 }}>
          <span style={{ display: 'block', fontSize: 'clamp(2.75rem, 13vw, 4.5rem)', lineHeight: 1.04, letterSpacing: '-0.02em' }}>{ask.toName}</span>
          <span style={{ display: 'block', fontFamily: 'var(--serif)', fontSize: 22, lineHeight: 1.4, color: 'var(--bone-dim)', marginTop: 8 }}>answered</span>
        </h1>
        <p style={{ ...display, fontSize: 'clamp(1.5rem, 6vw, 2rem)', lineHeight: 1.2, marginTop: 20 }}>{ask.question}</p>
        <p className="qa-quiet" style={{ marginTop: 10 }}>{ask.fromName} asked.</p>
      </header>

      <div className="qa-rise" style={{ marginTop: 32, animationDelay: '360ms' }}>
        {ask.hasAudio && <Recording token={token} askKey={askKey} type={ask.audioType} onHeard={markHeard} />}
        {ask.transcript && <p style={{ marginTop: 24, whiteSpace: 'pre-wrap' }}>{ask.transcript}</p>}
        {ask.answerText && <p style={{ whiteSpace: 'pre-wrap', fontSize: 20, lineHeight: 1.7 }}>{ask.answerText}</p>}
      </div>

      {ask.replies.length > 0 && (
        <section aria-label="What the family said" style={{ borderTop: '1px solid var(--rule)', marginTop: 40, paddingTop: 28 }}>
          {ask.replies.map((r, i) => (
            <p key={i} style={{ marginBottom: 18 }}>
              <span style={{ color: 'var(--bone-dim)' }}>{r.name}: </span>{r.body}
            </p>
          ))}
        </section>
      )}

      {heard && (
        <div className="qa-rise" style={{ borderTop: '1px solid var(--rule)', marginTop: 40, paddingTop: 28 }}>
          <form onSubmit={reply}>
            {askName ? (
              <>
                <label htmlFor="reply-name" className="qa-label">Your name</label>
                <input id="reply-name" className="qa-field" style={{ marginBottom: 20 }} value={name} maxLength={60} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
              </>
            ) : (
              <p className="qa-quiet" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 12px' }}>
                <span>From {name}.</span>
                <button type="button" className="qa-btn plain" onClick={() => setAskName(true)}>Change the name</button>
              </p>
            )}
            <label htmlFor="reply-body" className="qa-label">Say something back to {ask.toName}</label>
            <textarea id="reply-body" className="qa-field" style={{ resize: 'vertical' }} rows={3} value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} />
            <button type="submit" className="qa-btn primary" style={{ marginTop: 20 }} disabled={sending || !name.trim() || !body.trim()}>
              {sending ? 'Sending…' : 'Send my reply'}
            </button>
            {sent && <p role="status" className="qa-quiet" style={{ marginTop: 12 }}>Your reply was added. {ask.toName} will see it on this same link.</p>}
            {error && <p role="alert" className="qa-warn" style={{ marginTop: 12 }}>{error}</p>}
          </form>

          <button type="button" className="qa-btn" style={{ marginTop: 40 }} onClick={share}>Let the family hear this</button>
          {shared === 'copied' && <p role="status" className="qa-quiet" style={{ marginTop: 12 }}>Copied. Paste it into a message to your family.</p>}
          {shared === 'manual' && (
            <div role="status" style={{ marginTop: 12 }}>
              <label htmlFor="share-link" className="qa-label">Copying did not work on this phone. Press and hold the link below, then choose Copy.</label>
              <input id="share-link" className="qa-field" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
            </div>
          )}

          <p className="qa-quiet" style={{ marginTop: 48 }}>Who in your family has a story you have never heard?</p>
          {isAuthenticated ? (
            <Link to="/ask" className="qa-btn" style={{ marginTop: 16 }}>Ask them a question</Link>
          ) : (
            // A full page load on purpose: captureRef() reads ?ref= at boot, which
            // is how a signup that started on this page gets counted.
            <a href="/signup?redirect=%2Fask&ref=ask" className="qa-btn" style={{ marginTop: 16 }}>Ask them a question</a>
          )}
        </div>
      )}
    </article>
  );
}

/** What the relative sees the moment their answer is sent. Nothing to fill in. */
function Thanks({ fromName }: { fromName: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div role="status" className="qa-rise" style={{ paddingTop: '6vh' }}>
      <h1 ref={heading} tabIndex={-1} className="qa-focus" style={{ ...display, fontSize: 'clamp(2rem, 9vw, 3rem)', lineHeight: 1.12, margin: 0 }}>
        Thank you. {fromName} will hear this.
      </h1>
      <p style={{ marginTop: 24, fontSize: 20 }}>Open this same message again later to see what the family says.</p>
      <p className="qa-quiet" style={{ marginTop: 16 }}>You can close this page now.</p>
    </div>
  );
}

export function AskAnswer() {
  const { token } = useParams<{ token: string }>();
  const queryClient = useQueryClient();
  const [justSent, setJustSent] = useState(false);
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
    if (!hasKey || !window.location.hash) return;
    try { sessionStorage.setItem(`ask-key:${token}`, askKey); } catch { /* private mode: a reload will need the link again */ }
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [hasKey, askKey, token]);

  const { data, isLoading, isError, error, refetch } = useQuery<OpenAsk>({
    queryKey: ['ask', token],
    queryFn: async () => {
      const { data: s } = await askApi.publicGet(token!);
      return {
        question: await openText(askKey, s.question),
        toName: await openText(askKey, s.toName),
        fromName: s.fromName,
        answeredAt: s.answeredAt,
        answerText: s.answerText ? await openText(askKey, s.answerText) : null,
        hasAudio: s.hasAudio,
        transcript: s.transcript ? await openText(askKey, s.transcript) : null,
        audioType: s.audioType,
        replies: await Promise.all(s.replies.map(async (r) => ({
          name: await openText(askKey, r.name),
          body: await openText(askKey, r.body),
        }))),
      };
    },
    enabled: Boolean(token) && hasKey,
    retry: false,
    // A refetch as the signal returns must never disturb someone mid-answer.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['ask', token] });
  const lone: React.CSSProperties = { paddingTop: '16vh', textAlign: 'center', fontSize: 20 };

  return (
    <ClothShell topbarCenter={<HLogo size={22} />}>
      <Helmet>
        {/* The title stays generic: titles reach browser history and sync. */}
        <title>A question from your family — Heirloom</title>
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <style>{CSS}</style>
      {/* In the shell's own scroller, below its topbar: no second offset, so
          the record button is on the first screen of a small phone. */}
      <div
        className="qa"
        style={{
          maxWidth: '40rem',
          margin: '0 auto',
          padding: 'clamp(16px, 4vw, 40px) max(var(--page-pad-x), env(safe-area-inset-right, 0px)) calc(40px + env(safe-area-inset-bottom, 0px)) max(var(--page-pad-x), env(safe-area-inset-left, 0px))',
        }}
      >
        {!hasKey ? (
          <p style={lone}>
            To open this question, go back to the message and tap the link again.
          </p>
        ) : isLoading ? (
          <div style={{ paddingTop: '16vh' }}>
            <ProgressHair />
            <p style={{ marginTop: 16, fontSize: 20 }}>Opening your question…</p>
          </div>
        ) : !data && isError && (error as { response?: { status?: number } })?.response?.status !== 404 ? (
          // Not a dead link: no signal, or the server is busy. Say so, and let them try again.
          <div style={lone}>
            <p role="alert">The question could not be opened. Please check your connection.</p>
            <button type="button" className="qa-btn primary" style={{ marginTop: 24 }} onClick={() => refetch()}>Try again</button>
          </div>
        ) : !data ? (
          <p style={lone}>
            This link no longer works. Ask the person who sent it for a new one.
          </p>
        ) : justSent ? (
          <Thanks fromName={data.fromName} />
        ) : data.answeredAt ? (
          <Answered token={token!} askKey={askKey} ask={data} onReplied={refresh} />
        ) : (
          <Answerer token={token!} askKey={askKey} ask={data} onDone={(mine) => { setJustSent(mine); refresh(); }} />
        )}
      </div>
    </ClothShell>
  );
}
