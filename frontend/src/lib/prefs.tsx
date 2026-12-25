import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { trpc } from '../trpc';
import type { CustomTheme, ThemeId, UserPrefs } from '@syncfocus/shared';
import { applyTheme, resolveTheme, THEMES } from './theme';
import { resolveBackground } from './backgrounds';

const DEFAULTS: UserPrefs = { theme: 'midnight', customTheme: null, background: null, zen: false };

interface PrefsContext {
  prefs: UserPrefs;
  ready: boolean;
  setTheme: (theme: ThemeId) => void;
  setCustomTheme: (theme: CustomTheme) => void;
  /** Apply a palette without touching the saved `customTheme`. */
  previewCustomTheme: (theme: CustomTheme) => void;
  setBackground: (background: string | null) => void;
  setZen: (zen: boolean) => void;
  toggleZen: () => void;
  reset: () => void;
}

const Ctx = createContext<PrefsContext>({
  prefs: DEFAULTS,
  ready: false,
  setTheme: () => {},
  setCustomTheme: () => {},
  previewCustomTheme: () => {},
  setBackground: () => {},
  setZen: () => {},
  toggleZen: () => {},
  reset: () => {},
});

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const query = trpc.prefs.get.useQuery();
  const [prefs, setPrefs] = useState<UserPrefs>(DEFAULTS);
  const [ready, setReady] = useState(false);
  const hydrated = useRef(false);

  const save = trpc.prefs.set.useMutation();
  const resetMutation = trpc.prefs.reset.useMutation();

  // Seed once from the server so a stale response can't clobber local edits.
  useEffect(() => {
    if (query.data && !hydrated.current) {
      hydrated.current = true;
      setPrefs(query.data);
      setReady(true);
    }
  }, [query.data]);

  // Paint the document whenever the theme (or its palette) changes.
  const themeDef = useMemo(
    () => resolveTheme(prefs.theme, prefs.customTheme),
    [prefs.theme, prefs.customTheme],
  );

  useEffect(() => {
    applyTheme(themeDef);
  }, [themeDef]);

  useEffect(() => {
    const root = document.documentElement;
    const themePage = themeDef.vars['--sf-page'] ?? 'none';
    const { image, size, opaque } = resolveBackground(prefs.background, themePage, prefs.zen);
    if (image) root.style.setProperty('--sf-page', image);
    else root.style.removeProperty('--sf-page');
    if (size) root.style.setProperty('--sf-page-size', size);
    else root.style.removeProperty('--sf-page-size');
    root.dataset.bg = opaque ? 'image' : 'default';
  }, [prefs.background, prefs.zen, themeDef]);

  const patch = useCallback(
    (next: Partial<UserPrefs>) => {
      setPrefs((p) => ({ ...p, ...next }));
      save.mutate(next);
    },
    [save],
  );

  const reset = useCallback(() => {
    setPrefs(DEFAULTS);
    resetMutation.mutate(undefined, {
      onSuccess: (next) => setPrefs(next),
    });
  }, [resetMutation]);

  const value = useMemo<PrefsContext>(
    () => ({
      prefs,
      ready,
      setTheme: (theme) => patch({ theme }),
      setCustomTheme: (customTheme) => patch({ customTheme, theme: 'custom' }),
      previewCustomTheme: (customTheme) => patch({ customTheme }),
      setBackground: (background) => patch({ background }),
      setZen: (zen) => patch({ zen }),
      toggleZen: () => patch({ zen: !prefs.zen }),
      reset,
    }),
    [prefs, ready, patch, reset],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs() {
  return useContext(Ctx);
}

export { THEMES };
