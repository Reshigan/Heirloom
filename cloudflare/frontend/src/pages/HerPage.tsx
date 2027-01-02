import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClothShell } from '../loom/components/ClothShell';
import { HLogo } from '../loom/components/HLogo';
import { ProgressHair } from '../loom/components/ProgressHair';
import { askApi, askPagesApi, type PrintChoice } from '../services/api';
import { askLink, isAskKey, openBytes, openText } from '../lib/askCrypto';
import { decodeShape } from '../lib/voiceShape';
import { hasNewReply, pageProof, seenAs } from '../lib/herPage';
import { setMark } from '../lib/people';
import { VoicePlayer } from '../voice/VoicePlayer';
import { en as words, fill } from '../voice/answerWords';
import '../voice/voice.css';

/**
 * HerPage — /p/:token#key, the one link a relative keeps.
 *
 * It says one thing at a time: what the family said back, or else the next
 * question, or else that there is nothing to do. It never shows how many are
 * waiting, a date something is due, or a price. Each opens at its own link,
 * where answering already works (pages/AskAnswer.tsx).
 *
 * Her answers are behind one plain button, and with them her say over the
 * printed book: nothing is bound that she has not agreed to.
 */

interface HerAsk {
  id: string; token: string; key: string;
  question: string; child: string | null;
  answeredAt: string | null; text: string | null;
  hasAudio: boolean; audioType: string | null; levels: number[] | null;
  /** She said no to it, or took her answer back. Asked once is enough; its own link still works. */
  settled: boolean;
  justUs: boolean; closed: number; printOk: boolean | null; lastReply: string | null;
  /** Hash of what is on her screen, sent with her yes. */
  seen: string;
}
interface Hers { name: string; fromName: string; asks: HerAsk[] }

const get = (store: () => Storage, k: string) => { try { return store().getItem(k) ?? ''; } catch { return ''; } };
const put = (store: () => Storage, k: string, v: string) => { try { store().setItem(k, v); } catch { /* private mode: the link is needed again */ } };
const phone = () => localStorage;

