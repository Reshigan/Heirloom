import { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi } from '../services/api';
import { isAskKey, openBytes, openText, sealBytes, sealText } from '../lib/askCrypto';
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
 * The reader arrives cold from a chat message and is often elderly, so this
 * page breaks from the house voice on purpose: plain words, body text at 18px
 * or larger, every control at least 48px tall.
 */

// Long enough for a story, short enough to stay well under the 10 MB upload cap.
const MAX_SECONDS = 8 * 60;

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

const prose: React.CSSProperties = {
  fontFamily: 'var(--serif)',
  fontSize: 19,
  lineHeight: 1.65,
  color: 'var(--bone)',
};
const quiet: React.CSSProperties = { ...prose, fontSize: 18, color: 'var(--bone-dim)' };
const big: React.CSSProperties = { minHeight: 56, fontSize: 13, width: '100%' };
const field: React.CSSProperties = { fontSize: 18, minHeight: 48 };

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Answerer({ token, askKey, ask, onDone }: { token: string; askKey: string; ask: OpenAsk; onDone: (mine: boolean) => void }) {
  const [mode, setMode] = useState<'idle' | 'recording' | 'review' | 'typing'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTick = () => { if (tick.current) clearInterval(tick.current); tick.current = null; };
  const stop = () => { stopTick(); if (recorder.current?.state !== 'inactive') recorder.current?.stop(); };

  useEffect(() => () => { stopTick(); recorder.current?.stream.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // AAC in MP4 first: it is the one format every phone and both apps can play.
      const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
        .find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const made = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
        setBlob(made);
        setPreviewUrl(URL.createObjectURL(made));
        setMode('review');
      };
      recorder.current = rec;
      rec.start();
      setSeconds(0);
      setMode('recording');
      tick.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS) stop();
          return s + 1;
        });
      }, 1000);
    } catch {
      setError('We could not use the microphone. You can type your answer instead.');
      setMode('typing');
    }
  };

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      // Encrypted on this device, before anything leaves it.
      if (mode === 'typing') {
        await askApi.publicAnswerText(token, await sealText(askKey, text.trim()));
      } else if (blob) {
        await askApi.publicAnswerAudio(token, await sealBytes(askKey, await blob.arrayBuffer()), blob.type);
      }
      onDone(true);
    } catch (e) {
      const status = (e as { response?: { status?: number } }).response?.status;
      if (status === 409) return onDone(false); // someone answered first — show that answer, without thanks
      setError(status === 413
        ? 'That recording is too long to send. Please record a shorter one.'
        : 'It did not send. Please check your connection and try again.');
      setSending(false);
    }
  };

  return (
    <div>
      <p style={quiet}>{ask.fromName} asked you:</p>
      <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, fontSize: 'clamp(1.9rem, 6vw, 2.8rem)', lineHeight: 1.15, color: 'var(--bone)', margin: '0.75rem 0 2.5rem' }}>
        {ask.question}
      </h1>

      {mode === 'idle' && (
        <>
          <button type="button" className="hl-btn" style={big} onClick={start}>Record my answer</button>
          <p style={{ ...quiet, marginTop: 20 }}>
            Just talk, the way you would on the phone. Only people your family shares this link with can hear it.
          </p>
          <button type="button" className="hl-btn text" style={{ minHeight: 48, marginTop: 8 }} onClick={() => setMode('typing')}>
            I would rather type
          </button>
        </>
      )}

      {mode === 'recording' && (
        <>
          <p role="status" style={{ ...prose, fontSize: 22 }}>Recording… {clock(seconds)}</p>
          <button type="button" className="hl-btn" style={{ ...big, marginTop: 20 }} onClick={stop}>I am finished</button>
        </>
      )}

      {mode === 'review' && previewUrl && (
        <>
          <p style={quiet}>Listen back if you like, then send it.</p>
          <audio controls src={previewUrl} style={{ width: '100%', margin: '16px 0 24px', colorScheme: 'dark' }} />
          <button type="button" className="hl-btn" style={big} disabled={sending} onClick={send}>
            {sending ? 'Sending…' : `Send to ${ask.fromName}`}
          </button>
          <button type="button" className="hl-btn text" style={{ minHeight: 48, marginTop: 8 }} disabled={sending} onClick={() => { setBlob(null); setPreviewUrl(null); setMode('idle'); }}>
            Record it again
          </button>
        </>
      )}

      {mode === 'typing' && (
        <>
          <label htmlFor="ask-answer" style={quiet}>Your answer</label>
          <textarea
            id="ask-answer"
            className="hl-input"
            rows={7}
            maxLength={5000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            style={{ ...field, lineHeight: 1.6, margin: '8px 0 24px', resize: 'vertical' }}
          />
          <button type="button" className="hl-btn" style={big} disabled={sending || !text.trim()} onClick={send}>
            {sending ? 'Sending…' : `Send to ${ask.fromName}`}
          </button>
          <button type="button" className="hl-btn text" style={{ minHeight: 48, marginTop: 8 }} disabled={sending} onClick={() => setMode('idle')}>
            I would rather record
          </button>
        </>
      )}

      {sending && <div style={{ marginTop: 16 }}><ProgressHair /></div>}
      {error && <p role="alert" style={{ ...quiet, color: 'var(--warm)', marginTop: 20 }}>{error}</p>}
    </div>
  );
}

