import { countVisit } from '../lib/attribution';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { captureWater } from '../loom/water/capture';
import { Helmet } from 'react-helmet-async';
import { useQuery } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { askApi } from '../services/api';
import { askKeyFor, askLink, openText } from '../lib/askCrypto';
import { RINGS, STILL, decodeShape, ringPath } from '../lib/voiceShape';

/**
 * AskBook — /ask/book, the family's answers as a book (docs/ASK_LOOP_SPEC.md).
 *
 * Every answered question this device can open, laid out to be printed or
 * saved as a PDF from the browser's own print dialog. A typed answer is set
 * as prose. A spoken one gets a code that opens the recording.
 *
 * The book is built here, on the member's device, because the answers are
 * end-to-end encrypted and no server could assemble it. That is also why it
 * costs nothing to make.
 *
 * This is paper, so it leaves the dark house surface on purpose: black on
 * white, serif, generous margins, and nothing that needs a screen.
 */

interface Page {
  id: string;
  question: string;
  toName: string;
  answeredAt: string;
  answerText: string | null;
  /** A spoken answer written down on the asker's phone. */
  transcript: string | null;
  /** Set when the answer is a recording: the link its code opens. */
  listenUrl: string | null;
  levels: number[] | null;
  replies: { name: string; body: string | null }[];
}

/** The same ripples as on screen, in ink. */
function InkShape({ levels, size }: { levels: number[] | null; size: number }) {
  return (
    <svg width={size} height={size} viewBox="-100 -100 200 200" aria-hidden="true">
      {Array.from({ length: RINGS }, (_, k) => (
        <path key={k} d={ringPath(levels ?? STILL, k)} fill="none" stroke="#111" strokeWidth={0.9 - k * 0.05} strokeOpacity={0.95 - k * 0.07} />
      ))}
      <circle r={3} fill="#111" />
    </svg>
  );
}

/** A QR code as one SVG path. Made locally: the link holds the key, so it must not go to a QR service. */
function Qr({ value, size = 132 }: { value: string; size?: number }) {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  }
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} role="img" aria-label="Code that opens the recording" shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

