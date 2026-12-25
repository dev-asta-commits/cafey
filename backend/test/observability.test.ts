import { describe, expect, test } from 'bun:test';
import { createLogger, redact, redactString } from '../src/log';
import { CounterMetric, GaugeMetric, HistogramMetric, metrics, renderMetrics, resetMetrics } from '../src/metrics';

describe('structured logger', () => {
  test('emits JSON lines with ts, level, msg and fields', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'debug', sink: (l) => lines.push(l) });
    log.info('hello', { a: 1 });
    expect(lines).toHaveLength(1);
    const rec = JSON.parse(lines[0]!);
    expect(rec.msg).toBe('hello');
    expect(rec.level).toBe('info');
    expect(rec.a).toBe(1);
    expect(typeof rec.ts).toBe('string');
  });

  test('respects level threshold', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'warn', sink: (l) => lines.push(l) });
    log.debug('d');
    log.info('i');
    log.warn('w');
    log.error('e');
    expect(lines.map((l) => JSON.parse(l).level)).toEqual(['warn', 'error']);
  });

  test('redacts secret-named fields and secret-looking string fragments', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'debug', sink: (l) => lines.push(l) });
    log.info('signin', {
      password: 'hunter2',
      cookie: 'session=abc',
      authorization: 'Bearer xyz',
      nested: { apiKey: 'k', normal: 'ok' },
      url: 'https://example.com/verify?token=supersecret&x=1',
    });
    const rec = JSON.parse(lines[0]!);
    expect(rec.password).toBe('[redacted]');
    expect(rec.cookie).toBe('[redacted]');
    expect(rec.authorization).toBe('[redacted]');
    expect(rec.nested.apiKey).toBe('[redacted]');
    expect(rec.nested.normal).toBe('ok');
    expect(rec.url).toBe('https://example.com/verify?token=***&x=1');
  });

  test('serialises Error values and truncates long strings', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'debug', sink: (l) => lines.push(l) });
    log.error('boom', { err: new Error('bad thing'), blob: 'x'.repeat(1000) });
    const rec = JSON.parse(lines[0]!);
    expect(rec.err.name).toBe('Error');
    expect(rec.err.message).toBe('bad thing');
    expect(rec.blob.length).toBeLessThan(600);
    expect(rec.blob).toContain('chars');
  });

  test('child logger merges bindings', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'debug', sink: (l) => lines.push(l) }).child({ component: 'test' });
    log.info('m', { x: 1 });
    const rec = JSON.parse(lines[0]!);
    expect(rec.component).toBe('test');
    expect(rec.x).toBe(1);
  });

  test('redactString masks secret params', () => {
    expect(redactString('a?token=abc&b=2')).toBe('a?token=***&b=2');
    expect(redact({ secret: 'v' })).toEqual({ secret: '[redacted]' });
  });
});

describe('metrics registry', () => {
  test('counter accumulates and renders labels', () => {
    const c = new CounterMetric('test_counter_total', 'help text', ['kind']);
    c.inc({ kind: 'a' });
    c.inc({ kind: 'a' }, 2);
    c.inc({ kind: 'b' });
    expect(c.get({ kind: 'a' })).toBe(3);
    const out = c.render().join('\n');
    expect(out).toContain('# TYPE test_counter_total counter');
    expect(out).toContain('test_counter_total{kind="a"} 3');
    expect(out).toContain('test_counter_total{kind="b"} 1');
  });

  test('gauge inc/dec/set', () => {
    const g = new GaugeMetric('test_gauge', 'help');
    g.inc();
    g.inc({}, 2);
    g.dec();
    expect(g.get()).toBe(2);
    g.set({}, 10);
    expect(g.render().join('\n')).toContain('test_gauge 10');
  });

  test('histogram renders cumulative buckets, sum and count', () => {
    const h = new HistogramMetric('test_duration_seconds', 'help', [0.1, 0.5, 1], ['route']);
    h.observe(0.05, { route: 'a' });
    h.observe(0.3, { route: 'a' });
    h.observe(2, { route: 'a' });
    const out = h.render().join('\n');
    expect(out).toContain('test_duration_seconds_bucket{route="a",le="0.1"} 1');
    expect(out).toContain('test_duration_seconds_bucket{route="a",le="0.5"} 2');
    expect(out).toContain('test_duration_seconds_bucket{route="a",le="1"} 2');
    expect(out).toContain('test_duration_seconds_bucket{route="a",le="+Inf"} 3');
    expect(out).toContain('test_duration_seconds_sum{route="a"} 2.35');
    expect(out).toContain('test_duration_seconds_count{route="a"} 3');
  });

  test('renderMetrics exposes the app registry and resetMetrics clears it', () => {
    resetMetrics();
    metrics.httpRequestsTotal.inc({ method: 'GET', route: 'health', status: '200' });
    const text = renderMetrics();
    expect(text).toContain('syncfocus_http_requests_total{method="GET",route="health",status="200"} 1');
    expect(text).toContain('syncfocus_ws_connections');
    resetMetrics();
    expect(renderMetrics()).toContain('syncfocus_http_requests_total');
    expect(renderMetrics()).not.toContain('route="health"');
  });
});
