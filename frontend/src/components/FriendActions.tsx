import { trpc } from '../trpc';

interface Props {
  userId: string;
  status: 'none' | 'incoming' | 'outgoing';
  notify: (message: string) => void;
  onSent?: () => void;
}

export function FriendActions({ userId, status, notify, onSent }: Props) {
  const utils = trpc.useUtils();
  const options = {
    onError: (error: { message: string }) => notify(error.message),
    onSettled: () => utils.friends.invalidate(),
  };
  const send = trpc.friends.request.useMutation({
    ...options,
    onSuccess: () => {
      notify('Friend request sent');
      onSent?.();
    },
  });
  const accept = trpc.friends.accept.useMutation({
    ...options,
    onSuccess: () => {
      notify('Friend request accepted');
      void utils.stats.profile.invalidate();
      void utils.stats.leaderboard.invalidate();
    },
  });
  const decline = trpc.friends.decline.useMutation({
    ...options,
    onSuccess: () => notify('Friend request declined'),
  });
  const cancel = trpc.friends.cancel.useMutation({
    ...options,
    onSuccess: () => notify('Friend request canceled'),
  });
  const busy = send.isPending || accept.isPending || decline.isPending || cancel.isPending;
  const input = { friendId: userId };
  const primary = 'rounded-lg bg-cobalt px-2.5 py-1.5 text-xs font-bold text-on-cobalt disabled:opacity-50';
  const secondary = 'rounded-lg px-2 py-1.5 text-xs font-semibold text-sand/70 hover:bg-slatelight/50 disabled:opacity-50';

  if (status === 'none') {
    return (
      <button disabled={busy} className={primary} onClick={() => send.mutate(input)}>
        {busy ? 'Sending…' : 'Send request'}
      </button>
    );
  }
  if (status === 'outgoing') {
    return (
      <button disabled={busy} className={secondary} onClick={() => cancel.mutate(input)}>
        {busy ? 'Canceling…' : 'Cancel request'}
      </button>
    );
  }
  return (
    <div className="flex shrink-0 gap-1">
      <button disabled={busy} className={primary} onClick={() => accept.mutate(input)}>Accept</button>
      <button disabled={busy} className={secondary} onClick={() => decline.mutate(input)}>Decline</button>
    </div>
  );
}
