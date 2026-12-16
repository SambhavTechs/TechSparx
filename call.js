// TechSparx voice calls: audio only, straight between browsers (WebRTC), for the people
// in a shared project or a chat with a friend.
//
// Only the introductions go through the TechSparx server, as { t: 'rtc', d } messages on
// the chat's existing socket; the sound itself never does. A server that can pass these
// on says so with voice: true in its hello. Until then, Join Voice explains instead.

const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

const CSS = `
#voiceBar { display: grid; gap: 8px; padding: 8px 12px; border-bottom: 1px solid color-mix(in srgb, var(--muted) 25%, transparent); }
#voiceBar[hidden], #voiceBar [hidden] { display: none !important; }
#voiceFaces { display: flex; flex-wrap: wrap; gap: 10px; }
.voice-face { display: grid; justify-items: center; gap: 3px; width: 54px; font-size: 10.5px; color: var(--muted); }
.voice-face i { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; font-style: normal; font-weight: 700; font-size: 14px;
  color: var(--cyan); background: var(--cyan-soft); box-shadow: 0 0 0 2px transparent; transition: box-shadow .12s; }
.voice-face.speaking i { box-shadow: 0 0 0 2px #23a559, 0 0 12px rgba(35, 165, 89, .75); }
.voice-face.muted i { opacity: .5; }
.voice-face span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#voiceControls { display: flex; gap: 6px; }
#voiceControls .btn, #voiceJoin { height: 30px; padding: 0 10px; font-size: 12px; justify-content: center; }
#voiceControls .btn { flex: 1; }
#voiceControls .btn.on { background: var(--cyan-soft); color: var(--cyan); }
#voiceLeave { color: #ff6b6b; }
#voiceNotice { margin: 0; font-size: 11.5px; color: var(--muted); }
#chatBtn.in-call { box-shadow: 0 0 0 2px #23a559, 0 0 12px rgba(35, 165, 89, .6); }

.vc-intro { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden; }
.vc-intro svg.vc-defs { position: absolute; width: 0; height: 0; }
.vc-strip { position: absolute; left: -6%; right: -6%; top: 50%; height: clamp(120px, 24vh, 230px); transform: translateY(-50%); }
/* The blur and what is drawn on it are clipped separately: a clip-path on a shared parent
   would stop backdrop-filter from seeing the scene behind. */
.vc-glass, .vc-cut { position: absolute; inset: 0; animation: vc-wipe 2150ms cubic-bezier(.7, 0, .2, 1) both; }
.vc-glass { top: 16%; bottom: 16%; -webkit-backdrop-filter: blur(4px) saturate(1.4); backdrop-filter: blur(4px) saturate(1.4); }
.vc-ink { position: absolute; inset: 0; filter: url(#vcTear); }
.vc-ink b { position: absolute; inset: 14% 0; }
.vc-ink b:nth-child(1) { background: #00f0ff; opacity: .14; transform: translate(-6px, -3px); }
.vc-ink b:nth-child(2) { background: #ff2bd6; opacity: .1; transform: translate(6px, 3px); }
.vc-ink b:nth-child(3) { background: linear-gradient(100deg, rgba(212, 255, 0, .58), rgba(57, 255, 20, .66)); box-shadow: 0 0 50px rgba(212, 255, 0, .5); }
.vc-grain { position: absolute; inset: 18% 0; opacity: .22; mix-blend-mode: multiply;
  background: repeating-linear-gradient(to bottom, transparent 0 2px, #000 2px 3px); animation: vc-grain 120ms steps(2) infinite; }
.vc-title { position: absolute; inset: 0; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: clamp(2px, 1vw, 18px);
  padding: 0 7%; white-space: nowrap; font-family: 'Bahnschrift Condensed', 'Roboto Condensed', 'Arial Narrow', Impact, sans-serif;
  font-stretch: condensed; font-weight: 900; font-style: italic; text-transform: uppercase;
  animation: vc-title 2150ms cubic-bezier(.16, 1, .3, 1) both; }
.vc-voice { justify-self: end; font-size: clamp(26px, 7.2vw, 124px); line-height: .9; letter-spacing: -.015em; color: #060900;
  text-shadow: -3px 0 rgba(0, 240, 255, .6), 3px 0 rgba(255, 43, 214, .5), 0 0 26px rgba(234, 255, 112, .9); }
.vc-prism { display: block; width: clamp(64px, 25vh, 240px); max-width: 24vw; aspect-ratio: 1; margin: -3vh 0; }
.vc-badge { justify-self: start; position: relative; overflow: hidden; padding: .34em .62em .3em .5em;
  font-size: clamp(15px, 4vw, 70px); line-height: 1; letter-spacing: .08em;
  background: linear-gradient(100deg, rgba(2, 10, 6, .78), rgba(6, 26, 12, .58));
  clip-path: polygon(7% 0, 100% 0, 100% 72%, 93% 100%, 0 100%, 0 28%);
  box-shadow: inset 0 0 0 1px rgba(234, 255, 112, .55), inset 0 0 26px rgba(57, 255, 20, .35);
  animation: vc-holo 2150ms linear both; }
.vc-badge span { color: rgba(212, 255, 0, .07); -webkit-text-stroke: max(1px, .022em) #eaff70;
  filter: drop-shadow(0 0 5px #d4ff00) drop-shadow(0 0 14px #39ff14); }
.vc-badge::before { content: ''; position: absolute; inset: 0; opacity: .5;
  background:
    linear-gradient(#eaff70 0 0) left 8% top 12% / 18% 2px no-repeat,
    linear-gradient(#eaff70 0 0) right 8% bottom 12% / 30% 2px no-repeat,
    repeating-linear-gradient(to bottom, transparent 0 3px, rgba(212, 255, 0, .13) 3px 4px); }
.vc-badge::after { content: ''; position: absolute; top: -20%; bottom: -20%; left: 0; width: 28%;
  background: linear-gradient(90deg, transparent, rgba(234, 255, 112, .38), transparent);
  animation: vc-scan 1100ms 380ms ease-in-out 2 both; }
@keyframes vc-scan { from { transform: translateX(-130%) skewX(-18deg); } to { transform: translateX(470%) skewX(-18deg); } }
@keyframes vc-holo {
  0%, 11% { opacity: 0; } 12% { opacity: .9; } 13.5% { opacity: .15; } 15% { opacity: 1; } 16.5% { opacity: .45; } 18%, 100% { opacity: 1; }
}
/* 0.3s in from the left, 1.5s held in the middle, 0.35s out to the right */
@keyframes vc-wipe {
  0%     { clip-path: polygon(0 48%, 0 48%, 0 52%, 0 52%); }
  6%     { clip-path: polygon(0 41%, 108% 46%, 100% 56%, 0 60%); }
  14%    { clip-path: polygon(0 0, 115% 0, 100% 100%, 0 100%); }
  83.7%  { clip-path: polygon(0 0, 115% 0, 100% 100%, 0 100%); }
  100%   { clip-path: polygon(115% 0, 115% 0, 100% 100%, 100% 100%); }
}
@keyframes vc-title {
  0%, 4%  { opacity: 0; transform: translateX(-18%) skewX(-14deg) scaleX(1.25); }
  15%     { opacity: 1; transform: translateX(0) skewX(0) scaleX(1); }
  83.7%   { opacity: 1; transform: translateX(2.5%); }
  100%    { opacity: 1; transform: translateX(14%) skewX(-10deg); }
}
@keyframes vc-grain { to { transform: translateY(3px); } }
@media (prefers-reduced-motion: reduce) {
  .vc-ink { filter: none; }
  .vc-glass, .vc-cut, .vc-title { animation: vc-fade 2150ms ease both; }
  .vc-grain, .vc-badge, .vc-badge::after { animation: none; }
  @keyframes vc-fade { 0%, 100% { opacity: 0; } 14%, 84% { opacity: 1; } }
}
`;

