// "Achievement unlocked": a banner and a short electronic chime when you earn a new badge
// or the next level of one. What has already been announced is kept per account in this
// browser, so each badge is announced once.

const TIERS = ['Bronze', 'Silver', 'Gold', 'Diamond', 'Legend'];
const SHOW_MS = 5200;

export function initAchievements(app, { TRACKS, progress, badgesOf, badgeChip }) {
  /* --------------------------------------------------------------- sound */

  let audio = null;
  // Browsers only allow sound after you have clicked or typed once.
  const wake = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!audio && Ctx) audio = new Ctx();
    if (audio?.state === 'suspended') audio.resume().catch(() => {});
  };
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, wake, { capture: true, passive: true });

  function tone(out, at, from, to, length, type, volume) {
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  // A power-up sweep, a fast rising run of notes, then a shimmer with a little echo.
  function chime() {
    if (audio?.state !== 'running') return;
    const t = audio.currentTime + 0.02;
    const out = audio.createGain(), echo = audio.createDelay(), back = audio.createGain();
    out.gain.value = 0.5;
    echo.delayTime.value = 0.11;
    back.gain.value = 0.32;
    out.connect(audio.destination);
    out.connect(echo).connect(back).connect(echo);
    back.connect(audio.destination);
    tone(out, t, 140, 1400, 0.22, 'sawtooth', 0.09);
    [659, 988, 1319, 1976].forEach((f, i) => tone(out, t + 0.14 + i * 0.07, f, f * 1.01, 0.16, 'square', 0.1));
    for (const f of [1319, 1661, 2637]) tone(out, t + 0.44, f, f, 0.75, 'triangle', 0.12);
  }

  /* -------------------------------------------------------------- banner */

  const queue = [];
  let showing = null, timer = 0;

  function next() {
    if (showing || !queue.length || document.hidden) return;
    const item = queue.shift();
    const box = document.createElement('button');
    box.type = 'button';
    box.className = 'achievement';
    box.setAttribute('role', 'status');
    const text = document.createElement('span');
    for (const [tag, words] of [['small', item.heading], ['b', item.name], ['em', item.detail]]) {
      const node = document.createElement(tag);
      node.textContent = words;
      text.append(node);
    }
    box.append(badgeChip(item.badge, true), text);
    showing = box;
    const leave = () => {
      if (showing !== box) return;
      clearTimeout(timer);
      box.classList.add('leaving');
      setTimeout(() => { box.remove(); showing = null; next(); }, 320);
    };
    box.addEventListener('click', () => { leave(); app.profile?.open(); });
    document.body.append(box);
    chime();
    timer = setTimeout(leave, SHOW_MS);
  }
  document.addEventListener('visibilitychange', next);

  /* ------------------------------------------------------------ checking */

  const storeKey = () => `techsparx.badges.${app.cloud.user()?.key}`;
  const load = () => { try { return JSON.parse(localStorage.getItem(storeKey())); } catch { return null; } };

  // p is your own profile, with up-to-date counts.
  function check(p) {
    if (!app.cloud.user()) return;
    const before = load();
    const now = { tiers: { ...before?.tiers }, roles: [...(before?.roles ?? [])] };
    const earned = badgesOf(p);
    const fresh = [];
    for (const track of TRACKS) {
      const { tier } = progress(track, p.stats);
      const had = before?.tiers?.[track.id] ?? -1;
      if (tier <= had) continue;
      now.tiers[track.id] = tier;
      const [need, name] = track.tiers[tier];
      fresh.push({ badge: earned.find((b) => b.icon === track.id), name,
        heading: had < 0 ? 'Achievement unlocked' : 'Level up',
        detail: `${TIERS[tier]}: ${track.unit(need)}${track.id === 'build' ? ' building' : ''}` });
    }
    for (const badge of earned) {
      if (!['role-admin', 'role-beta', 'early'].includes(badge.cls) || now.roles.includes(badge.cls)) continue;
      now.roles.push(badge.cls);
      const [name, detail] = badge.tip.split(': ');
      fresh.push({ badge, name, detail, heading: 'Achievement unlocked' });
    }
    try { localStorage.setItem(storeKey(), JSON.stringify(now)); } catch { return; }   // cannot remember: stay quiet
    // The first time on this browser, badges you already have are noted, not announced.
    if (!before) return;
    queue.push(...fresh);
    next();
  }

  app.userHooks.push(() => { queue.length = 0; clearTimeout(timer); showing?.remove(); showing = null; });

  return { check };
}
