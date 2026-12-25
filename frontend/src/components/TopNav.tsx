import { useState } from 'react';
import { Avatar } from './Avatar';
import { FlameIcon, Logo, PaletteIcon, UserIcon, ZenIcon } from './icons';

export type View = 'focus' | 'leaderboard' | 'profile';

interface Props {
  view: View;
  onView: (v: View) => void;
  name: string;
  image?: string | null;
  streakDays: number;
  onSignOut: () => void;
  onOpenAppearance: () => void;
  /** Zen mode is currently active. */
  zen: boolean;
  onToggleZen: () => void;
}

export function TopNav({
  view,
  onView,
  name,
  image,
  streakDays,
  onSignOut,
  onOpenAppearance,
  zen,
  onToggleZen,
}: Props) {
  const [menu, setMenu] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-sand/10 bg-slatebg/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1180px] items-center gap-4 px-5">
        <button
          onClick={() => onView('focus')}
          className="flex items-center gap-2.5 transition hover:opacity-90"
        >
          <Logo size={28} showWordmark={false} />
          <span className="text-lg font-extrabold tracking-tight">SyncFocus</span>
        </button>

        <nav className="ml-2 hidden items-center gap-1 rounded-xl bg-slatebg/60 p-1 sm:flex">
          <Tab active={view === 'focus'} onClick={() => onView('focus')}>
            Focus
          </Tab>
          <Tab active={view === 'leaderboard'} onClick={() => onView('leaderboard')}>
            Leaderboard
          </Tab>
          <Tab active={view === 'profile'} onClick={() => onView('profile')}>
            Profile
          </Tab>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <span className="chip hidden sm:inline-flex">
            <FlameIcon size={14} className="text-coral" />
            {streakDays} day{streakDays === 1 ? '' : 's'}
          </span>

          <button
            onClick={onToggleZen}
            title={zen ? 'Leave zen mode (Z)' : 'Zen mode — timer only (Z)'}
            aria-label="Zen mode"
            aria-pressed={zen}
            className={`grid h-9 w-9 place-items-center rounded-xl border transition ${
              zen
                ? 'border-coral/60 bg-coral/15 text-coral'
                : 'border-sand/12 text-sand/60 hover:bg-slatelight/50 hover:text-sand'
            }`}
          >
            <ZenIcon size={17} />
          </button>

          <button
            onClick={onOpenAppearance}
            title="Appearance"
            aria-label="Appearance"
            className="grid h-9 w-9 place-items-center rounded-xl border border-sand/12 text-sand/60 transition hover:bg-slatelight/50 hover:text-sand"
          >
            <PaletteIcon size={17} />
          </button>

          <div className="relative">
            <button
              onClick={() => setMenu((m) => !m)}
              className="inline-flex rounded-full ring-2 ring-sand/15 transition hover:ring-sand/35"
              aria-label="Account menu"
            >
              <Avatar name={name} image={image} size={36} className="rounded-full" />
            </button>
            {menu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                <div className="glass absolute right-0 z-20 mt-2 w-52 animate-rise rounded-2xl p-2 shadow-2xl">
                  <div className="px-3 py-2">
                    <p className="truncate text-sm font-semibold">{name}</p>
                    <p className="text-xs text-sand/45">{streakDays} day streak</p>
                  </div>
                  <div className="my-1 h-px bg-sand/10" />
                  <button
                    onClick={() => {
                      setMenu(false);
                      onView('profile');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-sand/80 transition hover:bg-slatelight/60"
                  >
                    <UserIcon size={15} />
                    My profile
                  </button>
                  <button
                    onClick={() => {
                      setMenu(false);
                      onOpenAppearance();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-sand/80 transition hover:bg-slatelight/60"
                  >
                    <PaletteIcon size={15} />
                    Appearance
                  </button>
                  <div className="my-1 h-px bg-sand/10" />
                  <button
                    onClick={() => {
                      setMenu(false);
                      onToggleZen();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-sand/80 transition hover:bg-slatelight/60"
                  >
                    <ZenIcon size={15} />
                    {zen ? 'Leave zen mode' : 'Zen mode'}
                  </button>
                  <button
                    onClick={() => {
                      setMenu(false);
                      onSignOut();
                    }}
                    className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-sand/80 transition hover:bg-slatelight/60"
                  >
                    Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mobile nav */}
      <nav className="flex items-center gap-1 overflow-x-auto border-t border-sand/10 px-4 py-1.5 sm:hidden">
        <Tab active={view === 'focus'} onClick={() => onView('focus')}>
          Focus
        </Tab>
        <Tab active={view === 'leaderboard'} onClick={() => onView('leaderboard')}>
          Leaderboard
        </Tab>
        <Tab active={view === 'profile'} onClick={() => onView('profile')}>
          Profile
        </Tab>
      </nav>
    </header>
  );
}

function Tab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
        active ? 'bg-slatelight text-sand shadow' : 'text-sand/50 hover:text-sand/85'
      }`}
    >
      {children}
    </button>
  );
}
