/**
 * The direct line between a tablet and a TV (WebRTC). What goes over it stays
 * in the building and costs nothing. The two find each other through a note
 * in the database, and that note is locked with the key of the board, because
 * it holds the addresses of the devices.
 *
 * The TV always calls, the tablet always answers.
 */

/** They only tell a device how it is seen from outside. Some networks need that to connect two of their own devices. */
const HELPERS: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };

/** The size that every browser can send in one go. */
const PIECE = 16_000;

export const canCall = () => typeof RTCPeerConnection !== 'undefined' && typeof crypto !== 'undefined' && Boolean(crypto.subtle);

// ── Small and secret ─────────────────────────────────────────────

const toText = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...Array.from(bytes.subarray(i, i + 8192)));
  return btoa(s);
};
const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function through(bytes: Uint8Array, stream: { readable: ReadableStream; writable: WritableStream }): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes).catch(() => undefined);
  void writer.close().catch(() => undefined);
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

/** A text as few bytes, when the browser can (all since 2023). */
export async function pack(text: string): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return typeof CompressionStream === 'undefined' ? bytes : through(bytes, new CompressionStream('gzip'));
}

/** No picture of our games is bigger. A few packed bytes can hide a thousand times as many. */
const MOST_UNPACKED = 2_000_000;

export async function unpack(bytes: Uint8Array): Promise<string> {
  // Packed bytes always start with these two; a text cannot.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes);
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  void writer.write(bytes as BufferSource).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const reader = stream.readable.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value as Uint8Array, { stream: true });
    if (text.length > MOST_UNPACKED) {
      void reader.cancel().catch(() => undefined);
      throw new Error('This is too big for a picture.');
    }
  }
}

const importKey = (key: string) => crypto.subtle.importKey('raw', toBytes(key), 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Everybody can read the database, so a call and a picture lie there locked. */
export async function lockBytes(key: string, bytes: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const hidden = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(key), bytes as BufferSource));
  const all = new Uint8Array(12 + hidden.length);
  all.set(iv);
  all.set(hidden, 12);
  return toText(all);
}

export async function unlockBytes(key: string, text: string): Promise<Uint8Array> {
  const all = toBytes(text);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, await importKey(key), all.subarray(12)));
}

export const lock = (key: string, text: string) => lockBytes(key, new TextEncoder().encode(text));
export const unlock = async (key: string, text: string) => new TextDecoder().decode(await unlockBytes(key, text));

// ── The line ─────────────────────────────────────────────────────

export interface Message {
  t: string;
  [more: string]: unknown;
}

export interface LineEvents {
  /** The line is open: true. It is gone and will not come back: false (told once). */
  onOpen(open: boolean): void;
  onMessage(message: Message): void;
  onBytes?(bytes: Uint8Array): void;
  /** The other side shares its whole screen, or stopped it. */
  onScreen?(screen: MediaStream | null): void;
}

export class Line {
  readonly pc = new RTCPeerConnection(HELPERS);
  private channel: RTCDataChannel | null = null;
  private pieces: Uint8Array[] = [];
  private over = false;
  private quiet = 0;
  private lastHeard = 0;
  /** The other side can hear us. */
  private ready = false;
  private called = false;

