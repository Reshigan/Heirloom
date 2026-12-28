import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi, threadsApi, type AskSummary } from '../services/api';

/**
 * Ask — /ask, the member side of the Ask loop (docs/ASK_LOOP_SPEC.md).
 *
 * Write one question, name the relative, get a link to send them. The link is
 * the whole mechanism, so the share step is the page's main event: the system
 * share sheet where there is one, WhatsApp and copy everywhere.
 */

const prose: React.CSSProperties = { fontFamily: 'var(--serif)', fontSize: 18, lineHeight: 1.6, color: 'var(--bone)' };
const quiet: React.CSSProperties = { ...prose, fontSize: 16, color: 'var(--bone-dim)' };
const field: React.CSSProperties = { fontSize: 18, minHeight: 48 };

const shareText = (a: { toName: string; question: string }) =>
  `${a.toName}, I have a question for you: "${a.question}" Tap the link and just talk. I would love to hear your answer.`;

function ShareRow({ ask }: { ask: { url: string; toName: string; question: string } }) {
  const [copied, setCopied] = useState(false);
  const text = shareText(ask);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text} ${ask.url}`);
      setCopied(true);
    } catch { /* clipboard refused — the link is on screen to copy by hand */ }
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
      <a className="hl-btn" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${ask.url}`)}`} target="_blank" rel="noopener noreferrer">
        Send on WhatsApp
      </a>
      {typeof navigator.share === 'function' && (
        <button type="button" className="hl-btn ghost" onClick={() => navigator.share({ text, url: ask.url }).catch(() => { /* cancelled */ })}>
          Share another way
        </button>
      )}
      <button type="button" className="hl-btn ghost" onClick={copy}>
        {copied ? 'Copied' : 'Copy the link'}
      </button>
    </div>
  );
}

export function Ask() {
  const queryClient = useQueryClient();
  const [toName, setToName] = useState('');
  // ?q= lets a social post or the weekly question deep-link straight into a
  // ready-to-send ask (marketing/SOCIAL_STRATEGY.md).
  const [params] = useSearchParams();
  const [question, setQuestion] = useState(() => (params.get('q') ?? '').slice(0, 300));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ url: string; toName: string; question: string } | null>(null);

  const { data: asks, isLoading } = useQuery<AskSummary[]>({
    queryKey: ['asks'],
    queryFn: () => askApi.list().then((r) => r.data.asks),
  });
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
      const { data } = await askApi.create({ question: question.trim(), toName: toName.trim() });
      setFresh({ url: data.ask.url, toName: toName.trim(), question: question.trim() });
      setQuestion('');
      queryClient.invalidateQueries({ queryKey: ['asks'] });
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } }).response?.data?.error
        ?? 'That did not save. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const revoke = async (id: string) => {
    if (!window.confirm('Remove this question? The link will stop working and any recording will be deleted.')) return;
    await askApi.revoke(id).catch(() => { /* the refetch below shows the truth */ });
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
          They get a link, tap it, and talk. No account, nothing to install. You hear the answer here.
        </p>

        {fresh ? (
          <section aria-live="polite">
            <p style={{ ...prose, marginBottom: 8 }}>Your question for {fresh.toName} is ready. Send them the link:</p>
            <p style={{ ...quiet, wordBreak: 'break-all', marginBottom: 20 }}>{fresh.url}</p>
            <ShareRow ask={fresh} />
            <button type="button" className="hl-btn text" style={{ minHeight: 48, marginTop: 20 }} onClick={() => setFresh(null)}>
              Ask another question
            </button>
          </section>
        ) : (
          <form onSubmit={create}>
            <label htmlFor="ask-to" style={quiet}>Who are you asking?</label>
            <input id="ask-to" className="hl-input" style={{ ...field, marginBottom: 24 }} placeholder="Mom, Grandpa Joe, Aunt Lindiwe" value={toName} maxLength={60} onChange={(e) => setToName(e.target.value)} />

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
            {asks.map((a) => (
              <div key={a.id} style={{ borderLeft: `3px solid ${a.answeredAt ? 'var(--warm)' : 'var(--rule)'}`, paddingLeft: 16, marginBottom: 28 }}>
                <p style={{ ...prose, margin: 0 }}>{a.question}</p>
                <p style={{ ...quiet, margin: '4px 0 10px' }}>
                  {a.answeredAt
                    ? `${a.toName} answered${a.replies ? ` · ${a.replies} ${a.replies === 1 ? 'reply' : 'replies'}` : ''}`
                    : `Waiting for ${a.toName}`}
                </p>
                {a.answeredAt
                  ? <a className="hl-btn" href={a.url}>Listen</a>
                  : <ShareRow ask={a} />}
                <button type="button" className="hl-btn text" style={{ minHeight: 44, marginLeft: 16, opacity: 0.7 }} onClick={() => revoke(a.id)}>
                  Remove
                </button>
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