/** Fetches the sealed recording, opens it here, and plays it from memory. */
function Recording({ token, askKey, type }: { token: string; askKey: string; type: string | null }) {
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
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [token, askKey, type]);

  if (failed) return <p role="alert" style={quiet}>The recording could not be opened. Please try the link again.</p>;
  if (!url) return <ProgressHair />;
  return (
    <audio controls src={url} style={{ width: '100%', colorScheme: 'dark' }}>
      Your browser cannot play this recording.
    </audio>
  );
}

function Answered({ token, askKey, ask, justSent, onReplied }: { token: string; askKey: string; ask: OpenAsk; justSent: boolean; onReplied: () => void }) {
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAuthenticated = useAuthStore((st) => st.isAuthenticated);

  const reply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      await askApi.publicReply(token, {
        name: await sealText(askKey, name.trim()),
        body: await sealText(askKey, body.trim()),
      });
      setBody('');
      onReplied();
    } catch {
      setError('Your reply did not send. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <article>
      {justSent && (
        <p role="status" style={{ ...prose, color: 'var(--warm)', marginBottom: 32 }}>
          Thank you. Your answer is on its way to {ask.fromName}.
        </p>
      )}
      <p style={quiet}>{ask.fromName} asked {ask.toName}:</p>
      <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, fontSize: 'clamp(1.7rem, 5vw, 2.4rem)', lineHeight: 1.2, color: 'var(--bone)', margin: '0.75rem 0 2rem' }}>
        {ask.question}
      </h1>

      {ask.hasAudio && <Recording token={token} askKey={askKey} type={ask.audioType} />}
      {ask.transcript && <p style={{ ...prose, marginTop: 24, whiteSpace: 'pre-wrap' }}>{ask.transcript}</p>}
      {ask.answerText && <div style={{ ...prose, whiteSpace: 'pre-wrap' }}>{ask.answerText}</div>}
      <p style={{ ...quiet, fontStyle: 'italic', marginTop: 16 }}>{ask.toName}</p>

      <hr style={{ border: 0, borderTop: '1px solid var(--rule)', margin: '3rem 0 2rem' }} />

      {ask.replies.map((r, i) => (
        <p key={i} style={{ ...prose, marginBottom: 20 }}>
          <span style={{ color: 'var(--bone-dim)' }}>{r.name}: </span>{r.body}
        </p>
      ))}

      <form onSubmit={reply} style={{ marginTop: 24 }}>
        <label htmlFor="reply-name" style={quiet}>Your name</label>
        <input id="reply-name" className="hl-input" style={{ ...field, marginBottom: 20 }} value={name} maxLength={60} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        <label htmlFor="reply-body" style={quiet}>Say something back to {ask.toName}</label>
        <textarea id="reply-body" className="hl-input" style={{ ...field, lineHeight: 1.6, marginBottom: 24, resize: 'vertical' }} rows={3} value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} />
        <button type="submit" className="hl-btn" style={big} disabled={sending || !name.trim() || !body.trim()}>
          {sending ? 'Sending…' : 'Send reply'}
        </button>
        {error && <p role="alert" style={{ ...quiet, color: 'var(--warm)', marginTop: 16 }}>{error}</p>}
      </form>

      <hr style={{ border: 0, borderTop: '1px solid var(--rule)', margin: '3rem 0 2rem' }} />
      <p style={quiet}>Who in your family has a story you have never heard?</p>
      {isAuthenticated ? (
        <Link to="/ask" className="hl-btn" style={{ ...big, marginTop: 16 }}>Ask them a question</Link>
      ) : (
        // A full page load on purpose: captureRef() reads ?ref= at boot, which
        // is how a signup that started on this page gets counted.
        <a href="/signup?redirect=%2Fask&ref=ask" className="hl-btn" style={{ ...big, marginTop: 16 }}>Ask them a question</a>
      )}
    </article>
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
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['ask', token] });

  return (
    <ClothShell topbarCenter={<HLogo size={22} />}>
      <Helmet>
        {/* The title stays generic: titles reach browser history and sync. */}
        <title>A question from your family — Heirloom</title>
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <div
        style={{
          position: 'absolute',
          top: 'calc(56px + env(safe-area-inset-top, 0px))',
          bottom: 0,
          left: 0,
          right: 0,
          overflowY: 'auto',
          padding: 'var(--page-pad-top) var(--page-pad-x) var(--page-clear)',
          maxWidth: '40rem',
          margin: '0 auto',
        }}
      >
        {!hasKey ? (
          <p style={{ ...quiet, paddingTop: '30vh', textAlign: 'center' }}>
            This link is incomplete, so the question cannot be opened. Ask the person who sent it to send the whole link again.
          </p>
        ) : isLoading ? (
          <div style={{ paddingTop: '40vh' }}><ProgressHair /></div>
        ) : !data && isError && (error as { response?: { status?: number } })?.response?.status !== 404 ? (
          // Not a dead link: no signal, or the server is busy. Say so, and let them try again.
          <div style={{ paddingTop: '30vh', textAlign: 'center' }}>
            <p role="alert" style={quiet}>The question could not be loaded. Please check your connection.</p>
            <button type="button" className="hl-btn" style={{ marginTop: 24 }} onClick={() => refetch()}>Try again</button>
          </div>
        ) : !data ? (
          <p style={{ ...quiet, paddingTop: '30vh', textAlign: 'center' }}>
            This link no longer works. Ask the person who sent it for a new one.
          </p>
        ) : data.answeredAt ? (
          <Answered token={token!} askKey={askKey} ask={data} justSent={justSent} onReplied={refresh} />
        ) : (
          <Answerer token={token!} askKey={askKey} ask={data} onDone={(mine) => { setJustSent(mine); refresh(); }} />
        )}
      </div>
    </ClothShell>
  );
}
