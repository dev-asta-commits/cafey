import type { ChatEvent, PresenceMember, RoomClock } from '@syncfocus/shared';

export type HubEvent =
  | { type: 'state'; clock: RoomClock }
  | { type: 'presence'; members: PresenceMember[] }
  | { type: 'message'; message: ChatEvent };

type Listener = (event: HubEvent) => void;

export interface HubBackend {
  publish(roomId: string, event: HubEvent): void | Promise<void>;
  subscribe(roomId: string, listener: Listener): () => void;
}

/**
 * In-memory per-room pub/sub. Single-process default — the Cloudflare Worker
 * replaces this with a Durable Object backend so isolates share room events.
 */
class InMemoryHub implements HubBackend {
  private channels = new Map<string, Set<Listener>>();

  private channel(roomId: string): Set<Listener> {
    let listeners = this.channels.get(roomId);
    if (!listeners) {
      listeners = new Set();
      this.channels.set(roomId, listeners);
    }
    return listeners;
  }

  publish(roomId: string, event: HubEvent): void {
    for (const listener of this.channel(roomId)) {
      try {
        listener(event);
      } catch {
        /* a dead listener must not break the publisher */
      }
    }
  }

  subscribe(roomId: string, listener: Listener): () => void {
    const listeners = this.channel(roomId);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
}

let backend: HubBackend = new InMemoryHub();

/** Swaps the hub transport (e.g. a Durable Object backend in Cloudflare Workers). */
export function setHubBackend(next: HubBackend): void {
  backend = next;
}

export const hub = {
  async publish(roomId: string, event: HubEvent): Promise<void> {
    try {
      await backend.publish(roomId, event);
    } catch (err) {
      // Room fan-out is best-effort; the mutation's DB write already succeeded.
      console.error('hub publish failed', { roomId, err });
    }
  },
  subscribe(roomId: string, listener: Listener): () => void {
    return backend.subscribe(roomId, listener);
  },
};
