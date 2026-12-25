import { useCallback, useEffect, useState } from 'react';
import { trpc } from './trpc';
import { authClient } from './auth-client';
import { AuthGate } from './components/AuthGate';
import { TopNav } from './components/TopNav';
import { TimerStage, type Mode } from './components/TimerStage';
import { SocialAside } from './components/SocialAside';
import { TodayCard } from './components/TodayCard';
import { AmbientSound } from './components/AmbientSound';
import { Leaderboard } from './components/Leaderboard';
import { Profile } from './components/Profile';
import { AppearanceDrawer } from './components/ThemeStudio';
import { ZenDock } from './components/ZenDock';
import { useSoloTimer } from './hooks/useSoloTimer';
import { useRoom, type RoomMeta } from './hooks/useRoom';
import { usePrefs } from './lib/prefs';

interface Toast {
  id: string;
  msg: string;
}

export type View = 'focus' | 'leaderboard' | 'profile';

export function App() {
  const { data: session, isPending, refetch } = authClient.useSession();
  const [view, setView] = useState<View>('focus');
  const [profileUserId, setProfileUserId] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<Mode>('solo');
  const [activeRoom, setActiveRoom] = useState<RoomMeta | null>(null);
  const [task, setTask] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [appearance, setAppearance] = useState(
    () => new URLSearchParams(window.location.search).has('palette'),
  );
  const { prefs, toggleZen } = usePrefs();

  const notify = useCallback((msg: string) => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const openProfile = useCallback((userId?: string) => {
    setProfileUserId(userId);
    setView('profile');
  }, []);

  const signedIn = Boolean(session?.user);

  const me = trpc.auth.me.useQuery(undefined, { enabled: signedIn });
  const utils = trpc.useUtils();
  const logSession = trpc.stats.logSession.useMutation({
    onSuccess: () => {
      void utils.stats.me.invalidate();
    },
  });

  const solo = useSoloTimer({
    onFocusComplete: (minutes) => {
      logSession.mutate({ minutes, task: task || undefined });
      notify('Focus block complete — nice work! 🎉');
    },
  });

  const room = useRoom(activeRoom);

  // Mirror the room's phase into this member's presence badge.
  useEffect(() => {
    if (!activeRoom || !room.clock) return;
    const state = room.clock.phase === 'focus' ? 'focus' : room.clock.phase === 'idle' ? 'idle' : 'break';
    room.setPresence(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoom?.roomId, room.clock?.phase]);

  const enterRoom = useCallback((r: RoomMeta) => {
    setActiveRoom(r);
    setMode('group');
    setView('focus');
  }, []);

  const leaveRoom = useCallback(() => {
    room.leave();
    setActiveRoom(null);
    notify('Left the room');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.leave, notify]);

  async function signOut() {
    await authClient.signOut();
    setActiveRoom(null);
    await refetch();
    void utils.invalidate();
  }

  // Zen mode is a keyboard-first feature: `Z` toggles it from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        toggleZen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleZen]);

  if (isPending) {
    return (
      <div className="grid min-h-full place-items-center">
        <div className="flex flex-col items-center gap-3 text-sand/50">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-sand/20 border-t-coral" />
          <span className="text-sm">Loading SyncFocus…</span>
        </div>
      </div>
    );
  }

  if (!signedIn) return <AuthGate />;

  const name = me.data?.name ?? session!.user.name ?? 'You';
  const avatarImage = me.data ? (me.data.image ?? null) : (session!.user.image ?? null);

  // Zen mode strips the page down to a lone docked timer.
  if (prefs.zen) {
    return (
      <div className="min-h-full">
        <ZenDock
          solo={solo}
          room={room}
          mode={mode}
          activeRoom={activeRoom}
          onExit={() => toggleZen()}
        />
        <Toasts toasts={toasts} />
      </div>
    );
  }

  const modules = {
    timer: (
      <TimerStage
        mode={mode}
        onMode={setMode}
        solo={solo}
        room={room}
        activeRoom={activeRoom}
        onEnterRoom={enterRoom}
        onLeaveRoom={leaveRoom}
        task={task}
        onTask={setTask}
        notify={notify}
      />
    ),
    today: <TodayCard notify={notify} />,
    social: (
      <SocialAside
        room={room}
        activeRoom={activeRoom}
        onJoinRoom={enterRoom}
        onOpenProfile={openProfile}
        notify={notify}
      />
    ),
    sound: <AmbientSound />,
  };

  return (
    <div className="min-h-full">
      <TopNav
        view={view}
        onView={(v) => {
          if (v === 'profile') openProfile(undefined);
          else setView(v);
        }}
        name={name}
        image={avatarImage}
        streakDays={me.data?.streakDays ?? 0}
        onSignOut={signOut}
        onOpenAppearance={() => setAppearance(true)}
        zen={prefs.zen}
        onToggleZen={toggleZen}
      />

      <main className="mx-auto max-w-[1180px] px-5 py-6">
        {view === 'focus' ? (
          <div className="space-y-5">
            {modules.timer}
            {modules.today}
            {modules.social}
            {modules.sound}
          </div>
        ) : view === 'leaderboard' ? (
          <Leaderboard myName={name} onOpenProfile={openProfile} />
        ) : (
          <Profile
            userId={profileUserId}
            onBack={() => setView('focus')}
            onLeaderboard={() => setView('leaderboard')}
            notify={notify}
          />
        )}
      </main>

      <footer className="mx-auto max-w-[1180px] px-5 pb-8 pt-2 text-center text-xs text-sand/30">
        SyncFocus · focus together · built for the PLAN.md MVP
      </footer>

      <AppearanceDrawer open={appearance} onClose={() => setAppearance(false)} />
      <Toasts toasts={toasts} />
    </div>
  );
}

function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-72 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="glass animate-rise rounded-xl px-4 py-3 text-sm font-medium text-sand shadow-2xl"
        >
          {t.msg}
        </div>
      ))}
    </div>
  );
}
