// Shows a live Unreal Engine picture in place of ours, over Pixel Streaming
// (WebRTC), and keeps both sides in step. With no Unreal running nothing changes.
//
// The address is this computer's own unless the person set another with
// localStorage 'techsparx-ue-url'. Messages are data only and never run as code.
export const DEFAULT_URL = 'ws://localhost:8888';
const UI_INTERACTION = 50;       // Pixel Streaming's id for a text message to the game
const MAX_TEXT = 60000;

/** A text message in Pixel Streaming's format: id, length, UTF-16. */
export function packMessage(text, id = UI_INTERACTION) {
  const cut = text.slice(0, MAX_TEXT / 2), view = new DataView(new ArrayBuffer(3 + cut.length * 2));
  view.setUint8(0, id); view.setUint16(1, cut.length, true); for (let i = 0; i < cut.length; i++) view.setUint16(3 + i * 2, cut.charCodeAt(i), true);
  return view.buffer;
}
export function unpackMessage(buffer) { const b = new Uint8Array(buffer); return { id: b[0], text: new TextDecoder('utf-16le').decode(b.subarray(1)) }; }
/** Only an address on this computer or local network over ws, or any over wss. */
export function safeAddress(url) {
  try { const u = new URL(url); if (u.username || u.password) return null; if (u.protocol === 'wss:') return u.href; return u.protocol === 'ws:' && /^(localhost|127\.0\.0\.1|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname) ? u.href : null; } catch { return null; }
}

export class StreamClient {
  constructor(container, { onLive = () => {}, onLost = () => {}, onState = () => {} } = {}) {
    Object.assign(this, { container, onLive, onLost, onState, live: false, socket: null, peer: null, channel: null, tries: 0, last: '', closed: true });
  }
  get address() { let u = DEFAULT_URL; try { u = localStorage.getItem('techsparx-ue-url') || u; } catch { /* storage blocked */ } return safeAddress(u) ?? DEFAULT_URL; }
  /** Looks for Unreal by itself only on this computer, so visitors' machines are never probed. */
  get allowed() { let on = false; try { on = !!localStorage.getItem('techsparx-ue-url'); } catch { /* storage blocked */ } return on || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname); }
  start() { if (!this.allowed || typeof RTCPeerConnection === 'undefined') return false; this.closed = false; this.connect(); return true; }
  connect() {
    if (this.closed) return; let socket;
    try { socket = new WebSocket(this.address); } catch { return this.retry(); }
    this.socket = socket; const giveUp = setTimeout(() => socket.readyState === 0 && socket.close(), 2500);
    socket.onopen = () => { clearTimeout(giveUp); this.tries = 0; this.send({ type: 'listStreamers' }); };
    socket.onmessage = (e) => { if (typeof e.data === 'string') this.signal(e.data).catch((error) => { console.warn('Unreal stream:', error); this.drop(); }); };
    socket.onclose = () => { clearTimeout(giveUp); this.drop(); this.retry(); };
    socket.onerror = () => {};
  }
  retry() { if (this.closed || this.tries >= 3) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.connect(), 4000 * 2 ** this.tries++); }
  send(message) { if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }
  async signal(raw) {
    const m = JSON.parse(raw);
    if (m.type === 'config') this.config = m.peerConnectionOptions ?? {};
    else if (m.type === 'streamerList' && m.ids?.length) this.send({ type: 'subscribe', streamerId: String(m.ids[0]) });
    else if (m.type === 'ping') this.send({ type: 'pong', time: m.time });
    else if (m.type === 'offer') await this.answer(m.sdp);
    else if (m.type === 'iceCandidate' && m.candidate && this.peer) await this.peer.addIceCandidate(m.candidate);
    else if (m.type === 'streamerDisconnected') this.drop();
  }
  async answer(sdp) {
    this.drop(); const peer = (this.peer = new RTCPeerConnection({ iceServers: this.config?.iceServers ?? [] }));
    peer.onicecandidate = ({ candidate }) => candidate && this.send({ type: 'iceCandidate', candidate });
    peer.ontrack = ({ track, streams }) => { if (track.kind === 'video') this.picture(streams[0] ?? new MediaStream([track])); };
    peer.ondatachannel = ({ channel }) => { this.channel = channel; channel.binaryType = 'arraybuffer'; channel.onmessage = ({ data }) => this.hear(data); channel.onopen = () => { this.last = ''; }; };
    peer.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(peer.connectionState)) this.drop(); };
    await peer.setRemoteDescription({ type: 'offer', sdp }); await peer.setLocalDescription(await peer.createAnswer()); this.send({ type: 'answer', sdp: peer.localDescription.sdp });
  }
  /** Our view stays underneath and running until Unreal's first frame is really there. */
  picture(stream) {
    const v = (this.video = document.createElement('video')); v.autoplay = v.playsInline = v.muted = true; v.srcObject = stream;
    v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000;pointer-events:none';
    v.addEventListener('playing', () => { if (this.video !== v || this.live) return; this.live = true; this.container.append(v); this.onLive(); }, { once: true }); v.play().catch(() => {});
  }
  hear(data) { if (!(data instanceof ArrayBuffer) || data.byteLength > 2 * MAX_TEXT) return; const { text } = unpackMessage(data), from = text.indexOf('{'); if (from < 0) return; try { const m = JSON.parse(text.slice(from)); if (m?.techsparx === 1 && m.state && typeof m.state === 'object') this.onState(m.state); } catch { /* not ours */ } }
  /** Sends sliders, camera, character and circuit state, only when something changed. */
  push(state) { if (!this.live || this.channel?.readyState !== 'open' || this.channel.bufferedAmount > 65536) return; const text = JSON.stringify({ techsparx: 1, state }); if (text === this.last) return; this.last = text; this.channel.send(packMessage(text)); }
  drop() { const was = this.live; this.live = false; this.channel = null; if (this.peer) { this.peer.onconnectionstatechange = null; this.peer.close(); this.peer = null; } if (this.video) { this.video.srcObject = null; this.video.remove(); this.video = null; } if (was) this.onLost(); }
  dispose() { this.closed = true; clearTimeout(this.timer); this.drop(); if (this.socket) { this.socket.onclose = null; this.socket.close(); } }
}
