import { EventEmitter } from 'node:events';
import type { ChatEvent, PresenceMember, RoomClock } from '@syncfocus/shared';

export type HubEvent =
  | { type: 'state'; clock: RoomClock }
  | { type: 'presence'; members: PresenceMember[] }
  | { type: 'message'; message: ChatEvent };

type Listener = (event: HubEvent) => void;

/**
 * In-memory per-room pub/sub. Single-process MVP — swap for Redis/Postgres
 * LISTEN if the API is ever horizontally scaled.
 */
class RoomHub {
  private channels = new Map<string, EventEmitter>();

  private channel(roomId: string): EventEmitter {
    let em = this.channels.get(roomId);
    if (!em) {
      em = new EventEmitter();
      em.setMaxListeners(0);
      this.channels.set(roomId, em);
    }
    return em;
  }

  publish(roomId: string, event: HubEvent): void {
    this.channel(roomId).emit('event', event);
  }

  subscribe(roomId: string, listener: Listener): () => void {
    const em = this.channel(roomId);
    em.on('event', listener);
    return () => {
      em.off('event', listener);
    };
  }
}

export const hub = new RoomHub();
