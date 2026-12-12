/**
 * Offline stand-in for the realtime WebSocket in ai/ tests (the counterpart of fake-fetch.ts). It is handed to
 * createLiveTranscriber through `deps.socket`, so no test can open a real socket. It records where it was told to
 * connect and everything that was sent; the test plays the server with open() / emit() / fail() / closeFromServer().
 */
import type { SocketLike } from "../stt-live";

export class FakeSocket implements SocketLike {
  /** 0 connecting · 1 open · 3 closed, as on a real WebSocket */
  readyState = 0;
  /** settable: bytes the socket "has not written yet" */
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  /** every event sent, parsed */
  readonly sent: Record<string, unknown>[] = [];
  /** the same events exactly as they went over the wire */
  readonly wire: string[] = [];
  /** close() was called by the code under test */
  closed = false;

  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {}

  send(data: string): void {
    if (this.readyState === 3) throw new Error("FakeSocket: send after close");
    this.wire.push(data);
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }

  // ── the server's side ──────────────────────────────────────────────────────────────

  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  /** One server event, as JSON text like the real socket delivers it. */
  emit(event: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  /** The `error` event of the socket itself (network), not a server `error` message. */
  fail(): void {
    this.onerror?.();
  }

  closeFromServer(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  /** Everything sent with this event type. */
  ofType(type: string): Record<string, unknown>[] {
    return this.sent.filter((e) => e.type === type);
  }
}

/** A factory for `deps.socket` that keeps every socket it made (a test for "never reconnects" counts them). */
export function fakeSockets(): { sockets: FakeSocket[]; socket: (url: string, protocols: string[]) => FakeSocket } {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    socket(url, protocols) {
      const s = new FakeSocket(url, protocols);
      sockets.push(s);
      return s;
    },
  };
}
