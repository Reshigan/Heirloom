import { countVisit } from '../lib/attribution';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import { askApi } from '../services/api';
import { askKeyFor, askLink, openText, sealText } from '../lib/askCrypto';
import { ANSWERS_FOR_A_BOOK, mayBind } from '../lib/bookOffer';
import { blankBefore } from '../lib/bookSpread';
import { RINGS, decodeShape, ringPath } from '../lib/voiceShape';
import small from '../loom/mark/mark-small.svg?raw';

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
 * This is paper, so it leaves the dark house surface on purpose: ink on the
 * paper ground, the page the size it prints at (156 x 234 mm, a 2:3 portrait),
 * and nothing that needs a screen. The cover is the shape of the first voice
 * in the book, the name under it, and the mark at the foot. Each answer is a
 * spread: the question has the left page to itself, and the words and the code
 * are on the right page facing it (lib/bookSpread.ts). The last page says what
 * the book is and when it was made.
 *
 * Printed, everything is solid ink: a tinted hairline prints as dots. On the
 * screen the dot is the voice brown, as on the relative's page.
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
  /** The person who gave it agreed to have it in a bound book (lib/bookOffer.ts). */
  mayBind: boolean;
}

/**
 * The same ripples as on screen, in solid ink. Both the cover and the head of a
 * spoken answer print it 78mm wide, where its finest line is 0.75pt.
 * A voice with no levels is the dot alone: no rings are drawn for it.
 */
function InkShape({ levels, size }: { levels: number[] | null; size: number }) {
  const rings = levels?.some((v) => v > 0) ? RINGS : 0;
  return (
    <svg width={size} height={size} viewBox="-100 -100 200 200" aria-hidden="true">
      {Array.from({ length: rings }, (_, k) => (
        <path key={k} d={ringPath(levels!, k)} fill="none" stroke="#070d14" strokeWidth={1 - k * 0.04} />
      ))}
      <circle r={3} className="ask-book-dot" />
    </svg>
  );
}

