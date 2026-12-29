import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { enableWebPush, notificationPermission, webPushEnabled } from '../lib/webPush';
import { askApi, threadsApi } from '../services/api';
import { askKeyFor, askLink, forgetAskKey, newAskKey, openText, rememberAskKey, sealText } from '../lib/askCrypto';

/**
 * Ask — /ask, the member side of the Ask loop (docs/ASK_LOOP_SPEC.md).
 *
 * Write one question, name the relative, get a link to send them. The link is
 * the whole mechanism, so the share step is the page's main event: the system
 * share sheet where there is one, WhatsApp and copy everywhere.
 *
 * End-to-end encrypted. Each ask gets a key made here. It goes into the link
 * and into this device's storage, and nowhere else, so the list below can only
 * open the asks this device made.
 */

interface MyAsk {
  id: string;
  /** null when this device does not hold the key for the ask. */
  url: string | null;
  question: string | null;
  toName: string | null;
  answeredAt: string | null;
  createdAt: string;
  replies: number;
}

const prose: React.CSSProperties = { fontFamily: 'var(--serif)', fontSize: 18, lineHeight: 1.6, color: 'var(--bone)' };
const quiet: React.CSSProperties = { ...prose, fontSize: 16, color: 'var(--bone-dim)' };
const field: React.CSSProperties = { fontSize: 18, minHeight: 48 };

// The worker's timestamps are UTC without a zone mark.
const day = (stamp: string) =>
  new Date(stamp.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(stamp) ? '' : 'Z'))
    .toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

const shareText = (a: { toName: string; question: string }) =>
  `${a.toName}, I have a question for you: "${a.question}" Tap the link and just talk. I would love to hear your answer.`;

function ShareRow({ ask }: { ask: { url: string; toName: string; question: string } }) {
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState(false);
  const text = shareText(ask);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text} ${ask.url}`);
      setCopied(true);
    } catch {
      setByHand(true); // clipboard refused: show the link to copy by hand
    }
  };

  return (
    <>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      {/* The app scheme, never wa.me: a web address would carry the link's key
          to WhatsApp's server whenever the app is not installed. Phones only. */}
      {/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && (
        <a className="hl-btn" href={`whatsapp://send?text=${encodeURIComponent(`${text} ${ask.url}`)}`}>
          Send on WhatsApp
        </a>
      )}
      {typeof navigator.share === 'function' && (
        <button type="button" className="hl-btn ghost" onClick={() => navigator.share({ text, url: ask.url }).catch(() => { /* cancelled */ })}>
          Share another way
        </button>
      )}
      <button type="button" className="hl-btn ghost" onClick={copy}>
        {copied ? 'Copied' : 'Copy the link'}
      </button>
    </div>
    {byHand && (
      <div role="status" style={{ marginTop: 12 }}>
        <label htmlFor={`link-${ask.url.slice(-8)}`} style={quiet}>Copying did not work here. Select the link below and copy it yourself.</label>
        <input id={`link-${ask.url.slice(-8)}`} className="hl-input" style={field} readOnly value={ask.url} onFocus={(e) => e.currentTarget.select()} />
      </div>
    )}
    </>
  );
}

/** Offers a browser notice, where the browser can give one. Mail is sent either way. */
function TellMe({ name }: { name: string }) {
  const [state, setState] = useState<'offer' | 'busy' | 'on' | 'no'>(
    () => (notificationPermission() === 'denied' ? 'no' : 'offer'));
  if (!webPushEnabled() || state === 'no') return null;
  if (state === 'on') return <p role="status" style={quiet}>This device will tell you when {name} answers.</p>;
  return (
    <button
      type="button" className="hl-btn ghost" style={{ minHeight: 48, marginTop: 8 }} disabled={state === 'busy'}
      onClick={async () => {
        setState('busy');
        setState((await enableWebPush().catch(() => false)) ? 'on' : 'no');
      }}
    >
      Notify me when {name} answers
    </button>
  );
}

