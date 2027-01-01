// HLogo — the mark and the wordmark.
// The mark is an amber dot and rings drawn the way the product draws a voice. It is
// cut by brand/mark/make.mjs and copied here by brand/render.mjs; nothing in
// this file draws it. Under 25px the small cut is used: the dot and two
// heavier rings. The wordmark is "Heirloom" in Fraunces 400, always full
// bone. The mark is 1.25 x the cap height across and sits half a cap height
// from the word (Fraunces capitals are 0.7 of the type size).
//
// Size API: size='sm'|'md'|'lg' (sm=topbar, md=page, lg=splash).
// `href` renders the mark as the always-present way home — floating bare on
// the water (the tile border was retired; nothing on the surface is boxed).
// Legacy numeric sizes and deprecated props (glow, mono, color, wordColor,
// tagline, style) are accepted but silently ignored.

import type React from 'react';
import { Link } from 'react-router-dom';
import full from '../mark/mark.svg?raw';
import small from '../mark/mark-small.svg?raw';

// The cut files carry the two brand colours; here they follow the tokens.
const inner = (svg: string) => svg.replace(/^<svg[^>]*>|<\/svg>\s*$/g, '').replace(/#f2e6d0/g, 'var(--bone)').replace(/#e0a062/g, 'var(--warm)');
const CUT = { small: inner(small), full: inner(full) };

type SizeToken = 'sm' | 'md' | 'lg';

interface HLogoProps {
  size?: SizeToken | number;
  wordmark?: boolean;
  // When set, the mark becomes the standout home button (hairline tile,
  // warm on hover). When absent, the bare mark renders inline — callers that
  // wrap HLogo in their own <Link> (Join, Frame) stay unaffected.
  href?: string;
  // legacy props — accepted but no longer applied
  tagline?: boolean;
  glow?: boolean;
  mono?: boolean;
  color?: string;
  wordColor?: string;
  style?: React.CSSProperties;
}

// Map legacy numeric sizes to the nearest token
function resolveToken(size: SizeToken | number): SizeToken {
  if (typeof size === 'string') return size;
  if (size <= 16) return 'sm';
  if (size <= 22) return 'md';
  return 'lg';
}

export function HLogo({ size = 'sm', wordmark = true, href }: HLogoProps) {
  const token = resolveToken(size);
  const fs = token === 'lg' ? 32 : 24;
  const d = fs * 0.875;
  const gap = fs * 0.35;

  const mark = (
    <>
      <svg viewBox="0 0 48 48" width={d} height={d} fill="none" aria-hidden style={{ flex: 'none' }}
        dangerouslySetInnerHTML={{ __html: d <= 24 ? CUT.small : CUT.full }} />
      {wordmark && (
        <span style={{
          fontFamily: 'var(--font-display)',
          fontSize: fs,
          fontWeight: 400,
          letterSpacing: '-0.01em',
          textTransform: 'none',
          color: 'var(--bone)',
          lineHeight: 1,
        }}>
          Heirloom
        </span>
      )}
    </>
  );

  const rowBase = { alignItems: 'center', gap, userSelect: 'none' } as const;

  // With href: the standout home button — a hairline tile that warms on
  // hover/focus (border + wordmark lift). One curve, 180ms, per the motion spec.
  if (href) {
    return (
      <Link
        to={href}
        aria-label="Heirloom — home"
        style={{
          display: 'inline-flex',
          textDecoration: 'none',
          color: 'inherit',
          // the mark floats bare on the water — no tile, no box; hover warms
          // the wordmark instead of a border
          padding: token === 'sm' ? '7px 2px' : '9px 4px',
          minHeight: 44,
          boxSizing: 'border-box',
          ...rowBase,
        }}
      >
        {mark}
      </Link>
    );
  }

  // No href: render exactly as before (display:flex), so callers that wrap
  // externally (Join, Frame) are byte-for-byte unaffected.
  return <div style={{ display: 'flex', ...rowBase }}>{mark}</div>;
}
