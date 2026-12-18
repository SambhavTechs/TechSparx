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
.voice-face i { position: relative; overflow: hidden; }
.voice-face i img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: cover; }
.voice-face i img.cropped { height: auto; max-width: none; object-fit: fill; }
.voice-face i img[hidden] { display: none; }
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

/* The intro is the film from the TechSparx boot screen, in neon green. */
@property --vc-wrap { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
.vc-intro { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden; animation: vc-out 1500ms ease both; }
/* a semi-opaque neon tint over the blurred app, wiping in left to right behind a slanted lit edge */
.vc-tint { position: absolute; inset: 0; background: linear-gradient(100deg, rgba(16, 34, 4, .62), rgba(30, 52, 6, .62));
  -webkit-backdrop-filter: blur(7px) saturate(1.25); backdrop-filter: blur(7px) saturate(1.25);
  clip-path: polygon(0 0, 0 0, -20% 100%, -20% 100%); animation: vc-tint 460ms cubic-bezier(.5, 0, .2, 1) forwards; }
@keyframes vc-tint { to { clip-path: polygon(0 0, 120% 0, 100% 100%, -20% 100%); } }
.vc-edge { position: absolute; top: -10%; bottom: -10%; left: 0; width: 12px; transform: translateX(-10vw) skewX(-19deg);
  background: linear-gradient(90deg, transparent, #eaff70 40%, #39ff14 60%, transparent); box-shadow: 0 0 26px 6px rgba(212, 255, 0, .55);
  animation: vc-edge 460ms cubic-bezier(.5, 0, .2, 1) forwards; }
@keyframes vc-edge { to { transform: translateX(110vw) skewX(-19deg); opacity: .0; } }
@keyframes vc-out { 0% { opacity: 1; } 80% { opacity: 1; } 100% { opacity: 0; } }
.vc-wrap { position: absolute; inset: 0; --vc-wrap: 0deg;
  -webkit-mask: conic-gradient(from 180deg, #000 var(--vc-wrap), transparent calc(var(--vc-wrap) + 80deg)), conic-gradient(from 180deg, transparent calc(280deg - var(--vc-wrap)), #000 calc(360deg - var(--vc-wrap)));
  mask: conic-gradient(from 180deg, #000 var(--vc-wrap), transparent calc(var(--vc-wrap) + 80deg)), conic-gradient(from 180deg, transparent calc(280deg - var(--vc-wrap)), #000 calc(360deg - var(--vc-wrap)));
  animation: vc-wrap .7s cubic-bezier(.3, .1, .2, 1) .05s forwards; }
.vc-wrap.open { -webkit-mask: none; mask: none; }
@keyframes vc-wrap { to { --vc-wrap: 200deg; } }
.vc-wrap canvas { position: absolute; inset: 0; width: 100%; height: 100%; will-change: opacity; }
.vc-wrap canvas + canvas { opacity: 0; animation: vc-shift 1.3s ease-in-out infinite alternate; }
@keyframes vc-shift { to { opacity: 1; } }
.vc-pane { position: fixed; overflow: hidden; mix-blend-mode: screen; opacity: 0; contain: paint; }
.vc-pane::after { content: ''; position: absolute; inset: 0; border: 1px solid rgba(234, 255, 170, .85); border-radius: inherit;
  box-shadow: inset 0 0 14px rgba(57, 255, 20, .45), inset 0 0 2px rgba(212, 255, 0, .9); }
.vc-band { position: absolute; top: 0; bottom: 0; left: 0; width: 190px; will-change: transform;
  background: linear-gradient(90deg, transparent, rgba(57, 255, 20, .22) 22%, rgba(57, 255, 20, .5) 38%, rgba(244, 255, 200, .92) 50%, rgba(212, 255, 0, .5) 62%, transparent); }

.vc-title { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%);
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: clamp(2px, 1vw, 18px);
  padding: 0 6%; white-space: nowrap; font-family: 'Bahnschrift Condensed', 'Roboto Condensed', 'Arial Narrow', Impact, sans-serif;
  font-stretch: condensed; font-weight: 900; font-style: italic; text-transform: uppercase;
  animation: vc-title 1500ms cubic-bezier(.16, 1, .3, 1) both; }
@keyframes vc-title {
  0%, 6% { opacity: 0; translate: -5% 0; }
  20%    { opacity: 1; translate: 0 0; }
  72%    { opacity: 1; translate: 1% 0; }
  88%, 100% { opacity: 0; translate: 6% 0; }
}
.vc-voice { justify-self: end; font-size: clamp(26px, 7.2vw, 124px); line-height: .9; letter-spacing: -.015em; color: #f2ffd0;
  text-shadow: 0 0 10px #d4ff00, 0 0 28px #39ff14, 0 0 60px rgba(57, 255, 20, .7), 0 2px 10px rgba(0, 0, 0, .6); }
.vc-prism { display: block; width: clamp(64px, 25vh, 240px); max-width: 24vw; aspect-ratio: 1; }
.vc-badge { justify-self: start; position: relative; overflow: hidden; padding: .34em .62em .3em .5em;
  font-size: clamp(15px, 4vw, 70px); line-height: 1; letter-spacing: .08em;
  background: linear-gradient(100deg, rgba(2, 10, 6, .72), rgba(6, 26, 12, .5));
  clip-path: polygon(7% 0, 100% 0, 100% 72%, 93% 100%, 0 100%, 0 28%);
  box-shadow: inset 0 0 0 1px rgba(234, 255, 112, .55), inset 0 0 26px rgba(57, 255, 20, .35); }
.vc-badge span { color: rgba(212, 255, 0, .07); -webkit-text-stroke: max(1px, .022em) #eaff70;
  filter: drop-shadow(0 0 5px #d4ff00) drop-shadow(0 0 14px #39ff14); }
.vc-badge::before { content: ''; position: absolute; inset: 0; opacity: .5;
  background:
    linear-gradient(#eaff70 0 0) left 8% top 12% / 18% 2px no-repeat,
    linear-gradient(#eaff70 0 0) right 8% bottom 12% / 30% 2px no-repeat,
    repeating-linear-gradient(to bottom, transparent 0 3px, rgba(212, 255, 0, .13) 3px 4px); }
.vc-badge::after { content: ''; position: absolute; top: -20%; bottom: -20%; left: 0; width: 28%;
  background: linear-gradient(90deg, transparent, rgba(234, 255, 112, .38), transparent);
  animation: vc-scan 600ms 350ms ease-in-out 1 both; }
@keyframes vc-scan { from { transform: translateX(-130%) skewX(-18deg); } to { transform: translateX(470%) skewX(-18deg); } }
@media (prefers-reduced-motion: reduce) {
  .vc-wrap { -webkit-mask: none; mask: none; animation: none; }
  .vc-wrap canvas + canvas, .vc-badge::after { animation: none; }
  .vc-tint { animation: none; clip-path: none; }
  .vc-edge { display: none; }
  .vc-title { animation: none; }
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

// Paints the light around the edges of the screen once, the same way the boot screen does:
// a wide glow, denser light near the edge and a bright ribbon on it, in two shifted colorings.
function paintFilm(canvases) {
  const w = Math.max(innerWidth, 1), h = Math.max(innerHeight, 1);
  const mask = document.createElement('canvas');
  mask.width = w; mask.height = h;
  const m = mask.getContext('2d');
  if (!m || !m.createConicGradient) return;
  const frame = (feather, strength) => {
    m.globalAlpha = strength;
    for (const [dx, dy] of [[w, 0], [0, h]]) {
      const f = Math.min(feather / (dx || dy), 0.45);
      const g = m.createLinearGradient(0, 0, dx, dy);
      for (let k = 0; k <= 10; k++) {
        const s = k / 10, a = Math.exp(-2.6 * s * s) * Math.pow(1 - s, 0.7);
        g.addColorStop(f * s, `rgba(0,0,0,${a.toFixed(3)})`);
        g.addColorStop(1 - f * s, `rgba(0,0,0,${a.toFixed(3)})`);
      }
      m.fillStyle = g;
      m.fillRect(0, 0, w, h);
    }
  };
  frame(210, 0.85);
  frame(56, 0.9);
  frame(16, 1);
  const colors = ['#39ff14', '#d4ff00', '#00ff85', '#eaffb0', '#39ff14', '#d4ff00', '#00ff85', '#eaffb0', '#39ff14'];
  const stops = [0, 0.14, 0.27, 0.36, 0.48, 0.61, 0.73, 0.84, 1];
  [0, 65].forEach((phase, i) => {
    const c = canvases[i];
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const g = x.createConicGradient((phase - 90) * Math.PI / 180, w / 2, h / 2);
    colors.forEach((color, k) => g.addColorStop(stops[k], color));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(mask, 0, 0);
  });
}

// A slanted light sweeping left to right across each panel, its edge lighting up.
function sweepPanels(layer) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const sel of ['#topbar', '#library', '#tools', '#viewButtons', '#inspector', '#chatPanel']) {
    const el = document.querySelector(sel);
    if (!el || !el.offsetWidth || !el.animate) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const delay = 80 + Math.round(360 * (r.left + r.top * 0.8) / Math.max(innerWidth, 1));
    const pane = document.createElement('div');
    pane.className = 'vc-pane';
    pane.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${getComputedStyle(el).borderRadius}`;
    const band = document.createElement('i');
    band.className = 'vc-band';
    pane.append(band);
    layer.append(pane);
    const time = 520 + Math.min(r.width, 1400) * 0.2;
    pane.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }],
      { duration: time, delay, easing: 'ease-out', fill: 'both' });
    const lean = Math.tan(18 * Math.PI / 180) * r.height / 2;
    band.animate([{ transform: `translate3d(${-(200 + lean)}px, 0, 0) skewX(-18deg)` }, { transform: `translate3d(${r.width + lean + 10}px, 0, 0) skewX(-18deg)` }],
      { duration: time * 0.85, delay: delay + 40, easing: 'cubic-bezier(.45, 0, .2, 1)', fill: 'both' });
  }
}

function intro() {
  document.querySelector('.vc-intro')?.remove();
  const el = document.createElement('div');
  el.className = 'vc-intro';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `
    <div class="vc-tint"></div><i class="vc-edge"></i>
    <div class="vc-wrap"><canvas></canvas><canvas></canvas></div>
    <div class="vc-title"><span class="vc-voice">Voice</span><canvas class="vc-prism"></canvas><div class="vc-badge"><span>Activated</span></div></div>`;
  const wrap = el.querySelector('.vc-wrap');
  paintFilm(wrap.querySelectorAll('canvas'));
  wrap.addEventListener('animationend', (e) => { if (e.animationName === 'vc-wrap') wrap.classList.add('open'); });
  document.body.append(el);
  sweepPanels(el);
  prism(el.querySelector('.vc-prism'));
  setTimeout(() => el.remove(), 1500);           // the whole intro lasts 1.5 seconds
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
  // Profile photos are looked up on the server by name, so they show whatever version the
  // other person's page is running; one sent with their introduction fills in until then.
  // The picture's address is always built here, from these three checked values.
  const cleanPhoto = (p) => (p && /^[0-9a-f]{32}$/.test(p.uid) && Number.isSafeInteger(p.av) && p.av > 0
    ? { uid: p.uid, av: p.av, crop: /^[\d.,-]{0,100}$/.test(p.crop ?? '') ? String(p.crop ?? '') : '' } : null);
  const found = new Map();   // lower-case name -> photo, or null for someone without one
  const asking = new Set();
  let mine = null;           // my photo as the server last told it
  const myPhoto = () => {
    const me = app.cloud.profile?.();
    return cleanPhoto({ uid: me?.uid, av: me?.avatarV, crop: me?.avatarCrop }) ?? mine;
  };
  async function findMine() {
    try {
      const me = await app.cloud.call('me');
      mine = cleanPhoto({ uid: me.uid, av: me.avatarV, crop: me.avatarCrop });
      draw();
    } catch (error) {
      console.warn('Could not load your photo for the call', error);
    }
  }
  function photoOf(p) {
    const key = String(p.name).toLowerCase();
    if (!found.has(key) && !asking.has(key)) {
      asking.add(key);
      app.cloud.call('friendsearch', { q: key }).then((r) => {
        const who = r.users?.find((u) => String(u.name).toLowerCase() === key);
        found.set(key, who ? cleanPhoto({ uid: who.uid, av: who.avatarV, crop: who.avatarCrop }) : null);
      }).catch((error) => {
        console.warn('Could not load a photo for the call', error);
        found.set(key, null);
      }).finally(() => { asking.delete(key); draw(); });
    }
    return found.get(key) ?? p.photo;
  }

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
    if (call) signal(call.where, { kind: 'desc', from: call.id, to: p.id, name: myName(), photo: myPhoto(), sdp: p.pc.localDescription.toJSON() });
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
        p.photo = cleanPhoto(d.photo);
        draw();
        if (d.kind === 'join') signal(where, { kind: 'here', from: call.id, to: d.from, name: myName(), photo: myPhoto(), muted: call.muted });
        if (fresh && call.id > d.from) await offer(p);      // one side of each pair makes the offer
      } else if (d.kind === 'desc' && d.sdp) {
        const p = peerFor(d.from, name);
        if (d.photo) { p.photo = cleanPhoto(d.photo); draw(); }
        await p.pc.setRemoteDescription(d.sdp);
        for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c);
        if (d.sdp.type === 'offer') {
          await p.pc.setLocalDescription();
          if (call) signal(where, { kind: 'desc', from: call.id, to: d.from, name: myName(), photo: myPhoto(), sdp: p.pc.localDescription.toJSON() });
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
    signal(where, { kind: 'join', from: call.id, name: myName(), photo: myPhoto() });
    found.clear();           // photos may have changed since the last call
    mine = null;
    findMine();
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

  function face(name, muted, photo) {
    const el = document.createElement('div');
    el.className = `voice-face${muted ? ' muted' : ''}`;
    const circle = Object.assign(document.createElement('i'), { textContent: (name || '?')[0].toUpperCase() });
    if (photo && app.profile) {
      const img = Object.assign(document.createElement('img'), { alt: '' });
      app.profile.place(img, app.profile.imageUrl(photo.uid, 'avatar', photo.av), photo.crop);
      circle.append(img);
    }
    el.append(circle, Object.assign(document.createElement('span'), { textContent: muted ? `${name} (muted)` : name }));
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
    $('#voiceFaces').replaceChildren(face('You', call.muted, myPhoto()), ...[...call.peers.values()].map((p) => face(p.name, p.muted, photoOf(p))));
    $('#voiceMute').classList.toggle('on', call.muted);
    $('#voiceMute span').textContent = call.muted ? 'Unmute' : 'Mute';
    $('#voiceDeafen').classList.toggle('on', call.deaf);
    $('#voiceDeafen span').textContent = call.deaf ? 'Undeafen' : 'Deafen';
  }

  $('#voiceJoin').addEventListener('click', join);
  $('#voiceLeave').addEventListener('click', leave);
  $('#voiceMute').addEventListener('click', () => {
    if (!call) return;
    // unmuting while deafened also lets you hear again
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
