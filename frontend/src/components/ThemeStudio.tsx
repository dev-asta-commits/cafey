import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CustomTheme, SavedPalette, SharedPalette, ThemeId } from '@syncfocus/shared';
import { trpc } from '../trpc';
import { usePrefs } from '../lib/prefs';
import { DEFAULT_CUSTOM, THEMES, resolveTheme } from '../lib/theme';
import {
  BACKGROUNDS,
  MAX_UPLOAD_BYTES,
} from '../lib/backgrounds';
import {
  BookmarkIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ImageIcon,
  PaletteIcon,
  PlusIcon,
  ResetIcon,
  ShareIcon,
  SlidersIcon,
  TrashIcon,
} from './icons';

type Tab = 'themes' | 'custom' | 'library' | 'background';

const CUSTOM_FIELDS: { key: keyof CustomTheme; label: string; hint: string }[] = [
  { key: 'bg', label: 'Page', hint: 'Backdrop base' },
  { key: 'panel', label: 'Panel', hint: 'Cards & glass' },
  { key: 'text', label: 'Text', hint: 'Body copy' },
  { key: 'accent', label: 'Accent', hint: 'Buttons & focus' },
  { key: 'accent2', label: 'Accent 2', hint: 'Success & breaks' },
];

const PRESET_BASE = '#2C2F37';
export function AppearanceDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { prefs, setTheme, setCustomTheme, setBackground, previewCustomTheme, reset } = usePrefs();
  const [tab, setTab] = useState<Tab>('themes');
  const [draft, setDraft] = useState<CustomTheme>(prefs.customTheme ?? DEFAULT_CUSTOM);
  const [url, setUrl] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Palette library ────────────────────────────────────────────
  const utils = trpc.useUtils();
  const palettes = trpc.palette.list.useQuery(undefined, { enabled: open });
  const refresh = useCallback(() => void palettes.refetch(), [palettes]);
  const savePalette = trpc.palette.save.useMutation({ onSettled: refresh });
  const removePalette = trpc.palette.remove.useMutation({ onSettled: refresh });
  const sharePalette = trpc.palette.share.useMutation({ onSettled: refresh });
  const importPalette = trpc.palette.import.useMutation({ onSettled: refresh });
  const [paletteName, setPaletteName] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [shared, setShared] = useState<SharedPalette | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [imported, setImported] = useState(false);

  useEffect(() => {
    if (open && prefs.customTheme) setDraft(prefs.customTheme);
  }, [open, prefs.customTheme]);

  // Deep link: `?palette=CODE` opens the library with that code pre-filled.
  const deepLink = useRef(false);
  useEffect(() => {
    if (!open || deepLink.current) return;
    const c = new URLSearchParams(location.search).get('palette');
    if (!c) return;
    deepLink.current = true;
    const code = c.trim().toUpperCase();
    setTab('library');
    setCode(code);
    void utils.palette.get
      .fetch({ code })
      .then((p) => setShared(p))
      .catch(() => setLookupError('That share link is no longer valid.'));
  }, [open, utils]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const activeBg = prefs.background;
  const bgPresetId = activeBg?.startsWith('preset:') ? activeBg.slice(7) : null;
  const bgIsUpload = Boolean(activeBg?.startsWith('data:'));
  const bgIsUrl = Boolean(activeBg?.startsWith('url:'));
  const pageGlow = useMemo(
    () => resolveThemePage(prefs.theme, prefs.customTheme),
    [prefs.theme, prefs.customTheme],
  );

  function applyDraft(next: CustomTheme) {
    setDraft(next);
    setCustomTheme(next);
  }

  /** Paint a palette from the library onto the page without saving it as draft. */
  function applyPalette(next: CustomTheme) {
    setDraft(next);
    previewCustomTheme(next);
    setTheme('custom');
  }

  function saveCurrentPalette() {
    setSaveError(null);
    savePalette.mutate(
      { name: paletteName.trim(), theme: draft },
      {
        onSuccess: () => setPaletteName(''),
        onError: (e) => setSaveError(e.message),
      },
    );
  }

  async function lookUpPalette() {
    const c = code.trim().toUpperCase();
    setLookupError(null);
    setImported(false);
    setShared(null);
    if (c.length < 4) {
      setLookupError('Share codes are at least 4 characters.');
      return;
    }
    try {
      setShared(await utils.palette.get.fetch({ code: c }));
    } catch {
      setLookupError('No palette found for that code.');
    }
  }

  async function onFile(file: File | undefined) {
    setUploadError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('That file is not an image.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError(`Image is too large (max ${(MAX_UPLOAD_BYTES / 1_000_000).toFixed(1)} MB).`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setBackground(reader.result);
    };
    reader.onerror = () => setUploadError('Could not read that file.');
    reader.readAsDataURL(file);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />

      <aside className="glass thin-scroll relative z-10 h-full w-full max-w-[420px] overflow-y-auto rounded-l-3xl border-l p-5 shadow-2xl">
        <header className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">Appearance</h2>
            <p className="text-xs text-sand/45">Themes, custom palettes and backgrounds</p>
          </div>
          <button
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl border border-sand/12 text-sand/60 transition hover:bg-slatelight/50 hover:text-sand"
            aria-label="Close"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="mb-5 grid grid-cols-4 gap-1 rounded-xl bg-slatebg/60 p-1">
          {(
            [
              { v: 'themes', label: 'Themes', icon: <PaletteIcon size={14} /> },
              { v: 'custom', label: 'Custom', icon: <SlidersIcon size={14} /> },
              { v: 'library', label: 'Library', icon: <BookmarkIcon size={14} /> },
              { v: 'background', label: 'Wallpaper', icon: <ImageIcon size={14} /> },
            ] as const
          ).map((t) => (
            <button
              key={t.v}
              onClick={() => setTab(t.v)}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[0.6875rem] font-semibold transition ${
                tab === t.v ? 'bg-slatelight text-sand' : 'text-sand/50 hover:text-sand/80'
              }`}
            >
              {t.icon}
              {t.label}
              {t.v === 'library' && (palettes.data?.length ?? 0) > 0 && (
                <span className="rounded-full bg-coral/25 px-1.5 text-[0.5625rem] font-bold text-coral">
                  {palettes.data!.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ── Preset themes ─────────────────────────────────────── */}
        {tab === 'themes' && (
          <div className="grid grid-cols-2 gap-3">
            {THEMES.map((t) => {
              const active = prefs.theme === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id as ThemeId)}
                  className={`group relative overflow-hidden rounded-2xl border p-3 text-left transition ${
                    active ? 'border-coral/60 ring-2 ring-coral/25' : 'border-sand/12 hover:border-sand/30'
                  }`}
                  style={{ background: t.vars['--color-slatedark'] }}
                >
                  <div className="flex gap-1.5">
                    {t.swatch.map((c, i) => (
                      <span
                        key={i}
                        className="h-6 w-6 rounded-full ring-1 ring-black/20"
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                  <p className="mt-2.5 text-sm font-bold" style={{ color: t.vars['--color-sand'] }}>
                    {t.label}
                  </p>
                  <p className="text-[0.625rem] uppercase tracking-wide" style={{ color: t.vars['--color-sand'], opacity: 0.45 }}>
                    {t.scheme}
                  </p>
                  {active && (
                    <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-coral text-on-accent">
                      <CheckIcon size={12} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* ── Custom theme ─────────────────────────────────────── */}
        {tab === 'custom' && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-sand/50">
              Build your own palette. Changes apply live and are saved to your account.
            </p>

            <div className="space-y-2.5">
              {CUSTOM_FIELDS.map((f) => (
                <label key={f.key} className="flex items-center gap-3 rounded-xl border border-sand/10 bg-slatebg/40 p-2.5">
                  <input
                    type="color"
                    value={draft[f.key]}
                    onChange={(e) => applyDraft({ ...draft, [f.key]: e.target.value })}
                    className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border border-sand/20 bg-transparent p-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{f.label}</span>
                    <span className="block text-[0.6875rem] text-sand/40">{f.hint}</span>
                  </span>
                  <input
                    value={draft[f.key]}
                    onChange={(e) => applyDraft({ ...draft, [f.key]: e.target.value })}
                    spellCheck={false}
                    className="w-24 rounded-lg border border-sand/12 bg-slatebg/60 px-2 py-1 font-mono text-xs uppercase outline-none focus:border-coral/50"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-sand/50">Preview</span>
              <div className="flex flex-1 gap-1.5">
                {CUSTOM_FIELDS.map((f) => (
                  <span
                    key={f.key}
                    className="h-6 flex-1 rounded-md ring-1 ring-black/20"
                    style={{ background: draft[f.key] }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                className="btn-ghost flex-1 text-sm"
                onClick={() => applyDraft(DEFAULT_CUSTOM)}
              >
                <ResetIcon size={15} />
                Reset palette
              </button>
              <button
                className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                  prefs.theme === 'custom'
                    ? 'bg-mint/20 text-mint'
                    : 'bg-coral text-on-accent hover:brightness-110'
                }`}
                onClick={() => setTheme('custom')}
              >
                {prefs.theme === 'custom' ? 'Active' : 'Use this theme'}
              </button>
            </div>

            <div className="rounded-2xl border border-sand/10 bg-slatebg/40 p-3">
              <h4 className="mb-2 text-[0.6875rem] font-bold uppercase tracking-wide text-sand/50">
                Save this palette
              </h4>
              <div className="flex gap-2">
                <input
                  value={paletteName}
                  onChange={(e) => {
                    setPaletteName(e.target.value);
                    setSaveError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && paletteName.trim()) saveCurrentPalette();
                  }}
                  placeholder="Sunset drift"
                  maxLength={40}
                  className="min-w-0 flex-1 rounded-lg border border-sand/12 bg-slatebg/60 px-2.5 py-2 text-sm outline-none focus:border-coral/50"
                />
                <button
                  onClick={saveCurrentPalette}
                  disabled={!paletteName.trim() || savePalette.isPending}
                  className="flex items-center gap-1.5 rounded-lg bg-coral px-3 py-2 text-xs font-bold text-on-accent transition hover:brightness-110 disabled:opacity-40"
                >
                  <BookmarkIcon size={14} />
                  Save
                </button>
              </div>
              {saveError && <p className="mt-2 text-[0.6875rem] text-coral">{saveError}</p>}
              {palettes.data && palettes.data.length >= 50 && (
                <p className="mt-2 text-[0.6875rem] text-amber-400">
                  Your library is full (50). Delete one to save more.
                </p>
              )}
            </div>
          </div>
        )}

        {/* ── Palette library ──────────────────────────────────── */}
        {tab === 'library' && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-sand/50">
              Save palettes you like, then share one with a short code. Anyone with the code can
              preview it and pull a copy into their own library.
            </p>

            <div className="rounded-2xl border border-sand/10 bg-slatebg/40 p-3">
              <h4 className="mb-2 text-[0.6875rem] font-bold uppercase tracking-wide text-sand/50">
                Add by share code
              </h4>
              <div className="flex gap-2">
                <input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    setLookupError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void lookUpPalette();
                  }}
                  placeholder="K7M3PQX9"
                  maxLength={32}
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-lg border border-sand/12 bg-slatebg/60 px-2.5 py-2 font-mono text-sm uppercase tracking-wider outline-none focus:border-coral/50"
                />
                <button
                  onClick={() => void lookUpPalette()}
                  className="flex items-center gap-1.5 rounded-lg border border-sand/15 px-3 py-2 text-xs font-bold text-sand/80 transition hover:bg-slatelight/60"
                >
                  <DownloadIcon size={14} />
                  Preview
                </button>
              </div>

              {lookupError && <p className="mt-2 text-[0.6875rem] text-coral">{lookupError}</p>}

              {shared && (
                <div className="mt-3 rounded-xl border border-sand/12 bg-slatebg/50 p-2.5">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="truncate text-sm font-bold">{shared.name}</span>
                    <span className="shrink-0 text-[0.6875rem] text-sand/40">by {shared.author}</span>
                  </div>
                  <Swatches theme={shared.theme} />
                  <div className="mt-2.5 flex gap-2">
                    <button
                      onClick={() => importPalette.mutate({ code: shared.shareCode }, {
                        onSuccess: (p) => {
                          applyPalette(p.theme);
                          setImported(true);
                          setShared(null);
                          setCode('');
                        },
                        onError: (e) => setLookupError(e.message),
                      })}
                      disabled={importPalette.isPending}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-coral px-3 py-2 text-xs font-bold text-on-accent transition hover:brightness-110 disabled:opacity-40"
                    >
                      <DownloadIcon size={14} />
                      Import &amp; apply
                    </button>
                    <button
                      onClick={() => applyPalette(shared.theme)}
                      className="rounded-lg border border-sand/15 px-3 py-2 text-xs font-semibold text-sand/70 transition hover:bg-slatelight/60"
                    >
                      Preview only
                    </button>
                  </div>
                </div>
              )}

              {imported && (
                <p className="mt-2 flex items-center gap-1.5 text-[0.6875rem] text-mint">
                  <CheckIcon size={12} /> Added to your library and applied.
                </p>
              )}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-[0.6875rem] font-bold uppercase tracking-wide text-sand/50">
                  My palettes
                </h4>
                <span className="text-[0.6875rem] text-sand/35">
                  {palettes.data?.length ?? 0}/50
                </span>
              </div>

              {palettes.isPending && open ? (
                <p className="py-6 text-center text-xs text-sand/40">Loading…</p>
              ) : (palettes.data?.length ?? 0) === 0 ? (
                <div className="rounded-2xl border border-dashed border-sand/15 px-4 py-8 text-center">
                  <span className="mb-2 inline-block text-sand/30">
                    <BookmarkIcon size={26} />
                  </span>
                  <p className="text-xs text-sand/45">
                    Nothing saved yet. Dial in a palette under{' '}
                    <button
                      onClick={() => setTab('custom')}
                      className="font-semibold text-coral hover:underline"
                    >
                      Custom
                    </button>{' '}
                    and save it here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {palettes.data!.map((p) => (
                    <PaletteCard
                      key={p.id}
                      palette={p}
                      sharing={sharePalette.isPending}
                      removing={removePalette.isPending}
                      onApply={() => applyPalette(p.theme)}
                      onToggleShare={() =>
                        sharePalette.mutate({ id: p.id, enabled: !p.shareCode })
                      }
                      onRemove={() => removePalette.mutate({ id: p.id })}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Backgrounds ──────────────────────────────────────── */}
        {tab === 'background' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {BACKGROUNDS.map((b) => {
                const active = b.id === 'none' ? activeBg === null : bgPresetId === b.id;
                const preview =
                  b.css ||
                  pageGlow;
                return (
                  <button
                    key={b.id}
                    onClick={() => setBackground(b.id === 'none' ? null : `preset:${b.id}`)}
                    className={`relative h-20 overflow-hidden rounded-2xl border transition ${
                      active ? 'border-coral/60 ring-2 ring-coral/25' : 'border-sand/12 hover:border-sand/30'
                    }`}
                    style={{ backgroundImage: preview, backgroundColor: 'var(--color-slatebg)', backgroundSize: 'cover' }}
                  >
                    <span className="absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-[0.6875rem] font-semibold text-white backdrop-blur-sm">
                      {b.label}
                    </span>
                    {active && (
                      <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-coral text-on-accent">
                        <CheckIcon size={12} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl border border-sand/10 bg-slatebg/40 p-3">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-sand/50">
                From a URL
              </h4>
              <div className="flex gap-2">
                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://…/photo.jpg"
                  className="min-w-0 flex-1 rounded-lg border border-sand/12 bg-slatebg/60 px-3 py-2 text-sm outline-none focus:border-coral/50"
                />
                <button
                  className="rounded-lg bg-coral px-3 py-2 text-sm font-bold text-on-accent disabled:opacity-50"
                  disabled={!url.trim().startsWith('http')}
                  onClick={() => setBackground(`url:${url.trim()}`)}
                >
                  Set
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-sand/10 bg-slatebg/40 p-3">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-sand/50">
                Upload an image
              </h4>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <button
                className={`w-full rounded-xl border border-dashed px-4 py-4 text-sm font-semibold transition ${
                  bgIsUpload ? 'border-mint/50 bg-mint/10 text-mint' : 'border-sand/20 text-sand/60 hover:border-sand/40'
                }`}
                onClick={() => fileRef.current?.click()}
              >
                <ImageIcon size={16} className="mr-2 inline" />
                {bgIsUpload ? 'Uploaded image in use — replace' : 'Choose an image…'}
              </button>
              <p className="mt-2 text-[0.6875rem] text-sand/40">
                Stored with your account. Max {(MAX_UPLOAD_BYTES / 1_000_000).toFixed(1)} MB.
              </p>
              {uploadError && <p className="mt-2 text-[0.6875rem] text-coral">{uploadError}</p>}
            </div>

            {bgIsUrl && (
              <p className="truncate text-[0.6875rem] text-sand/45">Using image from {activeBg!.slice(4)}</p>
            )}

            {activeBg && (
              <button className="btn-ghost w-full text-sm" onClick={() => setBackground(null)}>
                <CloseIcon size={15} />
                Clear background
              </button>
            )}
          </div>
        )}

        <div className="mt-6 border-t border-sand/10 pt-4">
          <button className="btn-ghost w-full text-sm" onClick={reset}>
            <ResetIcon size={15} />
            Reset everything to defaults
          </button>
        </div>
      </aside>
    </div>
  );
}

/** The theme's own backdrop, used as the "Theme glow" preset's preview. */
function resolveThemePage(theme: ThemeId, custom: CustomTheme | null): string {
  return resolveTheme(theme, custom).vars['--sf-page'] ?? 'none';
}

function Swatches({ theme }: { theme: CustomTheme }) {
  return (
    <div className="flex gap-1.5">
      {CUSTOM_FIELDS.map((f) => (
        <span
          key={f.key}
          title={`${f.label}: ${theme[f.key]}`}
          className="h-6 flex-1 rounded-md ring-1 ring-black/20"
          style={{ background: theme[f.key] }}
        />
      ))}
    </div>
  );
}

function PaletteCard({
  palette,
  sharing,
  removing,
  onApply,
  onToggleShare,
  onRemove,
}: {
  palette: SavedPalette;
  sharing: boolean;
  removing: boolean;
  onApply: () => void;
  onToggleShare: () => void;
  onRemove: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!palette.shareCode) return;
    const link = `${location.origin}${location.pathname}?palette=${palette.shareCode}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="rounded-2xl border border-sand/10 bg-slatebg/40 p-2.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-bold">{palette.name}</span>
        {palette.shareCode ? (
          <button
            onClick={() => void copy()}
            title="Copy share link"
            className="flex items-center gap-1 rounded-md bg-coral/15 px-1.5 py-0.5 font-mono text-[0.625rem] font-bold tracking-wider text-coral transition hover:bg-coral/25"
          >
            {copied ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
            {palette.shareCode}
          </button>
        ) : (
          <span className="text-[0.625rem] uppercase tracking-wide text-sand/30">Private</span>
        )}
      </div>

      <Swatches theme={palette.theme} />

      <div className="mt-2.5 flex items-center gap-1.5">
        <button
          onClick={onApply}
          className="flex-1 rounded-lg bg-coral px-2 py-1.5 text-[0.6875rem] font-bold text-on-accent transition hover:brightness-110"
        >
          Apply
        </button>
        <button
          onClick={onToggleShare}
          disabled={sharing}
          title={palette.shareCode ? 'Stop sharing' : 'Create a share code'}
          className={`grid h-7 w-7 place-items-center rounded-lg border transition disabled:opacity-40 ${
            palette.shareCode
              ? 'border-coral/50 bg-coral/15 text-coral'
              : 'border-sand/12 text-sand/50 hover:bg-slatelight/60 hover:text-sand'
          }`}
        >
          <ShareIcon size={13} />
        </button>
        <button
          onClick={onRemove}
          disabled={removing}
          title="Delete palette"
          className="grid h-7 w-7 place-items-center rounded-lg border border-sand/12 text-sand/50 transition hover:bg-coral/15 hover:text-coral disabled:opacity-40"
        >
          <TrashIcon size={13} />
        </button>
      </div>
    </div>
  );
}
