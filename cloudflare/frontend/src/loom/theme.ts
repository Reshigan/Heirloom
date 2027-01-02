import { useEffect, useState, useCallback } from 'react';

/**
 * Loom theme — the Deep is deep water only.
 *
 * There is no light/paper theme. The app always resolves to 'dark' (the living
 * dye-bath water — the canonical Heirloom ground). The `LoomTheme` type and
 * `setTheme` are retained so existing call sites compile, but `setTheme` is a
 * no-op and `theme` is always 'dark'. Applied as `data-theme` on the document
 * root (`<html>`); every `.loom` root themes off that ancestor via CSS
 * descendant selectors. Cold-booted pre-paint by public/theme-boot.js.
 */
export type LoomTheme = 'light' | 'dark' | 'system';
const KEY = 'heirloom-theme';

function applyTheme(): void {
  document.documentElement.setAttribute('data-theme', 'dark');
}

export function useLoomTheme() {
  const [, setThemeState] = useState<LoomTheme>('dark');

  useEffect(() => {
    applyTheme();
    // Persist 'dark' so any legacy 'light'/'system' value is overwritten and
    // older builds reading the key still land on dark.
    try {
      localStorage.setItem(KEY, 'dark');
    } catch {
      /* ignore */
    }
  }, []);

  // setTheme is retained for call-site compatibility but is a no-op — the
  // Deep is water-only, there is nothing to switch to.
  const setTheme = useCallback((_t: LoomTheme) => {
    setThemeState('dark');
    applyTheme();
  }, []);
  return { theme: 'dark', setTheme };
}