export function HerPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  // The link is for keeping, so its key stays on her phone: the page opens again from a bookmark.
  const [key] = useState(() => {
    const fromLink = window.location.hash.slice(1);
    return isAskKey(fromLink) ? fromLink : get(phone, `page-key:${token}`);
  });
  const hasKey = isAskKey(key);
  const [view, setView] = useState<'now' | 'answers'>(params.has('answers') ? 'answers' : 'now');

  useEffect(() => {
    if (!hasKey || !window.location.hash) return;
    put(phone, `page-key:${token}`, key);
    // Out of the address bar, so it is not kept in a history that browsers sync. Only once it is safe here.
    if (get(phone, `page-key:${token}`) === key) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [hasKey, key, token]);

  // The message tapped again with the page still open changes only the part after the #. She came to see what is new.
  useEffect(() => {
    const tapped = () => { if (isAskKey(window.location.hash.slice(1))) window.location.reload(); };
    window.addEventListener('hashchange', tapped);
    return () => window.removeEventListener('hashchange', tapped);
  }, []);

  // Always paper: whoever opens it is reading her page (voice.css .qa-paper).
  useLayoutEffect(() => {
    const root = document.documentElement;
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    root.setAttribute('data-paper', '');
    metas.forEach((m) => { m.content = '#f4ecdc'; });
    window.dispatchEvent(new Event('hl:paper'));
    return () => {
      root.removeAttribute('data-paper');
      metas.forEach((m) => { m.content = '#070d14'; });
      window.dispatchEvent(new Event('hl:paper'));
    };
  }, []);

  const { data, isLoading, error, refetch } = useQuery<Hers>({
    queryKey: ['her-page', token],
    enabled: hasKey && Boolean(token),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true, // it may have been left open for days
    queryFn: async () => {
      const { data: p } = await askPagesApi.open(token);
      const asks = await Promise.all(p.asks.map(async (a): Promise<HerAsk | null> => {
        try {
          const k = await openText(key, a.key);
          const open = (v: string | null) => (v ? openText(k, v) : null);
          return {
            id: a.id, token: a.token, key: k, question: await openText(k, a.question), child: await open(a.forName),
            answeredAt: a.answeredAt, text: await open(a.answerText ?? a.transcript),
            hasAudio: a.hasAudio, audioType: a.audioType,
            levels: a.shape ? decodeShape(await openText(k, a.shape).catch(() => null)) : null,
            settled: a.outcome !== null, justUs: a.justUs, closed: a.closed, printOk: a.printOk, lastReply: a.lastReply, seen: await seenAs(a),
          };
        } catch { return null; } // one that cannot be opened must not cost her the rest
      }));
      return { name: await openText(key, p.name), fromName: p.fromName, asks: asks.filter((a): a is HerAsk => a !== null) };
    },
  });

  const gone = (error as { response?: { status?: number } } | null)?.response?.status === 404;
  return (
    <ClothShell noTopbar className="qa-paper">
      <Helmet>
        {/* Generic: titles reach browser history and sync. */}
        <title>{words.herTitle} — Heirloom</title>
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <div className="qa qa-page">
        {!hasKey ? <h1 className="qa-question qa-lone">{words.herNoKey}</h1>
          : isLoading ? <div className="qa-lone"><ProgressHair /><p style={{ marginTop: 16 }}>{words.herOpening}</p></div>
            : gone ? (
              <div className="qa-lone">
                <h1 className="qa-question">{words.dead}</h1>
                <p style={{ marginTop: 16 }}>{words.deadNext}</p>
              </div>
            ) : !data ? (
              <div className="qa-lone">
                <h1 role="alert" className="qa-question">{words.herNoSignal}</h1>
                <button type="button" className="qa-btn primary" style={{ marginTop: 24 }} onClick={() => refetch()}>{words.tryAgain}</button>
              </div>
            ) : view === 'answers' ? <Answers page={data} token={token} pageKey={key} onBack={() => setView('now')} onChanged={() => queryClient.invalidateQueries({ queryKey: ['her-page', token] })} />
              : <Now page={data} onLeave={() => put(() => sessionStorage, 'from-page', token)} onAnswers={() => setView('answers')} />}
        <footer className="qa-foot"><HLogo size="md" /></footer>
      </div>
    </ClothShell>
  );
}

/** The one thing that is waiting, or nothing. */
function Now({ page, onAnswers, onLeave }: { page: Hers; onAnswers: () => void; onLeave: () => void }) {
  const say = (t: string, child?: string | null) => fill(t, { to: page.name, from: page.fromName, child: child ?? '' });
  const answered = page.asks.filter((a) => a.answeredAt);
  const reply = answered.find((a) => a.closed < 2 && hasNewReply(a));
  const next = reply ? undefined : page.asks.find((a) => !a.answeredAt && !a.settled && a.closed < 2);
  return (
    <article>
      {reply ? (
        <>
          <h1 dir="auto" className="qa-question">{say(words.herReply)}</h1>
          <p dir="auto" className="qa-quiet" style={{ margin: '14px 0 24px' }}>{say(words.herReplyTo)} {reply.question}</p>
          <a className="qa-btn primary big" href={askLink(reply.token, reply.key)} onClick={() => { onLeave(); setMark('mine', reply.token); }}>{words.herOpenReply}</a>
        </>
      ) : next ? (
        <>
          <p dir="auto" className="qa-asked">{say(next.child ? words.askedChild : words.asked, next.child)}</p>
          <h1 dir="auto" className="qa-question" style={{ margin: '6px 0 24px' }}>{next.question}</h1>
          <a className="qa-btn primary big" href={askLink(next.token, next.key)} onClick={onLeave}>{words.herAnswer}</a>
          <p className="qa-quiet" style={{ marginTop: 16 }}>{words.herNoHurry}</p>
        </>
      ) : (
        <>
          <h1 dir="auto" className="qa-question">{say(words.hello)}</h1>
          <p style={{ marginTop: 16 }}>{say(words.herNothing)}</p>
        </>
      )}
      {answered.length > 0 && (
        <div className="qa-section"><button type="button" className="qa-btn" onClick={onAnswers}>{words.herSeeAnswers}</button></div>
      )}
    </article>
  );
}

