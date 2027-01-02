import { useLayoutEffect, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HLogo } from '../loom/components/HLogo';
import { RINGS, STILL, ringRadius } from '../lib/voiceShape';
import { useAuthStore } from '../stores/authStore';
import { CODE_PATH, CODE_SIZE } from './exampleCode';
import './site.css';

/**
 * The public site: everything a visitor sees before they are a member.
 *
 * Its picture is the voice letter: the record people once cut in a booth and
 * posted home. The question is printed on the label and the answer is the
 * groove, drawn from a voice by the same law as the app's rings. Each part of a
 * page is a paper sleeve of one strong colour (`data-sleeve`, site.css).
 */

/** Tells the document it is showing the site: its ground, and no water behind it (ClothBackdrop). theme-boot.js sets the same mark for the first paint. */
export function useSite() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-site', '');
    window.dispatchEvent(new Event('hl:paper'));
    return () => { root.removeAttribute('data-site'); window.dispatchEvent(new Event('hl:paper')); };
  }, []);
}

// The mark's own levels (brand/mark/make.mjs): written by hand to follow the word "Heirloom", not a recording.
const WORD = [...'0000013489cfeb96422234567899aba98765433222110000000000000000000000'.slice(0, 64)].map((c) => parseInt(c, 16) / 15);
const GROOVES = 26;

/** One groove: a circle in the record, pushed out where the voice is loud by what the app's rings are pushed (voiceShape.ts). */
function groove(levels: number[], f: number): string {
  const ring = f * (RINGS - 1);
  let d = '';
  for (let i = 0; i < 240; i++) {
    const t = i / 240, a = t * Math.PI * 2;
    const r = 41 + f * 42 + (ringRadius(levels, ring, t) - ringRadius(STILL, ring, t)) * 34;
    d += `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  }
  return `${d}Z`;
}

/** A record. Its grooves are a voice: the visitor's own once they have said the question aloud, and the mark's until then. */
export function Disc({ levels, children, still = false }: { levels?: number[] | null; children?: ReactNode; still?: boolean }) {
  const grooves = useMemo(() => Array.from({ length: GROOVES }, (_, i) => groove(levels ?? WORD, i / (GROOVES - 1))), [levels]);
  return (
    <div className="disc">
      <svg viewBox="-104 -104 208 208" aria-hidden="true">
        <circle r="103" className="disc-body" />
        <g className={still ? undefined : 'disc-turn'}>{grooves.map((d, i) => <path key={i} d={d} className="disc-groove" />)}</g>
        <circle r="37" className="disc-label" />
        {!children && <circle r="3.4" className="disc-body" />}
      </svg>
      {children && <div className="disc-words">{children}</div>}
    </div>
  );
}

export function SiteNav() {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  return (
    <nav className="fa-wrap fa-nav" aria-label="Site">
      <HLogo size="md" wordmark href="/" />
      <span className="site-nav-links">
        <Link className="fa-link site-nav-book" to="/book-of-answers">The book</Link>
        <Link className="fa-link" to={signedIn ? '/ask' : '/login'}>{signedIn ? 'Your people' : 'Sign in'}</Link>
      </span>
    </nav>
  );
}

export function SiteFoot() {
  return (
    <footer className="site-foot" data-sleeve="plum">
      <div className="fa-wrap">
        <HLogo size="md" wordmark />
        <nav aria-label="About Heirloom">
          {[['The book', '/book-of-answers'], ['Privacy', '/privacy'], ['Terms', '/terms'], ['Security', '/security'], ['Contact', '/contact']].map(([l, to]) => (
            <Link key={l} className="fa-link" to={to}>{l}</Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

/** Two facing pages of the book, set as the book sets them: the question alone, then the words and the code. Invented, and it says so. */
export function Spread() {
  return (
    <figure className="spread">
      <div className="spread-pages">
        <p className="spread-q">What did you do with the first money you ever earned?</p>
        <div className="spread-a">
          <p>Shoes. Red ones, half a size too small. They were the last pair, so I told the man they fitted. I wore them home on the bus and carried them up the hill.</p>
          <div className="spread-code">
            <svg viewBox={`0 0 ${CODE_SIZE} ${CODE_SIZE}`} role="img" aria-label="An example of a printed code" shapeRendering="crispEdges"><path d={CODE_PATH} /></svg>
            <span>Point a phone camera here to hear it.</span>
          </div>
        </div>
      </div>
      <figcaption>An example. Not a real family, and this code opens our book page.</figcaption>
    </figure>
  );
}
