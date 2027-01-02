import WaterCanvas from '../water/WaterCanvas';
import { useEffect, useMemo, useState } from 'react';
import { useLoomTheme } from '../theme';
import { unheard, useAsks } from '../../lib/asks';
import { memoryWater } from '../../lib/memoryWater';
import { opensOnPaper } from '../../lib/paper';
import { useAuthStore } from '../../stores/authStore';

// Empty back-compat export — ClothShell re-exports this name. Kept empty so the
// re-export resolves without fabricated entries.
export const CLOTH_BG_ENTRIES: never[] = [];

/**
 * ClothBackdrop — the global ambient layer. The Deep is water only: in dark
 * theme the whole app floats over one living sheet of family dye diffusing in
 * lit water (WaterCanvas, mounted once so it persists across navigation). In
 * light theme the backdrop is clean ink/bone — no second decorative surface,
 * no per-route gesture. Water is the one surface the brand keeps.
 */
interface ClothBackdropProps {
  /** Deprecated — kept for back-compat with older call sites. */
  opacity?: number;
  threadOpacity?: number;
  entries?: unknown[];
}

export function ClothBackdrop(_props: ClothBackdropProps) {
  const { theme } = useLoomTheme();
  // The member's own answers make the water. Signed out, it is still water.
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const { data } = useAsks(signedIn);
  const memories = useMemo(() => memoryWater(((signedIn && data?.asks) || []).map((a) => ({ ...a, fresh: unheard(a) }))), [signedIn, data]);
  // A page on paper, or of the public site, has no water under it, and a budget phone never starts the shader.
  const [paper, setPaper] = useState(() => opensOnPaper() || document.documentElement.hasAttribute('data-site'));
  useEffect(() => {
    const on = () => setPaper(document.documentElement.matches('[data-paper], [data-site]'));
    on(); // the page may have spoken before this was listening
    window.addEventListener('hl:paper', on);
    return () => window.removeEventListener('hl:paper', on);
  }, []);
  const resolvedDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  // Light theme: clean ground, no backdrop. Page surfaces carry their own bone
  // paper; nothing layered behind them.
  if (!resolvedDark || paper) return null;

  // The .deep-scrim sits in this same fixed z0 backdrop layer, painted OVER the
  // water but UNDER all page content — one global legibility veil so every
  // surface reads, whether it wraps ClothShell or paints its own ground. It is
  // viewport-fixed (this whole layer is `position:fixed`), so long-scroll prose
  // (ReadingRoom) stays legible past the fold. A radial keeps the centre calm
  // for type while the water still breathes bright at the margins.
  return (
    <>
      <WaterCanvas memories={memories} />
      <div className="deep-scrim" aria-hidden />
    </>
  );
}