let audio = null;
function audioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  audio ??= new AC();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  return audio;
}

// A broadcast sting: a sub-bass drop with three harmonics ringing over it.
function sting() {
  const ctx = audioContext();
  if (!ctx) return;
  const t = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.value = 0.22;
  out.connect(ctx.destination);
  const tone = (type, from, to, at, length, level) => {
    const osc = ctx.createOscillator(), env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t + at);
    osc.frequency.exponentialRampToValueAtTime(to, t + at + length);
    env.gain.setValueAtTime(0.0001, t + at);
    env.gain.exponentialRampToValueAtTime(level, t + at + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t + at + length);
    osc.connect(env).connect(out);
    osc.start(t + at);
    osc.stop(t + at + length + 0.02);
  };
  tone('sine', 120, 38, 0, 0.6, 1);
  tone('sine', 880, 880, 0.12, 0.5, 0.32);
  tone('sine', 1320, 1320, 0.15, 0.42, 0.18);
  tone('triangle', 1760, 1760, 0.18, 0.34, 0.1);
  setTimeout(() => out.disconnect(), 1100);
}

// A glass triangular prism in neon, turning in 3D: six corners, five faces, drawn back to front.
function prism(canvas) {
  const g = canvas.getContext('2d');
  if (!g) return;
  const size = Math.round((canvas.clientWidth || 200) * Math.min(window.devicePixelRatio || 1, 2));
  canvas.width = canvas.height = size;
  const corners = [];
  for (const z of [-0.78, 0.78]) {
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / 3;
      corners.push([Math.cos(a) * 0.82, Math.sin(a) * 0.82, z]);
    }
  }
  const faces = [[0, 1, 2], [3, 5, 4], [0, 3, 4, 1], [1, 4, 5, 2], [2, 5, 3, 0]];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  function frame(now) {
    if (!canvas.isConnected) return;
    const s = still ? 0.6 : (now - start) / 1000;
    // spins up fast, then eases into a steady turn
    const yaw = 0.7 + s * 1.5 + 2.6 * (1 - Math.exp(-s * 3));
    const pitch = -0.42 + Math.sin(s * 1.7) * 0.1;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const pts = corners.map(([x, y, z]) => {
      const x1 = x * cy + z * sy, z1 = z * cy - x * sy;
      const y2 = y * cp - z1 * sp, z2 = z1 * cp + y * sp;
      const k = size * 0.31 * (3.6 / (3.6 + z2));
      return [size / 2 + x1 * k, size / 2 + y2 * k, z2];
    });
    g.clearRect(0, 0, size, size);
    const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    glow.addColorStop(0, 'rgba(234, 255, 112, .55)');
    glow.addColorStop(1, 'rgba(57, 255, 20, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);
    const depth = (f) => f.reduce((n, i) => n + pts[i][2], 0) / f.length;
    g.lineJoin = 'round';
    for (const f of [...faces].sort((p, q) => depth(q) - depth(p))) {
      const near = Math.min(1, Math.max(0, 0.5 - depth(f) * 0.55));
      g.beginPath();
      f.forEach((i, n) => (n ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1])));
      g.closePath();
      g.fillStyle = `rgba(${Math.round(8 + near * 190)}, ${Math.round(40 + near * 215)}, ${Math.round(6 + near * 10)}, ${0.34 + near * 0.3})`;
      g.fill();
      g.shadowColor = '#d4ff00';
      g.shadowBlur = size * 0.07;
      g.strokeStyle = `rgba(244, 255, 170, ${0.45 + near * 0.55})`;
      g.lineWidth = size * (0.008 + near * 0.012);
      g.stroke();
      g.shadowBlur = 0;
    }
    if (!still) requestAnimationFrame(frame);
  }
  frame(start);
}