// The small cut of the mark in ink (as brand/identity/mark-small-ink.svg), its dot brown on the screen.
const MARK = small.replace(/^<svg[^>]*>|<\/svg>\s*$/g, '').replace(/#f2e6d0/g, '#070d14').replace(/<circle([^>]*) fill="[^"]*"/, '<circle$1 class="ask-book-dot"');
function Imprint() {
  return (
    <p className="ask-book-imprint">
      <svg viewBox="0 0 48 48" width={22} height={22} aria-hidden="true" dangerouslySetInnerHTML={{ __html: MARK }} />
      Heirloom
    </p>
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
      <path d={d} fill="#070d14" />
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
        mayBind: mayBind(a),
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

// Paper #f4ecdc, ink #070d14 (16.6:1), second ink #3d382f (9.9:1).
// The printed body is set in the static Source Serif 4 files the Android app embeds (public/fonts, copied from
// native/android/app/src/main/res/font), so the web and the phone break a line at the same word. Used in print only.
const BOOK_FACES = ['12pt "Heirloom Book"', 'italic 12pt "Heirloom Book"', '600 12pt "Heirloom Book"', '18pt "Heirloom Book Display"'];
// The type of a printed answer page. Print uses it, and so does the hidden copy that counts an answer's pages.
const SET = (p: string) => `
${p} { font-family: 'Heirloom Book', var(--serif, Georgia, serif); font-size: 12pt; line-height: 17pt; }
${p} .ask-book-by, ${p} .ask-book-note, ${p} .ask-book-listen, ${p} .ask-book-reply { font-size: 12pt; line-height: 16pt; }
${p} .ask-book-by { margin-bottom: 10pt; }
${p} .ask-book-text { orphans: 4; widows: 4; }
${p} .ask-book-listen { break-inside: avoid; margin-top: 17pt; }
${p} .ask-book-voice { height: 232pt; margin: 0; }
${p} .ask-book-voice svg { width: 78mm; height: 78mm; }
`;
const CSS = `
@font-face { font-family: 'Heirloom Book'; src: url('/fonts/source_serif_4.ttf') format('truetype'); font-weight: 400; font-style: normal; }
@font-face { font-family: 'Heirloom Book'; src: url('/fonts/source_serif_4_it.ttf') format('truetype'); font-weight: 400; font-style: italic; }
@font-face { font-family: 'Heirloom Book'; src: url('/fonts/source_serif_4_semibold.ttf') format('truetype'); font-weight: 600 700; font-style: normal; }
@font-face { font-family: 'Heirloom Book Display'; src: url('/fonts/fraunces.ttf') format('truetype'); font-weight: 400; }
.ask-book { background: #f4ecdc; color: #070d14; min-height: 100vh; font-family: var(--serif, Georgia, serif); font-size: 1.1875rem; line-height: 1.6; }
.ask-book-bar { background: #0c5a45; font-family: 'Hanken Grotesk Variable', system-ui, sans-serif; display: flex; gap: 8px 24px; flex-wrap: wrap; align-items: center; padding: 16px 24px; border-bottom: 1px solid rgba(7, 13, 20, 0.28); font-size: 1.125rem; }
.ask-book-bar a, .ask-book-bar button { display: inline-flex; align-items: center; font: inherit; min-height: 48px; cursor: pointer; border-radius: 0; }
.loom .ask-book-bar a { color: #fff0f3 !important; font-weight: 600; text-decoration: underline !important; text-underline-offset: 4px; }
.ask-book-bar button { font-weight: 600; color: #34091c; background: #ffc02e; border: 0; padding: 10px 28px; }
.loom .ask-book-bar button { border-radius: 999px; }
.loom .ask-book-bar a:focus-visible, .loom .ask-book-bar button:focus-visible { outline: 3px solid #fff0f3; outline-offset: 3px; }
.ask-book h1, .ask-book h2 { text-shadow: none; color: #070d14; font-family: var(--font-display, Georgia, serif); font-weight: 400; text-wrap: balance; overflow-wrap: anywhere; }
.ask-book-sheet { max-width: 38rem; margin: 0 auto; padding: 40px 24px 96px; }
/* The cover: one printed page, 2:3, and on screen drawn at that shape. No frame: the paper is its own edge. */
.ask-book-cover { aspect-ratio: 2 / 3; width: 100%; max-width: 24rem; margin: 0 auto 3rem; box-sizing: border-box;
  display: flex; flex-direction: column; align-items: center; text-align: center; }
.ask-book-face { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2rem; width: 100%; }
.ask-book-face > svg { display: block; width: 72%; height: auto; }
.ask-book-dot { fill: #8a4f1c; }
.ask-book-imprint { display: flex; align-items: center; gap: 8px; margin: 0; font-family: var(--font-display, Georgia, serif); font-weight: 400; font-size: 24px; line-height: 1; letter-spacing: -0.01em; color: #070d14; }
.ask-book-imprint svg { flex: none; }
.ask-book-colophon { padding-top: 3rem; }
.ask-book-colophon .ask-book-imprint { margin-top: 2rem; }
.ask-book h1 { font-size: clamp(2rem, 9vw, 2.75rem); line-height: 1.08; letter-spacing: -0.015em; margin: 0; }
/* On a screen the pages run one under another: the question alone, then the words. */
.ask-book-question { padding: 6rem 0 5rem; }
.ask-book-question h2 { margin: 0; }
.ask-book-blank { display: none; }
/* Never seen: each answer set at the printed measure, in columns one page tall, to count the pages it takes. */
.ask-book-measure { position: absolute; left: -10000px; top: 0; visibility: hidden; pointer-events: none; }
.ask-book-measure > div { width: 122mm; height: 196mm; columns: 1; column-gap: 0; column-fill: auto; overflow: hidden; }
${SET('.ask-book-measure')}
.ask-book h2 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 0.5rem; }
.ask-book-by { font-style: italic; color: #3d382f; margin: 0 0 1.25rem; font-size: 1.125rem; }
.ask-book-voice svg { display: block; width: min(300px, 78%); height: auto; margin: 0 auto 1.5rem; }
.ask-book-text { white-space: pre-wrap; margin: 0; }
.ask-book-listen { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; font-size: 1.125rem; color: #3d382f; }
.ask-book-reply { font-size: 1.125rem; line-height: 1.6; margin: 0.75rem 0 0; padding-left: 1rem; border-left: 2px solid #070d14; }
.ask-book-note { color: #3d382f; font-size: 1.125rem; line-height: 1.6; margin: 0 0 0.75rem; }
/* For the member only, never printed: how many answers there are, what printing means, and her words to type. */
.ask-book-aside { border-bottom: 1px solid rgba(7, 13, 20, 0.46); padding-bottom: 1.5rem; margin-bottom: 2.5rem; }
.ask-book-aside p { color: #070d14; font-size: 1.125rem; line-height: 1.6; margin: 0 0 0.75rem; max-width: 34rem; }
.loom .ask-book-aside a, .loom .ask-book-words a { color: #070d14 !important; text-decoration: underline !important; text-underline-offset: 4px; }
.loom .ask-book-aside a:focus-visible, .loom .ask-book-words a:focus-visible, .loom .ask-book-words button:focus-visible { outline: 3px solid #070d14; outline-offset: 3px; }
.ask-book-words { margin-top: 1.5rem; padding: 1rem 0 0; border-top: 1px solid rgba(7, 13, 20, 0.46); font-size: 1.125rem; line-height: 1.5; }
.ask-book-words label { display: block; font-weight: 600; margin-bottom: 0.25rem; }
.ask-book-words p { margin: 0 0 0.75rem; color: #3d382f; }
.loom .ask-book-words textarea { display: block; width: 100%; box-sizing: border-box; min-height: 9rem; padding: 12px 14px !important; resize: vertical;
  font: inherit; font-size: 1.1875rem !important; line-height: 1.55; color: #070d14 !important; caret-color: #070d14;
  background: transparent !important; border: 2px solid #070d14 !important; border-radius: 0; }
.loom .ask-book-words textarea:focus, .loom .ask-book-words textarea:focus-visible { outline: 3px solid #070d14 !important; outline-offset: 3px; box-shadow: none !important; }
.ask-book-words-row { display: flex; flex-wrap: wrap; gap: 8px 24px; align-items: center; margin-top: 0.75rem; }
.ask-book-words button { font: inherit; font-weight: 600; min-height: 48px; padding: 10px 24px; cursor: pointer; border-radius: 0; color: #f4ecdc; background: #070d14; border: 2px solid #070d14; }
.ask-book-words button:disabled { color: #3d382f; background: transparent; border-color: #3d382f; cursor: default; }
.ask-book-words .ask-book-said { color: #070d14; font-weight: 600; margin: 0; }
@media print {
  /* Print only the book: the app's ambient layers and chrome stay off paper. */
  body * { visibility: hidden !important; }
  .ask-book, .ask-book * { visibility: visible !important; }
  html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
  /* The page as the printer cuts it. Text 12 on 17pt, captions 12 on 16pt, and nothing under 12pt but the page number. */
  @page { size: 156mm 234mm; margin: 18mm 17mm 20mm; @bottom-center { content: counter(page); font-family: 'Source Serif 4 Variable', 'Source Serif 4', serif; font-variant-numeric: lining-nums; font-size: 9pt; color: #070d14; } }
  @page :first { @bottom-center { content: none; } }
  /* In the normal flow, not lifted out of it: a page named in CSS (the blank page below) is only honoured there. */
  .ask-book { width: 100%; background: none; min-height: 0; }
  ${SET('.ask-book')}
  /* Headings in the static Fraunces file both phones embed, so all three books set a heading to the same width.
     !important because the app's own heading rule (.loom h1) is. */
  .loom .ask-book h1, .loom .ask-book h2, .ask-book-imprint { font-family: 'Heirloom Book Display', var(--font-display, Georgia, serif) !important; font-variation-settings: normal; }
  .ask-book-bar, .ask-book-aside, .ask-book-words, .ask-book-measure { display: none !important; }
  /* The app hides decoration on paper. Here the shape is the voice. */
  .ask-book svg[aria-hidden="true"] { display: block !important; }
  /* Solid ink only. */
  .ask-book-dot { fill: #070d14; }
  .ask-book-sheet { max-width: none; padding: 0; }
  .ask-book-cover { aspect-ratio: auto; max-width: none; height: 195mm; margin: 0; }
  .ask-book-face { gap: 12mm; }
  .ask-book-face > svg { width: 78mm; }
  .ask-book h1 { font-size: 34pt; line-height: 38pt; }
  .ask-book-imprint { font-size: 18pt; }
  /* A spread to an answer. The question has the left page to itself, set large. On the right page the
     shape of the voice comes first, and the name under it sits on the line the question starts on, 244pt down.
     A typed answer has no voice to show, so its words start at the top. */
  .ask-book-question, .ask-book-entry, .ask-book-blank, .ask-book-colophon { padding: 0; break-before: page; }
  .ask-book-question { padding-top: 217pt; }
  /* An answer of one page keeps its code at the foot. A longer one has it after the last words. */
  .ask-book-entry.one { height: 195mm; box-sizing: border-box; display: flex; flex-direction: column; }
  .ask-book-entry.one .ask-book-voice { flex: none; }
  .ask-book-entry.one .ask-book-listen { margin-top: auto; }
  /* The empty right page that keeps the next question on a left page. It carries no page number. */
  .ask-book-blank { display: block; height: 1pt; page: empty; }
  @page empty { @bottom-center { content: none; } }
  .ask-book h2 { font-size: 30pt; line-height: 35pt; }
  /* A long question steps down, so that 300 characters still fit under the line it starts on. */
  .ask-book h2.long { font-size: 20pt; line-height: 25pt; }
  .ask-book-by, .ask-book-note, .ask-book-listen { color: #070d14; }
  /* The last page: what the book is, set at the foot. 195mm, as the cover: at the full 196mm Chrome adds an empty page. */
  .ask-book-colophon { height: 195mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: flex-end; }
}
`;

const MAX_WORDS = 6000; // as MAX_TRANSCRIPT in worker/src/routes/asks.ts

/**
 * Her words, typed or corrected by the member, for a spoken answer. They are
 * sealed here with the ask's own key (lib/askCrypto, as the phone apps do) and
 * only the sealed text is sent, so the server never holds a readable word.
 * Nothing listens on her behalf: no speech recognition runs in the browser.
 */
function Words({ page, onSaved }: { page: Page; onSaved: (text: string | null) => void }) {
  const [text, setText] = useState(page.transcript ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const changed = text.trim() !== (page.transcript ?? '');
  const id = `words-${page.id}`;
  const queryClient = useQueryClient();
  const save = async () => {
    const key = askKeyFor(page.id);
    if (!key) { setState('error'); return; }
    setState('saving');
    try {
      const words = text.trim();
      await askApi.saveTranscript(page.id, words ? await sealText(key, words) : null);
      onSaved(words || null);
      void queryClient.invalidateQueries({ queryKey: ['ask-book'] }); // new words need a new yes
      setState('saved');
    } catch {
      setState('error');
    }
  };
  return (
    <div className="ask-book-words">
      <label htmlFor={id}><bdi>{page.toName}</bdi>’s words, written down</label>
      <p id={`${id}-hint`}>
        {page.transcript
          ? `Correct anything that is not what was said. If ${page.toName} has agreed to these words, changing them asks again. `
          : `Nothing is written down yet, so this page prints with the code alone. Listen, then type what ${page.toName} said. `}
        <a href={page.listenUrl!} target="_blank" rel="noreferrer">Listen to the recording</a>
      </p>
      <textarea id={id} dir="auto" value={text} maxLength={MAX_WORDS} aria-describedby={`${id}-hint ${id}-status`}
        onChange={(e) => { setText(e.target.value); setState('idle'); }} />
      <div className="ask-book-words-row">
        <button type="button" onClick={save} disabled={!changed || state === 'saving'}>
          {state === 'saving' ? 'Saving…' : 'Save these words'}
        </button>
        <p id={`${id}-status`} className="ask-book-said" role={state === 'error' ? 'alert' : 'status'}>
          {state === 'saved' ? (page.transcript ? 'Saved. They are on the page above.' : 'Removed. The page prints with the code alone.')
            : state === 'error' ? 'That did not save. Your words are still here. Please check your connection and try again.'
            : text.length >= MAX_WORDS - 200 ? `${text.length.toLocaleString()} of ${MAX_WORDS.toLocaleString()} characters. That is all one page can hold.`
            : ''}
        </p>
      </div>
      <p style={{ marginTop: '0.75rem', marginBottom: 0 }}>The words are encrypted on this device before they are saved. We cannot read them.</p>
    </div>
  );
}

/** The right page of a spread: who answered and when, the words, the code, and what the family said back. */
function Answer({ p, bound }: { p: Page; bound: boolean }) {
  return (
    <>
      {/* The voice heads its own page, and the words start level with the question they answer. */}
      {p.listenUrl && <div className="ask-book-voice"><InkShape levels={p.levels} size={300} /></div>}
      <p className="ask-book-by">{p.toName}, {day(p.answeredAt)}</p>
      {p.answerText && <p className="ask-book-text">{p.answerText}</p>}
      {p.transcript && <p className="ask-book-text" style={{ marginBottom: '1.25rem' }}>{p.transcript}</p>}
      {p.listenUrl && (
        <div className="ask-book-listen">
          {/* ref=book: a scan of a printed code is counted, as a total and nothing more. */}
          <Qr value={p.listenUrl.replace('#', '?ref=book#')} />
          <span>{p.transcript ? `${p.toName}’s own words, as spoken.` : `${p.toName} answered this out loud.`}<br />Scan to listen.</span>
        </div>
      )}
      {/* Not in the bound book: she was asked about her answer, not about what was said after it. */}
      {!bound && p.replies.filter((r) => r.body).map((r, i) => (
        <p key={i} className="ask-book-reply"><strong>{r.name}:</strong> {r.body}</p>
      ))}
    </>
  );
}

export function AskBook() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({ queryKey: ['ask-book'], queryFn: loadPages, retry: false });
  // ?bound=1 is the book as the printer gets it: only what its people agreed to.
  const [params] = useSearchParams();
  const bound = params.get('bound') === '1';
  const pages = useMemo(() => (data?.pages ?? []).filter((p) => !bound || p.mayBind), [data, bound]);
  const agreed = data?.pages.filter((p) => p.mayBind).length ?? 0;
  const names = [...new Set(pages.map((p) => p.toName))];
  // The cover wears the first voice in the book.
  const coverPage = pages.find((p) => p.levels);
  const cover = coverPage?.levels ?? null;
  // The print faces are fetched as soon as there is a book, so they are there however the print dialog is opened.
  // Then each answer's pages are counted, to know where a blank page keeps the next question on a left page.
  // ponytail: counted on screen at the printed measure; an answer ending within a line of a page's foot could
  // count one page out. If that is ever seen, set the pages in fixed boxes instead of letting the browser break them.
  const measure = useRef<HTMLDivElement>(null);
  const [blanks, setBlanks] = useState<boolean[]>([]);
  const [single, setSingle] = useState<boolean[]>([]);
  const book = pages;
  useEffect(() => {
    if (!book?.length) return;
    let live = true;
    void Promise.all(BOOK_FACES.map((f) => document.fonts?.load(f).catch(() => {}))).then(() => {
      if (!live || !measure.current) return;
      const counts = [...measure.current.children].map((el) => Math.max(1, Math.round(el.scrollWidth / el.clientWidth)));
      measure.current.dataset.pages = counts.join(',');
      setBlanks(blankBefore(counts));
      setSingle(counts.map((n) => n === 1));
    });
    return () => { live = false; };
  }, [book]);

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
            {bound && data?.pages.length ? 'Nothing here has been agreed for a bound book yet. Open their name under your people, and send them their page so they can choose.' : data?.locked
              ? 'Your answered questions are encrypted, and this device does not hold their keys. Open this page on the device you asked from.'
              : 'There are no answers yet. When someone answers a question you asked, it will appear here as a page of your book. A bound book needs ten answers.'}
          </p>
        ) : (
          <>
            <div className="ask-book-aside">
              {bound ? (
                <p>
                  <strong>The bound book.</strong> {pages.length} {pages.length === 1 ? 'answer' : 'answers'} that may be printed.{' '}
                  {data!.pages.length > pages.length && <>{data!.pages.length - pages.length} more {data!.pages.length - pages.length === 1 ? 'is' : 'are'} left out until the person who gave {data!.pages.length - pages.length === 1 ? 'it' : 'them'} agrees. </>}
                  <Link to="/ask/book">See every answer</Link>
                </p>
              ) : pages.length < ANSWERS_FOR_A_BOOK ? (
                <p>
                  <strong>{pages.length} of {ANSWERS_FOR_A_BOOK} answers.</strong> A bound book needs ten.
                  You can print these pages at home whenever you like, and that is free.
                </p>
              ) : (
                <p>
                  <strong>{pages.length} answers.</strong>{' '}
                  {agreed >= ANSWERS_FOR_A_BOOK ? <>{agreed} of them may be printed, and that is enough for a bound book.{' '}
                    <Link to="/ask/book?bound=1">See the bound book</Link> or <Link to="/book-of-answers">ask for it</Link>.</>
                    : <>A bound book needs ten that the person who gave them has agreed to print{agreed ? `, and has ${agreed} so far` : ''}.{' '}
                      <Link to="/ask">Send them their page</Link>, and they can choose.</>}
                </p>
              )}
              {pages.some((p) => p.listenUrl) && (
                <p>
                  Before you print this, or send the file to anyone to print: each code carries the key to its recording.
                  Whoever prints the book, and anyone who holds it afterwards, can play the recordings as well as read the pages.
                  To switch a code off, <Link to="/ask/voices">remove that question</Link>. Its recording is then deleted for everyone, and the code plays nothing.
                </p>
              )}
            </div>

            <section className="ask-book-cover">
              <div className="ask-book-face">
                <InkShape levels={cover} size={360} />
                <h1 dir="auto">{names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and others`}</h1>
              </div>
              <Imprint />
            </section>

            {pages.map((p, i) => (
              <Fragment key={p.id}>
                {blanks[i] && <div className="ask-book-blank" />}
                <section className="ask-book-question">
                  <h2 dir="auto" className={p.question.length > 110 ? 'long' : undefined}>{p.question}</h2>
                </section>
                <section className={`ask-book-entry${single[i] ? ' one' : ''}`}>
                  <Answer p={p} bound={bound} />
                  {p.listenUrl && (
                    <Words page={p} onSaved={(transcript) => queryClient.setQueryData<Awaited<ReturnType<typeof loadPages>>>(['ask-book'],
                      (d) => d && { ...d, pages: d.pages.map((x) => (x.id === p.id ? { ...x, transcript } : x)) })} />
                  )}
                </section>
              </Fragment>
            ))}
            <div ref={measure} className="ask-book-measure" aria-hidden="true">
              {pages.map((p) => <div key={p.id}><Answer p={p} bound={bound} /></div>)}
            </div>

            <section className="ask-book-colophon">
              {coverPage && (
                <p className="ask-book-note">
                  The shape on the cover is <bdi>{coverPage.toName}</bdi>’s voice, answering the first question {coverPage === pages[0] ? '' : 'answered aloud '}in this book.
                </p>
              )}
              <p className="ask-book-note">
                {pages.length} {pages.length === 1 ? 'answer' : 'answers'}, collected up to {day(pages[pages.length - 1].answeredAt)}.
              </p>
              {pages.some((p) => p.listenUrl) && (
                <p className="ask-book-note">
                  Where an answer was spoken, a code beside it plays the recording. Point a phone camera at it.
                  Anyone with this book can{'\u00a0'}listen, so mind who you give it to.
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
              <Imprint />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
