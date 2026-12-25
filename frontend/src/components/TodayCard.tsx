import { useEffect, useState } from 'react';
import { trpc } from '../trpc';
import { formatMinutes } from '../lib/format';

interface Todo {
  id: string;
  text: string;
  done: boolean;
}

const KEY = 'syncfocus.checklist';

export function TodayCard({ notify }: { notify: (m: string) => void }) {
  const stats = trpc.stats.me.useQuery({ range: 'all' });
  const [todos, setTodos] = useState<Todo[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Todo[];
    } catch {
      return [];
    }
  });
  const [draft, setDraft] = useState('');

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(todos));
  }, [todos]);

  function add(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setTodos((t) => [...t, { id: crypto.randomUUID(), text, done: false }]);
    setDraft('');
  }

  return (
    <section className="glass rounded-3xl p-5 shadow-xl">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Today" value={`${stats.data?.todayPomos ?? 0}`} unit="pomos" tone="text-coral" />
        <Stat label="Focused" value={`${stats.data?.todayMinutes ?? 0}`} unit="min today" tone="text-mint" />
        <Stat label="Streak" value={`${stats.data?.streakDays ?? 0}`} unit="days" tone="text-cobalt" />
      </div>

      <div className="my-4 h-px bg-sand/10" />

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wide text-sand/45">Session checklist</h3>
          <span className="text-[11px] text-sand/35">
            {todos.filter((t) => t.done).length}/{todos.length}
          </span>
        </div>

        <form onSubmit={add} className="mb-2 flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add an intention…"
            className="flex-1 rounded-lg border border-sand/12 bg-slatebg/50 px-3 py-2 text-sm outline-none focus:border-mint/50"
          />
          <button type="submit" className="rounded-lg bg-mint/20 px-3 py-2 text-sm font-bold text-mint transition hover:bg-mint/30">
            +
          </button>
        </form>

        <ul className="space-y-1">
          {todos.map((t) => (
            <li key={t.id} className="group flex items-center gap-2 rounded-lg px-1 py-1.5 transition hover:bg-slatelight/40">
              <button
                onClick={() =>
                  setTodos((prev) => prev.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
                }
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition ${
                  t.done ? 'border-mint bg-mint text-slatebg' : 'border-sand/25'
                }`}
              >
                {t.done && '✓'}
              </button>
              <span className={`flex-1 text-sm ${t.done ? 'text-sand/40 line-through' : 'text-sand/90'}`}>
                {t.text}
              </span>
              <button
                onClick={() => setTodos((prev) => prev.filter((x) => x.id !== t.id))}
                className="opacity-0 transition group-hover:opacity-100"
                aria-label="Remove"
              >
                <span className="text-sand/40 hover:text-coral">✕</span>
              </button>
            </li>
          ))}
          {todos.length === 0 && (
            <li className="px-1 py-2 text-xs text-sand/35">No intentions yet — add one above.</li>
          )}
        </ul>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-sand/10 pt-3">
        <span className="text-[11px] text-sand/40">Lifetime focus</span>
        <span className="text-sm font-bold text-sand/80">
          {formatMinutes(stats.data?.totalMinutes ?? 0)}
        </span>
      </div>
    </section>
  );
}

function Stat({ label, value, unit, tone }: { label: string; value: string; unit: string; tone: string }) {
  return (
    <div className="text-center">
      <p className={`text-2xl font-extrabold tabular-nums ${tone}`}>{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-sand/40">{unit}</p>
      <p className="mt-0.5 text-[10px] text-sand/30">{label}</p>
    </div>
  );
}