function intro() {
  document.querySelector('.vc-intro')?.remove();
  const el = document.createElement('div');
  el.className = 'vc-intro';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <svg class="vc-defs"><filter id="vcTear" x="-10%" y="-60%" width="120%" height="220%">
      <feTurbulence type="fractalNoise" baseFrequency="0.006 0.055" numOctaves="3" seed="${1 + Math.floor(Math.random() * 99)}"/>
      <feDisplacementMap in="SourceGraphic" scale="85" xChannelSelector="R" yChannelSelector="G"/>
    </filter></svg>
    <div class="vc-strip">
      <div class="vc-glass"></div>
      <div class="vc-cut">
      <div class="vc-ink"><b></b><b></b><b></b></div>
      <div class="vc-grain"></div>
      <div class="vc-title"><span class="vc-voice">Voice</span><canvas class="vc-prism"></canvas><div class="vc-badge"><span>Activated</span></div></div>
      </div>
    </div>`;
  document.body.append(el);
  prism(el.querySelector('.vc-prism'));
  setTimeout(() => el.remove(), 2150);
}

export function initCall(app, links) {
  const { $ } = app;
  const supported = { room: false, dm: false };
  let call = null;           // { where, id, stream, muted, deaf, peers, meters, self, timer }
  let joining = false;
  let notice = '';

  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));

  const signal = (where, d) => links.send(where, { t: 'rtc', d });
  const myName = () => app.cloud.user()?.display ?? 'Someone';

  function meter(stream) {
    const ctx = audioContext();
    if (!ctx) return null;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);       // listened to only, never played from here
    const data = new Uint8Array(analyser.fftSize);
    return {
      stop: () => source.disconnect(),
      loud() {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += (v - 128) ** 2;
        return Math.sqrt(sum / data.length) > 5;
      },
    };
  }

  function dropPeer(id) {
    const p = call?.peers.get(id);
    if (!p) return;
    call.peers.delete(id);
    p.meter?.stop();
    p.pc.close();
    p.audio.srcObject = null;
    draw();
  }

  function peerFor(id, name, muted = false) {
    let p = call.peers.get(id);
    if (p) return p;
    const mine = call;
    const pc = new RTCPeerConnection(ICE);
    p = { id, name, muted, pc, audio: new Audio(), meter: null, ice: [], speaking: false };
    p.audio.autoplay = true;
    p.audio.muted = call.deaf;
    call.stream.getTracks().forEach((track) => pc.addTrack(track, call.stream));
    pc.onicecandidate = (e) => {
      if (e.candidate && call === mine) signal(mine.where, { kind: 'ice', from: mine.id, to: id, c: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      p.audio.srcObject = stream;
      p.audio.play().catch(() => {});
      p.meter?.stop();
      p.meter = meter(stream);
    };
    pc.onconnectionstatechange = () => {
      if (call !== mine) return;
      if (pc.connectionState === 'failed') {
        app.toast(`Could not connect voice with ${p.name}. Their network may be blocking it.`);
        dropPeer(id);
      }
    };
    call.peers.set(id, p);
    draw();
    return p;
  }

  async function offer(p) {
    await p.pc.setLocalDescription();
    if (call) signal(call.where, { kind: 'desc', from: call.id, to: p.id, name: myName(), sdp: p.pc.localDescription.toJSON() });
  }

  async function receive(where, d) {
    if (!call || call.where !== where || !d || typeof d.from !== 'string' || d.from === call.id) return;
    if (d.to && d.to !== call.id) return;
    const name = String(d.name ?? 'Someone').slice(0, 40);
    try {
      if (d.kind === 'join' || d.kind === 'here') {
        if (!call.peers.has(d.from) && call.peers.size >= 8) return;
        const fresh = !call.peers.has(d.from);
        const p = peerFor(d.from, name, !!d.muted);
        if (d.kind === 'join') signal(where, { kind: 'here', from: call.id, to: d.from, name: myName(), muted: call.muted });
        if (fresh && call.id > d.from) await offer(p);      // one side of each pair makes the offer
      } else if (d.kind === 'desc' && d.sdp) {
        const p = peerFor(d.from, name);
        await p.pc.setRemoteDescription(d.sdp);
        for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c);
        if (d.sdp.type === 'offer') {
          await p.pc.setLocalDescription();
          if (call) signal(where, { kind: 'desc', from: call.id, to: d.from, name: myName(), sdp: p.pc.localDescription.toJSON() });
        }
      } else if (d.kind === 'ice' && d.c) {
        const p = call.peers.get(d.from);
        if (!p) return;
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.c); else p.ice.push(d.c);
      } else if (d.kind === 'mute') {
        const p = call.peers.get(d.from);
        if (p) { p.muted = !!d.muted; draw(); }
      } else if (d.kind === 'leave') dropPeer(d.from);
    } catch (error) {
      console.warn('Voice call message failed', error);
    }
  }

  function unavailable(where) {
    if (!app.cloud.online) return 'Voice needs online accounts, which are not turned on for this copy of TechSparx.';
    if (!navigator.onLine) return 'You are offline. Voice will work again when your internet is back.';
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return 'This browser cannot make voice calls.';
    if (!links.ready(where)) return 'Still connecting to the chat. Try again in a moment.';
    if (!supported[where]) return 'Voice is not switched on on the TechSparx server yet. Text chat still works.';
    return '';
  }

  async function join() {
    if (call || joining) return;
    intro();
    sting();
    const where = links.channel();
    notice = unavailable(where);
    if (notice) return draw();
    joining = true;
    draw();
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    } catch (error) {
      notice = error.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened. Check the microphone permission.';
    }
    joining = false;
    if (!stream) return draw();
    if (!links.ready(where)) {
      stream.getTracks().forEach((t) => t.stop());
      notice = 'The chat disconnected. Try again in a moment.';
      return draw();
    }
    call = {
      where, stream, id: crypto.randomUUID(), muted: false, deaf: false, peers: new Map(),
      self: { meter: meter(stream), speaking: false }, timer: setInterval(listen, 100),
    };
    signal(where, { kind: 'join', from: call.id, name: myName() });
    draw();
  }

  function leave() {
    const c = call;
    if (!c) return;
    signal(c.where, { kind: 'leave', from: c.id });
    for (const id of [...c.peers.keys()]) dropPeer(id);
    call = null;
    clearInterval(c.timer);
    c.self.meter?.stop();
    c.stream.getTracks().forEach((t) => t.stop());
    draw();
  }

  function setMuted(muted) {
    call.muted = muted;
    call.stream.getAudioTracks().forEach((t) => { t.enabled = !muted; });
    signal(call.where, { kind: 'mute', from: call.id, muted });
  }

  function listen() {
    if (!call) return;
    call.self.speaking = !call.muted && !!call.self.meter?.loud();
    for (const p of call.peers.values()) p.speaking = !p.muted && !!p.meter?.loud();
    const [mine, ...rest] = $('#voiceFaces').children;
    mine?.classList.toggle('speaking', call.self.speaking);
    [...call.peers.values()].forEach((p, i) => rest[i]?.classList.toggle('speaking', p.speaking));
  }

  function face(name, muted) {
    const el = document.createElement('div');
    el.className = `voice-face${muted ? ' muted' : ''}`;
    el.append(Object.assign(document.createElement('i'), { textContent: (name || '?')[0].toUpperCase() }),
      Object.assign(document.createElement('span'), { textContent: muted ? `${name} (muted)` : name }));
    return el;
  }

  function draw() {
    $('#voiceBar').hidden = !call && !notice;
    $('#voiceJoin').hidden = !!call;
    $('#voiceJoin').disabled = joining;
    $('#voiceFaces').hidden = $('#voiceControls').hidden = !call;
    $('#voiceNotice').hidden = !notice;
    $('#voiceNotice').textContent = notice;
    $('#chatBtn').classList.toggle('in-call', !!call);
    if (!call) return;
    $('#voiceFaces').replaceChildren(face('You', call.muted), ...[...call.peers.values()].map((p) => face(p.name, p.muted)));
    $('#voiceMute').classList.toggle('on', call.muted);
    $('#voiceMute span').textContent = call.muted ? 'Unmute' : 'Mute';
    $('#voiceDeafen').classList.toggle('on', call.deaf);
    $('#voiceDeafen span').textContent = call.deaf ? 'Undeafen' : 'Deafen';
  }

  $('#voiceJoin').addEventListener('click', join);
  $('#voiceLeave').addEventListener('click', leave);
  $('#voiceMute').addEventListener('click', () => {
    if (!call) return;
    // unmuting while deafened also lets you hear again, as in Discord
    if (call.muted && call.deaf) { call.deaf = false; call.peers.forEach((p) => { p.audio.muted = false; }); }
    setMuted(!call.muted);
    draw();
  });
  $('#voiceDeafen').addEventListener('click', () => {
    if (!call) return;
    call.deaf = !call.deaf;
    call.peers.forEach((p) => { p.audio.muted = call.deaf; });
    if (call.deaf) { call.mutedBefore = call.muted; setMuted(true); } else setMuted(!!call.mutedBefore);
    draw();
  });
  window.addEventListener('pagehide', leave);
  window.addEventListener('offline', () => {
    if (!call) return;
    leave();
    notice = 'You went offline, so the call ended.';
    draw();
  });

  draw();
  return {
    receive,
    hello(where, msg) { supported[where] = msg.voice === true; notice = ''; draw(); },
    lost(where) {
      supported[where] = false;
      if (call?.where === where) leave();
    },
  };
}
