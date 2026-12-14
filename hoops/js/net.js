// Online 1-on-1 through PeerJS (WebRTC data channel). The host runs the game; the guest sends input
// and renders the host's snapshots.
const PREFIX = 'haru-hoops-v1-';

export class Net {
  constructor() { this.peer = null; this.conn = null; this.onData = null; this.onOpen = null; this.onClose = null; this.isHost = false; }

  static code() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }

  host(code) {
    this.isHost = true;
    return new Promise((res, rej) => {
      this.peer = new window.Peer(PREFIX + code, { debug: 0 });
      this.peer.on('open', () => res(code));
      this.peer.on('error', (e) => rej(e));
      this.peer.on('connection', (c) => {
        if (this.conn) { c.close(); return; }
        this.conn = c; this.wire(c);
      });
    });
  }

  join(code) {
    this.isHost = false;
    return new Promise((res, rej) => {
      this.peer = new window.Peer(undefined, { debug: 0 });
      const to = setTimeout(() => rej(Object.assign(new Error('timeout'), { type: 'timeout' })), 25000);
      this.peer.on('error', (e) => { clearTimeout(to); rej(e); });
      this.peer.on('open', () => {
        const c = this.peer.connect(PREFIX + code.toUpperCase(), { reliable: false, serialization: 'json' });
        this.conn = c; this.wire(c, () => { clearTimeout(to); res(); });
      });
    });
  }

  wire(c, opened) {
    c.on('open', () => { opened && opened(); this.onOpen && this.onOpen(); });
    c.on('data', (d) => this.onData && this.onData(d));
    c.on('close', () => { this.onClose && this.onClose(); this.conn = null; });
    c.on('error', () => {});
  }

  send(d) { if (this.conn && this.conn.open) this.conn.send(d); }
  close() { try { this.conn && this.conn.close(); this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } this.conn = null; this.peer = null; }
}