function Answers({ page, token, pageKey, onBack, onChanged }: { page: Hers; token: string; pageKey: string; onBack: () => void; onChanged: () => Promise<unknown> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.getElementById('main-content')?.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, []);
  const answered = page.asks.filter((a) => a.answeredAt);
  return (
    <article>
      <button type="button" className="qa-btn plain" onClick={onBack}>{words.herBack}</button>
      <h1 ref={heading} tabIndex={-1} className="qa-question qa-focus" style={{ marginTop: 8 }}>{words.herAnswers}</h1>
      <p style={{ marginTop: 14 }}>{answered.length ? fill(words.herChoose, { from: page.fromName }) : words.herNone}</p>
      {answered.map((a) => <One key={a.id} ask={a} page={page} token={token} pageKey={pageKey} onChanged={onChanged} />)}
      {answered.length > 0 && <p className="qa-quiet qa-section">{words.herPaper}</p>}
    </article>
  );
}

/** One answer, as it would be printed, and what she wants done with it. */
function One({ ask, page, token, pageKey, onChanged }: { ask: HerAsk; page: Hers; token: string; pageKey: string; onChanged: () => Promise<unknown> }) {
  const standing = ask.justUs || ask.printOk === false ? 'between' : ask.printOk ? 'print' : null;
  const [changing, setChanging] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const choose = async (choice: PrintChoice) => {
    setBusy(true); setFailed(null);
    try {
      await askPagesApi.choose(token, { askId: ask.id, choice, proof: await pageProof(pageKey), seen: ask.seen });
      await onChanged();
      setChanging(false); setSure(false);
      requestAnimationFrame(() => status.current?.focus());
    } catch (e) {
      const changed = (e as { response?: { status?: number } }).response?.status === 409;
      if (changed) await onChanged();
      setFailed(changed ? words.herChanged : words.takeBackFailed);
    } finally { setBusy(false); }
  };
  const asking = !standing || changing;
  return (
    <section className="qa-section qa-stack" aria-busy={busy || undefined}>
      <h2 dir="auto" className="qa-h2">{ask.question}</h2>
      {ask.hasAudio && (
        <VoicePlayer small items={[{ id: ask.id, levels: ask.levels, load: async () => new Blob([await openBytes(ask.key, (await askApi.publicAudio(ask.token)).data)], { type: ask.audioType || 'audio/webm' }) }]}
          play={words.hearMine} halt={words.pause} opening={words.gettingIt} cannotOpen={words.cannotOpen} cannotPlay={words.cannotPlay} />
      )}
      {ask.text ? <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{ask.text}</p> : <p className="qa-quiet">{words.herVoiceOnly}</p>}
      {sure ? (
        <>
          <p>{fill(words.takeBackSure, { from: page.fromName })}</p>
          <button type="button" className="qa-btn" autoFocus disabled={busy} onClick={() => setSure(false)}>{words.takeBackNo}</button>
          <button type="button" className="qa-btn" disabled={busy} onClick={() => void choose('remove')}>{busy ? words.herSaving : words.takeBackYes}</button>
        </>
      ) : asking ? (
        <>
          <p style={{ fontWeight: 600 }}>{words.herMay}</p>
          {/* Two equal buttons: neither is the one we would like her to press. */}
          <button type="button" className="qa-btn" disabled={busy} onClick={() => void choose('print')}>{words.herPrint}</button>
          <button type="button" className="qa-btn" disabled={busy} onClick={() => void choose('between')}>{words.herBetween}</button>
          <button type="button" className="qa-btn plain" disabled={busy} onClick={() => setSure(true)}>{words.takeBack}</button>
        </>
      ) : (
        <>
          <p ref={status} tabIndex={-1} className="qa-focus" style={{ fontWeight: 600 }}>{standing === 'print' ? words.herWillPrint : words.herWillKeep}</p>
          <button type="button" className="qa-btn plain" onClick={() => setChanging(true)}>{words.herChange}</button>
        </>
      )}
      {failed && <p role="alert" className="qa-warn">{failed}</p>}
    </section>
  );
}
