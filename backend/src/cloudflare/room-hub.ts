import type { HubBackend, HubEvent } from '../trpc/hub';

export interface DurableObjectStubLike {
  fetch(input: string, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStubLike;
}

type Subscriber = ReadableStreamDefaultController<Uint8Array>;

/**
 * One Durable Object per room. It fans out presence/state/chat events to every
 * open SSE subscription for that room across all Worker isolates.
 */
export class RoomHubDO {
  private subscribers = new Map<string, Subscriber>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/publish' && request.method === 'POST') {
      const event = (await request.json()) as HubEvent;
      const payload = new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
      for (const [id, controller] of this.subscribers) {
        try {
          controller.enqueue(payload);
        } catch {
          this.subscribers.delete(id);
        }
      }
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/subscribe') {
      const id = crypto.randomUUID();
      const encoder = new TextEncoder();
      let cleanup = () => {};

      const stream = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(encoder.encode(': connected\n\n'));
          this.subscribers.set(id, controller);
          // Comment frames keep proxies from timing out idle subscriptions.
          const interval = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(': ping\n\n'));
            } catch {
              this.subscribers.delete(id);
              clearInterval(interval);
            }
          }, 20_000);
          cleanup = () => {
            clearInterval(interval);
            this.subscribers.delete(id);
          };
        },
        cancel: () => cleanup(),
      });

      return new Response(stream, {
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
        },
      });
    }

    return new Response('Not found', { status: 404 });
  }
}

export class DurableObjectHubBackend implements HubBackend {
  constructor(private readonly namespace: DurableObjectNamespaceLike) {}

  private stub(roomId: string): DurableObjectStubLike {
    const id = this.namespace.idFromName(`room:${roomId}`);
    return this.namespace.get(id);
  }

  async publish(roomId: string, event: HubEvent): Promise<void> {
    const res = await this.stub(roomId).fetch('https://room-hub/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
    });
    if (!res.ok) {
      throw new Error(`Room Durable Object publish failed (${res.status})`);
    }
  }

  subscribe(roomId: string, listener: (event: HubEvent) => void): () => void {
    const abort = new AbortController();
    let active = true;

    const connect = async () => {
      try {
        const res = await this.stub(roomId).fetch('https://room-hub/subscribe', {
          signal: abort.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`Room Durable Object subscribe failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx = buffer.indexOf('\n\n');
          while (idx >= 0) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const data = frame
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim())
              .join('\n');
            if (data) {
              try {
                listener(JSON.parse(data) as HubEvent);
              } catch {
                /* ignore malformed frame */
              }
            }
            idx = buffer.indexOf('\n\n');
          }
        }
      } catch {
        /* aborted or transient — handled by the retry loop below */
      }
    };

    const run = async () => {
      while (active) {
        await connect();
        if (!active) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    };
    void run();

    return () => {
      active = false;
      abort.abort();
    };
  }
}