export function Ask() {
  const queryClient = useQueryClient();
  // ?q= lets a social post or the weekly question deep-link straight into a
  // ready-to-send ask (marketing/SOCIAL_STRATEGY.md).
  const [params] = useSearchParams();
  const [toName, setToName] = useState('');
  const [question, setQuestion] = useState(() => (params.get('q') ?? '').slice(0, 300));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ url: string; toName: string; question: string } | null>(null);

  // The home page's first-ask prompt hands over a name and a question, once.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('hl-first-ask');
      if (!raw) return;
      sessionStorage.removeItem('hl-first-ask');
      const first = JSON.parse(raw) as { toName?: unknown; question?: unknown };
      if (typeof first.toName === 'string') setToName(first.toName.slice(0, 60));
      if (typeof first.question === 'string') setQuestion(first.question.slice(0, 300));
    } catch { /* unreadable: start empty */ }
  }, []);

  const { data: asks, isLoading } = useQuery<MyAsk[]>({
    queryKey: ['asks'],
    queryFn: async () => {
      const { data } = await askApi.list();
      return Promise.all(data.asks.map(async (a): Promise<MyAsk> => {
        const base = { id: a.id, answeredAt: a.answeredAt, createdAt: a.createdAt, replies: a.replies };
        const key = askKeyFor(a.id);
        if (!key) return { ...base, url: null, question: null, toName: null };
        try {
          return {
            ...base,
            url: askLink(a.token, key),
            question: await openText(key, a.question),
            toName: await openText(key, a.toName),
          };
        } catch {
          return { ...base, url: null, question: null, toName: null };
        }
      }));
    },
  });
  const people = [...new Set((asks ?? []).map((a) => a.toName).filter((n): n is string => !!n))].slice(0, 6);
  const answered = (asks ?? []).filter((a) => a.answeredAt).length;
  const { data: prompts } = useQuery({
    queryKey: ['ask-prompts'],
    queryFn: () => threadsApi.starterPrompts({ audience: 'parent' }).then((r) => r.data.prompts.slice(0, 4)),
    staleTime: Infinity,
  });

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const plain = { question: question.trim(), toName: toName.trim() };
      const key = newAskKey();
      const { data } = await askApi.create({
        question: await sealText(key, plain.question),
        toName: await sealText(key, plain.toName),
      });
      rememberAskKey(data.ask.id, key);
      setFresh({ url: askLink(data.ask.token, key), ...plain });
      setQuestion('');
      queryClient.invalidateQueries({ queryKey: ['asks'] });
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } }).response?.data?.error
        ?? 'That did not save. Please try again.');
    } finally {
      setSending(false);
    }
  };

  // Two taps, inline: the first arms the button, the second removes.
  const [arming, setArming] = useState<string | null>(null);
  const revoke = async (id: string) => {
    if (arming !== id) { setArming(id); return; }
    setArming(null);
    try {
      await askApi.revoke(id);
      forgetAskKey(id);
    } catch { /* the refetch below shows the truth */ }
    queryClient.invalidateQueries({ queryKey: ['asks'] });
  };

  return (
    <ClothShell
      topbarLeft={<Link to="/loom" className="hl-btn text" style={{ minHeight: 44 }}>← back</Link>}
      topbarCenter={<HLogo size={22} />}
    >
      <Helmet><title>Ask a question — Heirloom</title></Helmet>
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
        <h1 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, fontSize: 'clamp(1.9rem, 6vw, 2.8rem)', lineHeight: 1.15, color: 'var(--bone)', margin: '0 0 0.75rem' }}>
          Ask someone a question
        </h1>
        <p style={{ ...quiet, marginBottom: 32 }}>
          They get a link, tap it, and talk. No account, nothing to install. The question and the
          answer are encrypted on your devices. Only people with the link can open them, and we cannot.
        </p>

        {fresh ? (
          <section aria-live="polite">
            <p style={{ ...prose, marginBottom: 20 }}>Your question for {fresh.toName} is ready. Send them the link:</p>
            <ShareRow ask={fresh} />
            <p style={{ ...quiet, marginTop: 20 }}>
              We will tell you here when {fresh.toName} answers.
            </p>
            <TellMe name={fresh.toName} />
            <button type="button" className="hl-btn text" style={{ minHeight: 48, marginTop: 8 }} onClick={() => setFresh(null)}>
              Ask another question
            </button>
          </section>
        ) : (
          <form onSubmit={create}>
            <label htmlFor="ask-to" style={quiet}>Who are you asking?</label>
            <input id="ask-to" className="hl-input" style={{ ...field, marginBottom: people.length ? 8 : 24 }} placeholder="Mom, Grandpa Joe, Aunt Lindiwe" value={toName} maxLength={60} onChange={(e) => setToName(e.target.value)} />
            {people.length > 0 && (
              // People asked before, from this device's own decrypted list: one
              // tap to ask them again is what makes a weekly habit possible.
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
                {people.map((name) => (
                  <button key={name} type="button" className="hl-btn ghost" style={{ textTransform: 'none', letterSpacing: 0, fontFamily: 'var(--serif)', fontSize: 16 }} aria-pressed={toName === name} onClick={() => setToName(name)}>
                    {name}
                  </button>
                ))}
              </div>
            )}

            <label htmlFor="ask-q" style={quiet}>Your question</label>
            <textarea id="ask-q" className="hl-input" style={{ ...field, lineHeight: 1.5, marginBottom: 16, resize: 'vertical' }} rows={3} value={question} maxLength={300} onChange={(e) => setQuestion(e.target.value)} />

            {!question && prompts?.length ? (
              <div style={{ marginBottom: 24 }}>
                <p style={{ ...quiet, marginBottom: 4 }}>Or start with one of these:</p>
                {prompts.map((p) => (
                  <button key={p.id} type="button" className="hl-btn text" style={{ display: 'block', textAlign: 'left', minHeight: 44, padding: '8px 0', textTransform: 'none', letterSpacing: 0, fontFamily: 'var(--serif)', fontSize: 16, fontWeight: 400 }} onClick={() => setQuestion(p.prompt_text)}>
                    {p.prompt_text}
                  </button>
                ))}
              </div>
            ) : null}

            <button type="submit" className="hl-btn" style={{ minHeight: 52, width: '100%' }} disabled={sending || !toName.trim() || !question.trim()}>
              {sending ? 'Saving…' : 'Get the link'}
            </button>
            {error && <p role="alert" style={{ ...quiet, color: 'var(--warm)', marginTop: 16 }}>{error}</p>}
          </form>
        )}

        <hr style={{ border: 0, borderTop: '1px solid var(--rule)', margin: '3rem 0 2rem' }} />

        {isLoading ? <ProgressHair /> : asks?.length ? (
          <section>
            <h2 style={{ ...prose, fontSize: 20, margin: '0 0 16px' }}>Your questions</h2>
            {answered > 0 && (
              <p style={{ ...quiet, marginBottom: 24 }}>
                {answered} {answered === 1 ? 'answer' : 'answers'} so far.{' '}
                <Link to="/ask/book" style={{ color: 'var(--warm)' }}>Make them into a book to print or keep</Link>. It is free.
              </p>
            )}
            {asks.map((a) => (
              <div key={a.id} style={{ borderLeft: `3px solid ${a.answeredAt ? 'var(--warm)' : 'var(--rule)'}`, paddingLeft: 16, marginBottom: 28 }}>
                {a.url && a.question && a.toName ? (
                  <>
                    <p style={{ ...prose, margin: 0 }}>{a.question}</p>
                    <p style={{ ...quiet, margin: '4px 0 10px' }}>
                      {a.answeredAt
                        ? `${a.toName} answered${a.replies ? ` · ${a.replies} ${a.replies === 1 ? 'reply' : 'replies'}` : ''}`
                        : `Sent ${day(a.createdAt)}. Waiting for ${a.toName}.`}
                    </p>
                    {a.answeredAt
                      ? <a className="hl-btn" href={a.url}>Listen</a>
                      : <ShareRow ask={{ url: a.url, question: a.question, toName: a.toName }} />}
                  </>
                ) : (
                  <>
                    <p style={{ ...prose, margin: 0 }}>
                      A question you asked on {day(a.createdAt)}
                      {a.answeredAt ? ' has been answered.' : ' is waiting for an answer.'}
                    </p>
                    <p style={{ ...quiet, margin: '4px 0 10px' }}>
                      You asked this on another phone. Open it there.
                    </p>
                  </>
                )}
                {arming === a.id ? (
                  <div style={{ marginTop: 12 }}>
                    <p style={{ ...quiet, margin: '0 0 4px' }}>Remove this question? The link stops working and any recording is deleted.</p>
                    <button type="button" className="hl-btn text" style={{ minHeight: 44, marginRight: 28 }} onClick={() => revoke(a.id)}>Yes, remove</button>
                    <button type="button" className="hl-btn text" style={{ minHeight: 44 }} autoFocus onClick={() => setArming(null)}>Keep it</button>
                  </div>
                ) : (
                  <button type="button" className="hl-btn text" style={{ minHeight: 44, marginLeft: a.url ? 16 : 0 }} onClick={() => revoke(a.id)}>Remove</button>
                )}
              </div>
            ))}
          </section>
        ) : (
          <p style={quiet}>Questions you ask will appear here, with the answers.</p>
        )}
      </div>
    </ClothShell>
  );
}