const day = (sqlUtc: string) =>
  new Date(sqlUtc.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

async function loadPages(): Promise<{ pages: Page[]; locked: number; between: number }> {
  const { data } = await askApi.list();
  const answered = data.asks.filter((a) => a.answeredAt);
  let locked = 0;
  let between = 0;
  const pages: Page[] = [];
  // Oldest first: a book reads forward.
  for (const a of answered.reverse()) {
    const key = askKeyFor(a.id);
    if (!key) { locked++; continue; }
    // They asked for this one to stay between the two of them. A book is handed round.
    if (a.justUs) { between++; continue; }
    try {
      const { data: full } = await askApi.publicGet(a.token);
      pages.push({
        id: a.id,
        question: await openText(key, full.question),
        toName: await openText(key, full.toName),
        answeredAt: full.answeredAt!,
        answerText: full.answerText ? await openText(key, full.answerText) : null,
        transcript: full.transcript ? await openText(key, full.transcript) : null,
        listenUrl: full.hasAudio ? askLink(a.token, key) : null,
        levels: full.shape ? decodeShape(await openText(key, full.shape).catch(() => null)) : null,
        // One broken reply must not cost the page.
        replies: await Promise.all(full.replies.map(async (r) => {
          try { return { name: await openText(key, r.name), body: r.body ? await openText(key, r.body) : null }; } catch { return { name: '', body: null }; }
        })),
      });
    } catch {
      locked++;
    }
  }
  return { pages, locked, between };
}

const CSS = `
.ask-book { background: #fff; color: #111; min-height: 100vh; font-family: var(--serif, Georgia, serif); }
.ask-book-bar { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; padding: 16px 24px; border-bottom: 1px solid #ddd; font-size: 16px; }
.ask-book-bar a, .ask-book-bar button { font: inherit; color: #111; background: #fff; border: 1px solid #111; padding: 12px 20px; min-height: 48px; cursor: pointer; text-decoration: none; }
.ask-book-bar button { background: #111; color: #fff; }
.ask-book h1, .ask-book h2 { text-shadow: none; color: #111; }
.ask-book-sheet { max-width: 38rem; margin: 0 auto; padding: 48px 24px 96px; }
.ask-book h1 { font-family: var(--font-display, Georgia, serif); font-weight: 400; font-size: 2.6rem; line-height: 1.1; margin: 2.5rem 0 1rem; }
.ask-book-title { padding-top: 6vh; }
.ask-book-plate { margin: 0; }
.ask-book-plate img { display: block; width: 100%; aspect-ratio: 3 / 2; object-fit: cover; margin-bottom: 0.75rem; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.ask-book-title svg { display: block; margin: 0 auto; max-width: 100%; }
.ask-book-entry { padding-top: 3rem; break-inside: avoid; }
.ask-book h2 { font-family: var(--font-display, Georgia, serif); font-weight: 400; font-size: 1.6rem; line-height: 1.25; margin: 0 0 0.5rem; }
.ask-book-by { font-style: italic; color: #444; margin: 0 0 1.25rem; font-size: 1rem; }
.ask-book-text { font-size: 1.1rem; line-height: 1.7; white-space: pre-wrap; margin: 0; }
.ask-book-listen { display: flex; gap: 20px; align-items: center; font-size: 1rem; color: #333; }
.ask-book-reply { font-size: 1rem; line-height: 1.6; margin: 0.75rem 0 0; padding-left: 1rem; border-left: 2px solid #bbb; }
.ask-book-note { color: #444; font-size: 1rem; line-height: 1.6; }
@media print {
  /* Print only the book: the app's ambient layers and chrome stay off paper. */
  body * { visibility: hidden !important; }
  .ask-book, .ask-book * { visibility: visible !important; }
  html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
  .ask-book { position: absolute; left: 0; top: 0; width: 100%; }
  .ask-book-bar { display: none !important; }
  /* The app hides decoration on paper. Here the shape is the voice. */
  .ask-book svg[aria-hidden="true"] { display: block !important; }
  .ask-book-sheet { max-width: none; padding: 0; }
  .ask-book-title { break-after: page; }
  @page { margin: 22mm 20mm; }
}
`;

export function AskBook() {
  const { data, isLoading, isError } = useQuery({ queryKey: ['ask-book'], queryFn: loadPages, retry: false });
  const pages = data?.pages ?? [];
  const names = [...new Set(pages.map((p) => p.toName))];
  // The cover wears the first voice in the book.
  const cover = pages.find((p) => p.levels)?.levels ?? null;
  // The family's water as it is today, kept still for the cover. No other book has it.
  const [plate, setPlate] = useState('');
  useEffect(() => { if (pages.length) setPlate(captureWater()); }, [pages.length]);

  return (
    <div className="ask-book">
      <Helmet>
        <title>The book — Heirloom</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <style>{CSS}</style>

      <div className="ask-book-bar">
        <Link to="/ask">Back to your people</Link>
        {pages.length > 0 && <button type="button" onClick={() => { countVisit('/ask/book/print'); window.print(); }}>Print, or save as PDF</button>}
      </div>

      <div className="ask-book-sheet">
        {isLoading ? (
          <p className="ask-book-note">Opening the answers…</p>
        ) : isError ? (
          <p className="ask-book-note" role="alert">The answers could not be loaded. Please check your connection and try again.</p>
        ) : pages.length === 0 ? (
          <p className="ask-book-note">
            {data?.locked
              ? 'Your answered questions are encrypted, and this device does not hold their keys. Open this page on the device you asked from.'
              : 'There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book.'}
          </p>
        ) : (
          <>
            <section className="ask-book-title">
              {plate ? (
                <figure className="ask-book-plate">
                  <img src={plate} alt="" />
                  <figcaption className="ask-book-by">Your water on {new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}. It is made from these answers, and no other book has it.</figcaption>
                </figure>
              ) : <InkShape levels={cover} size={360} />}
              <h1>{names.length === 1 ? `${names[0]}, in their own words` : 'In their own words'}</h1>
              {names.length > 1 && <p className="ask-book-by">
                {names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and others`}
              </p>}
              <p className="ask-book-note">
                {pages.length} {pages.length === 1 ? 'answer' : 'answers'}, collected up to {day(pages[pages.length - 1].answeredAt)}.
              </p>
              {pages.some((p) => p.listenUrl) && (
                <p className="ask-book-note">
                  Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it.
                  Anyone with this book can listen, so mind who you give it to.
                </p>
              )}
              {data?.between ? (
                <p className="ask-book-note">
                  {data.between} {data.between === 1 ? 'answer was' : 'answers were'} left out, because the person asked to keep {data.between === 1 ? 'it' : 'them'} between you.
                </p>
              ) : null}
              {data?.locked ? (
                <p className="ask-book-note">
                  {data.locked} more {data.locked === 1 ? 'answer is' : 'answers are'} not included: this device does not hold the key.
                </p>
              ) : null}
            </section>

            {pages.map((p) => (
              <section key={p.id} className="ask-book-entry">
                <h2>{p.question}</h2>
                <p className="ask-book-by">{p.toName}, {day(p.answeredAt)}</p>
                {p.answerText && <p className="ask-book-text">{p.answerText}</p>}
                {p.transcript && <p className="ask-book-text" style={{ marginBottom: '1.25rem' }}>{p.transcript}</p>}
                {p.listenUrl && (
                  <div className="ask-book-listen">
                    <InkShape levels={p.levels} size={132} />
                    <Qr value={p.listenUrl} />
                    <span>{p.transcript ? `These are ${p.toName}'s spoken words.` : `${p.toName} answered this out loud.`}<br />Scan to listen.</span>
                  </div>
                )}
                {p.replies.filter((r) => r.body).map((r, i) => (
                  <p key={i} className="ask-book-reply"><strong>{r.name}:</strong> {r.body}</p>
                ))}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