  constructor(private readonly on: LineEvents) {
    this.pc.ondatachannel = (e) => this.use(e.channel);
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed' || this.pc.connectionState === 'closed') this.close();
    };
    this.pc.ontrack = (e) => {
      const screen = e.streams[0] ?? new MediaStream([e.track]);
      this.on.onScreen?.(screen);
      e.track.onended = () => this.on.onScreen?.(null);
      e.track.onmute = () => this.on.onScreen?.(null);
      e.track.onunmute = () => this.on.onScreen?.(screen);
    };
  }

  get open(): boolean {
    return this.ready && this.channel?.readyState === 'open';
  }

  /** Whether the other side said something after this moment. After a sleep a line can look open and be dead. */
  heardSince(time: number): boolean {
    return this.lastHeard > time;
  }

  /** The TV: how to reach it. */
  async call(): Promise<string> {
    this.use(this.pc.createDataChannel('tv'));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return this.where();
  }

  /** The tablet: the answer to a call. */
  async answer(call: string): Promise<string> {
    this.called = true;
    await this.pc.setRemoteDescription(JSON.parse(call) as RTCSessionDescriptionInit);
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return this.where();
  }

  async accept(answer: string): Promise<void> {
    if (this.pc.signalingState === 'have-local-offer') await this.pc.setRemoteDescription(JSON.parse(answer) as RTCSessionDescriptionInit);
  }

  send(message: Message): void {
    if (this.open) this.channel!.send(JSON.stringify(message));
  }

  /** A picture, in pieces. False when the line is still busy with the last one. */
  sendBytes(bytes: Uint8Array): boolean {
    const channel = this.channel;
    if (!channel || channel.readyState !== 'open' || channel.bufferedAmount > 200_000) return false;
    for (let i = 0; i < bytes.length; i += PIECE) {
      const part = bytes.subarray(i, i + PIECE);
      const piece = new Uint8Array(part.length + 1);
      piece[0] = i + PIECE >= bytes.length ? 1 : 0;
      piece.set(part, 1);
      channel.send(piece);
    }
    return true;
  }

  /** Show the whole screen of this computer too, or stop it (null). The new terms go over the open line. */
  async shareScreen(screen: MediaStream | null): Promise<void> {
    for (const sender of this.pc.getSenders()) this.pc.removeTrack(sender);
    screen?.getVideoTracks().forEach((track) => this.pc.addTrack(track, screen));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    this.send({ t: '_offer', sdp: JSON.stringify(this.pc.localDescription) });
  }

  close(): void {
    if (this.over) return;
    this.over = true;
    window.clearInterval(this.quiet);
    if (this.channel) this.channel.onclose = null;
    this.pc.onconnectionstatechange = null;
    this.pc.close();
    this.on.onScreen?.(null);
    this.on.onOpen(false);
  }

  private use(channel: RTCDataChannel): void {
    this.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      this.lastHeard = Date.now();
      // Both sides say something every few seconds. Silence means that the other
      // one was switched off or left the room, and the browser is slow to notice.
      this.quiet = window.setInterval(() => {
        this.send({ t: '_here' });
        if (Date.now() - this.lastHeard > 25_000) this.close();
      }, 4000);
      // The side that was called reports its line as open a moment too early,
      // and what it says then is lost: it waits for the first word of the other.
      if (this.called) window.setTimeout(this.begin, 1000);
      else this.begin();
    };
    channel.onclose = () => this.close();
    channel.onmessage = (e) => {
      this.lastHeard = Date.now();
      this.begin();
      if (typeof e.data === 'string') void this.hear(e.data);
      else this.collect(new Uint8Array(e.data as ArrayBuffer));
    };
  }

  private readonly begin = () => {
    if (this.ready || this.over) return;
    this.ready = true;
    this.on.onOpen(true);
  };

  private async hear(text: string): Promise<void> {
    let message: Message;
    try {
      message = JSON.parse(text) as Message;
    } catch {
      return;
    }
    if (message.t === '_here') return;
    try {
      if (message.t === '_offer') {
        await this.pc.setRemoteDescription(JSON.parse(String(message.sdp)) as RTCSessionDescriptionInit);
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        this.send({ t: '_answer', sdp: JSON.stringify(this.pc.localDescription) });
        return;
      }
      if (message.t === '_answer') {
        if (this.pc.signalingState === 'have-local-offer') await this.pc.setRemoteDescription(JSON.parse(String(message.sdp)) as RTCSessionDescriptionInit);
        return;
      }
    } catch {
      return; // The shared screen then stays dark; everything else goes on.
    }
    this.on.onMessage(message);
  }

  private collect(piece: Uint8Array): void {
    this.pieces.push(piece.subarray(1));
    if (this.pieces.length * PIECE > MOST_UNPACKED) return this.close();
    if (piece[0] !== 1) return;
    const all = new Uint8Array(this.pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.pieces) {
      all.set(p, at);
      at += p.length;
    }
    this.pieces = [];
    this.on.onBytes?.(all);
  }

  /** Our own address, once the browser has collected the ways to reach it. It gets two seconds for that. */
  private where(): Promise<string> {
    return new Promise((resolve) => {
      const done = () => {
        window.clearTimeout(timer);
        this.pc.onicegatheringstatechange = null;
        resolve(JSON.stringify(this.pc.localDescription));
      };
      const timer = window.setTimeout(done, 2000);
      this.pc.onicegatheringstatechange = () => {
        if (this.pc.iceGatheringState === 'complete') done();
      };
      if (this.pc.iceGatheringState === 'complete') done();
    });
  }
}
