/**
 * Dependency-free Prometheus-style metrics registry (PRODUCTION.md Phase 2/8).
 * Exposed at GET /metrics in Prometheus text exposition format.
 */

export type Labels = Record<string, string>;

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function formatLabels(labels: Record<string, string>, names: readonly string[]): string {
  if (names.length === 0) return '';
  const parts = names.map((n) => `${n}="${escapeLabel(labels[n] ?? '')}"`);
  return `{${parts.join(',')}}`;
}

abstract class BaseMetric {
  protected entries = new Map<string, { labels: Record<string, string>; value: number }>();

  constructor(
    readonly name: string,
    readonly help: string,
    readonly labelNames: readonly string[] = [],
  ) {}

  protected key(labels: Labels): string {
    return this.labelNames.map((n) => labels[n] ?? '').join('\u0000');
  }

  protected normalize(labels: Labels): Record<string, string> {
    const out: Record<string, string> = {};
    for (const n of this.labelNames) out[n] = labels[n] ?? '';
    return out;
  }

  reset(): void {
    this.entries.clear();
  }

  abstract type(): string;
  abstract render(): string[];

  protected header(): string[] {
    return [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} ${this.type()}`];
  }
}

export class CounterMetric extends BaseMetric {
  type() {
    return 'counter';
  }

  inc(labels: Labels = {}, amount = 1): void {
    if (!Number.isFinite(amount) || amount === 0) return;
    const k = this.key(labels);
    const cur = this.entries.get(k);
    if (cur) cur.value += amount;
    else this.entries.set(k, { labels: this.normalize(labels), value: amount });
  }

  get(labels: Labels = {}): number {
    return this.entries.get(this.key(labels))?.value ?? 0;
  }

  render(): string[] {
    const lines = this.header();
    if (this.entries.size === 0) {
      if (this.labelNames.length === 0) lines.push(`${this.name} 0`);
      return lines;
    }
    for (const e of this.entries.values()) {
      lines.push(`${this.name}${formatLabels(e.labels, this.labelNames)} ${e.value}`);
    }
    return lines;
  }
}

export class GaugeMetric extends BaseMetric {
  type() {
    return 'gauge';
  }

  set(labels: Labels, value: number): void {
    const k = this.key(labels);
    const cur = this.entries.get(k);
    if (cur) cur.value = value;
    else this.entries.set(k, { labels: this.normalize(labels), value });
  }

  inc(labels: Labels = {}, amount = 1): void {
    const k = this.key(labels);
    const cur = this.entries.get(k);
    if (cur) cur.value += amount;
    else this.entries.set(k, { labels: this.normalize(labels), value: amount });
  }

  dec(labels: Labels = {}, amount = 1): void {
    this.inc(labels, -amount);
  }

  get(labels: Labels = {}): number {
    return this.entries.get(this.key(labels))?.value ?? 0;
  }

  render(): string[] {
    const lines = this.header();
    if (this.entries.size === 0) {
      if (this.labelNames.length === 0) lines.push(`${this.name} 0`);
      return lines;
    }
    for (const e of this.entries.values()) {
      lines.push(`${this.name}${formatLabels(e.labels, this.labelNames)} ${e.value}`);
    }
    return lines;
  }
}

interface HistogramSeries {
  labels: Record<string, string>;
  counts: number[];
  sum: number;
  count: number;
}

export class HistogramMetric extends BaseMetric {
  private series = new Map<string, HistogramSeries>();
  readonly sortedBuckets: readonly number[];

  constructor(
    name: string,
    help: string,
    readonly buckets: readonly number[],
    labelNames: readonly string[] = [],
  ) {
    super(name, help, labelNames);
    this.sortedBuckets = [...buckets].sort((a, b) => a - b);
  }

  type() {
    return 'histogram';
  }

  observe(value: number, labels: Labels = {}): void {
    if (!Number.isFinite(value) || value < 0) return;
    const k = this.key(labels);
    let s = this.series.get(k);
    if (!s) {
      s = { labels: this.normalize(labels), counts: new Array<number>(this.sortedBuckets.length).fill(0), sum: 0, count: 0 };
      this.series.set(k, s);
    }
    s.sum += value;
    s.count += 1;
    // Per-bucket (non-cumulative) counts; render() accumulates them.
    for (let i = 0; i < this.sortedBuckets.length; i++) {
      if (value <= this.sortedBuckets[i]!) {
        s.counts[i] = s.counts[i]! + 1;
        break;
      }
    }
  }

  reset(): void {
    this.series.clear();
  }

  render(): string[] {
    const lines = this.header();
    for (const s of this.series.values()) {
      let cumulative = 0;
      for (let i = 0; i < this.sortedBuckets.length; i++) {
        cumulative += s.counts[i]!;
        const base = `${this.name}_bucket${formatLabels({ ...s.labels, le: String(this.sortedBuckets[i]) }, [...this.labelNames, 'le'])}`;
        lines.push(`${base} ${cumulative}`);
      }
      lines.push(`${this.name}_bucket${formatLabels({ ...s.labels, le: '+Inf' }, [...this.labelNames, 'le'])} ${s.count}`);
      lines.push(`${this.name}_sum${formatLabels(s.labels, this.labelNames)} ${s.sum}`);
      lines.push(`${this.name}_count${formatLabels(s.labels, this.labelNames)} ${s.count}`);
    }
    return lines;
  }
}

export const HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;

export const metrics = {
  httpRequestsTotal: new CounterMetric(
    'syncfocus_http_requests_total',
    'HTTP requests handled, by method, route and status.',
    ['method', 'route', 'status'],
  ),
  httpRequestDurationSeconds: new HistogramMetric(
    'syncfocus_http_request_duration_seconds',
    'HTTP request latency in seconds.',
    HTTP_BUCKETS,
    ['route'],
  ),
  trpcCallsTotal: new CounterMetric('syncfocus_trpc_calls_total', 'tRPC procedure calls, by procedure and type.', ['procedure', 'type']),
  trpcErrorsTotal: new CounterMetric('syncfocus_trpc_errors_total', 'tRPC procedure errors, by procedure and code.', ['procedure', 'code']),
  trpcDurationSeconds: new HistogramMetric(
    'syncfocus_trpc_duration_seconds',
    'tRPC non-subscription procedure latency in seconds.',
    HTTP_BUCKETS,
    ['procedure'],
  ),
  wsConnections: new GaugeMetric('syncfocus_ws_connections', 'Currently open live SSE subscriptions.'),
  wsConnectionsTotal: new CounterMetric('syncfocus_ws_connections_total', 'Total live SSE subscriptions accepted.'),
  signupsTotal: new CounterMetric('syncfocus_signups_total', 'User creations, by kind (regular|guest).', ['kind']),
  roomsCreatedTotal: new CounterMetric('syncfocus_rooms_created_total', 'Rooms created.'),
  roomJoinsTotal: new CounterMetric('syncfocus_room_joins_total', 'Room joins via code.'),
  timerTransitionsTotal: new CounterMetric(
    'syncfocus_timer_transitions_total',
    'Server-authoritative room timer transitions, by phase and action.',
    ['phase', 'action'],
  ),
  messagesSentTotal: new CounterMetric('syncfocus_messages_sent_total', 'Messages created in rooms, by kind.', ['kind']),
  guestPurgesTotal: new CounterMetric(
    'syncfocus_guest_purges_total',
    'Rows removed by the guest reaper, by kind (guests|rooms|messages).',
    ['kind'],
  ),
  rateLimitedTotal: new CounterMetric('syncfocus_rate_limited_total', 'Requests rejected by rate limiting, by scope.', ['scope']),
};

const allMetrics: BaseMetric[] = Object.values(metrics);

/** Renders every metric in Prometheus text exposition format. */
export function renderMetrics(): string {
  const lines: string[] = [];
  for (const m of allMetrics) lines.push(...m.render());
  return `${lines.join('\n')}\n`;
}

/** Test helper: clear all metric series. */
export function resetMetrics(): void {
  for (const m of allMetrics) m.reset();
}
