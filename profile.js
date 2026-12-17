// TechSparx profiles: a Discord-style card for every account, with badges.
//
// The card shows a banner, the person's face and name, their role, an "about me",
// when they joined, four counts, and badges. Badges come in tiers (bronze, silver,
// gold, diamond, legend) for four milestones:
//   hours spent building, shared projects built with others, chat messages, friends
// plus role badges (Admin, Beta Tester) and Early Builder for the first members.
//
// Building time is measured here: a second counts when TechSparx is the tab in front
// and was used (mouse, keys, scroll) in the last two minutes. It is sent to the server
// every few minutes. Messages and shared projects are counted by the server's chat
// rooms, and friends are counted from the friend list.
//
// Everyone can also upload a profile photo and a banner picture (animated GIFs stay
// animated), and pick one of 12 profile effects (profile-effects.js) that play over
// their card.
import { EFFECTS, play } from './profile-effects.js';
import { shrinkGif } from './gif.js';
import { initAchievements } from './achievements.js';

const IDLE_MS = 2 * 60 * 1000;      // no input for this long = not building
const REPORT_EVERY = 300;           // seconds of building per report
const EARLY_UNTIL = Date.UTC(2027, 6, 1);   // accounts made before July 2027

const ICON = {
  build: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  shares: '<circle cx="9" cy="9" r="3"/><circle cx="17" cy="10" r="2.4"/><path d="M3 19c0-3.3 2.7-5 6-5s6 1.7 6 5M15.5 14.6c2.9.1 5.5 1.3 5.5 4.4"/>',
  messages: '<path d="M4 5h16v11H10l-6 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  friends: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20z"/>',
  admin: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  beta: '<path d="M9 3h6M10 3v6l-5.4 9.2A2 2 0 0 0 6.3 21h11.4a2 2 0 0 0 1.7-2.8L14 9V3"/><path d="M7.5 15h9"/>',
  early: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

const TIER_NAMES = ['Bronze', 'Silver', 'Gold', 'Diamond', 'Legend'];

// The milestone badges. value() turns the counts into the number the tiers are about.
export const TRACKS = [
  { id: 'build', label: 'Hours building', value: (s) => s.buildSeconds / 3600, unit: (n) => hours(n),
    tiers: [[1, 'First Hour'], [10, 'Builder'], [50, 'Master Builder'], [100, 'Architect'], [500, 'Legend Builder']] },
  { id: 'shares', label: 'Built together', value: (s) => s.shares, unit: (n) => `${n} shared project${n === 1 ? '' : 's'}`,
    tiers: [[1, 'Team Player'], [5, 'Collaborator'], [25, 'Crew Captain'], [100, 'Studio Lead']] },
  { id: 'messages', label: 'Messages sent', value: (s) => s.messages, unit: (n) => `${n.toLocaleString()} message${n === 1 ? '' : 's'}`,
    tiers: [[10, 'Chatty'], [100, 'Talker'], [1000, 'Storyteller'], [5000, 'Voice of TechSparx']] },
  { id: 'friends', label: 'Friends', value: (s) => s.friends, unit: (n) => `${n} friend${n === 1 ? '' : 's'}`,
    tiers: [[1, 'First Friend'], [5, 'Friendly'], [25, 'Popular'], [100, 'Superstar']] },
];

function hours(h) {
  if (h < 1) return `${Math.floor(h * 60)} min`;
  if (Number.isInteger(h)) return `${h} h`;
  return `${h < 10 ? (Math.floor(h * 10) / 10).toFixed(1) : Math.floor(h)} h`;
}

// How far along one milestone track someone is: the tier reached (-1 for none) and the next.
export function progress(track, stats) {
  const n = track.value(stats);
  let tier = -1;
  track.tiers.forEach(([need], i) => { if (n >= need) tier = i; });
  return { n, tier, next: track.tiers[tier + 1] ?? null };
}

// Every badge a profile has earned, most special first.
export function badgesOf(p) {
  const list = [];
  if (p.role === 'admin') list.push({ icon: 'admin', cls: 'role-admin', tip: p.head ? 'Head admin: runs TechSparx' : 'Admin: helps run TechSparx' });
  if (p.role === 'admin' || p.role === 'beta_tester') list.push({ icon: 'beta', cls: 'role-beta', tip: 'Beta Tester: tries new features first' });
  if (p.created && p.created < EARLY_UNTIL) list.push({ icon: 'early', cls: 'early', tip: 'Early Builder: joined in the first months of TechSparx' });
  for (const track of TRACKS) {
    const { tier } = progress(track, p.stats);
    if (tier < 0) continue;
    const [need, name] = track.tiers[tier];
    list.push({ icon: track.id, cls: `t${tier}`, tip: `${name} (${TIER_NAMES[tier]}): ${track.unit(need)}${track.id === 'build' ? ' building' : ''}` });
  }
  return list;
}

export function initProfile(app) {
  const { $, $$ } = app;
  const cloud = app.cloud;

  /* ------------------------------------------------------- building time */

  let lastInput = 0;
  let pending = 0;                  // building seconds not yet sent
  let serverOld = false;            // the Worker has not been updated for profiles
  const used = () => { lastInput = Date.now(); };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'pointermove']) addEventListener(type, used, { passive: true, capture: true });

  setInterval(() => {
    if (!cloud.online || !cloud.user() || serverOld || document.hidden || Date.now() - lastInput > IDLE_MS) return;
    pending++;
    if (pending >= REPORT_EVERY) report();
  }, 1000);

  let reporting = false;
  async function report() {
    if (!pending || reporting || !cloud.user() || serverOld) return;
    const seconds = Math.min(pending, 600);
    pending -= seconds;
    reporting = true;
    try {
      const r = await cloud.call('buildtime', { seconds });
      if (shown?.me) { shown.stats.buildSeconds = r.buildSeconds; draw(); }
      const mine = seen.get('me');
      if (mine) { mine.stats.buildSeconds = r.buildSeconds; announce(); }
    } catch (error) {
      if (/not found/i.test(error.message)) serverOld = true;
      else pending = Math.min(pending + seconds, 600);        // try again next time
    } finally {
      reporting = false;
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) report(); });
  app.userHooks.push((user) => {
    pending = 0;
    serverOld = false;
    close();
    seen.clear();
    // Fetch your own card ahead of time, so the first click is instant.
    if (user && cloud.online) setTimeout(() => { if (cloud.user()) fetchProfile().catch(() => {}); }, 600);
  });

  /* ---------------------------------------------------------------- card */

  let shown = null;                 // the profile on screen
  let editing = false;
  let fx = null;                    // the effect playing over the card
  let previews = [];                // the little effect previews while editing
  let pickedEffect = '';

  // Profile photos and banners live on the server at /img/<uid>/<kind>; v changes the
  // link whenever the picture changes, so browsers can keep them for good.
  const imageUrl = (uid, kind, v) => `${cloud.url}/img/${uid}/${kind}?v=${v}`;
  const BANNERS = ['#ff5fa2', '#b58cff', '#5b7cff', '#3ec6ff', '#3ee6b0', '#7be36b', '#ffb547', '#ff7a59', '#46506a'];
  const hue = (uid) => [...String(uid)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  // A chosen banner colour, or (with none chosen) one made from the person's own colour.
  function bannerStyle(color, uid) {
    if (color) return `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 45%, #0b0f18))`;
    const h = hue(uid);
    return `linear-gradient(135deg, hsl(${h} 70% 58%), hsl(${(h + 50) % 360} 60% 32%))`;
  }

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label, className, onClick) => {
    const b = el('button', `btn ${className}`);
    b.type = 'button';
    b.append(el('span', '', label));
    b.addEventListener('click', onClick);
    return b;
  };
  const message = (text, good = false) => {
    $('#profileMessage').textContent = text;
    $('#profileMessage').classList.toggle('good', good);
  };
  function badgeChip(b, big = false) {
    const chip = el('span', `pbadge ${b.cls}${big ? ' big' : ''}`);
    chip.innerHTML = svg(b.icon);
    chip.dataset.tip = b.tip;
    chip.setAttribute('aria-label', b.tip);
    chip.setAttribute('role', 'img');
    return chip;
  }
  function ago(t) {
    if (!t) return 'Not seen yet';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 60) return `Seen ${Math.max(1, m)} min ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `Seen ${h} h ago` : `Seen ${Math.round(h / 24)} days ago`;
  }

  function draw() {
    const p = shown;
    if (!p) return;
    const stats = p.me ? { ...p.stats, buildSeconds: p.stats.buildSeconds + pending } : p.stats;
    const view = { ...p, stats };
    const h = hue(p.uid);
    $('#profileBanner').style.background = bannerStyle(editing ? pickedBanner : p.banner, p.uid);
    const face = $('#profileAvatar');
    face.firstChild.textContent = (p.name || '?')[0].toUpperCase();
    face.style.background = `hsl(${h} 80% 68%)`;
    face.classList.toggle('online', !!p.online);
    place($('#profileAvatarImg'), p.avatarV && (app.imageUrl ?? imageUrl)(p.uid, 'avatar', p.avatarV), p.avatarCrop);
    place($('#profileBannerImg'), p.bannerV && (app.imageUrl ?? imageUrl)(p.uid, 'banner', p.bannerV), p.bannerCrop, ratioOf($('#profileBanner')));
    fx?.set(editing ? pickedEffect : p.effect);

    $('#profileBadges').replaceChildren(...badgesOf(view).map((b) => badgeChip(b)));
    const name = $('#profileName');
    name.replaceChildren(document.createTextNode(p.name));
    if (p.role === 'admin') name.append(el('small', 'role-badge admin', p.head ? 'HEAD ADMIN' : 'ADMIN'));
    else if (p.role === 'beta_tester') name.append(el('small', 'role-badge beta', 'BETA'));
    $('#profileStatus').textContent = p.me ? 'This is you' : p.online ? 'Online now' : ago(p.lastSeen);
    $('#profileStatus').classList.toggle('online', !!p.online && !p.me);

    $('#profileBio').textContent = p.bio || (p.me ? 'Nothing here yet. Use Edit Profile to say something about yourself.' : 'Nothing here yet.');
    $('#profileBio').classList.toggle('empty', !p.bio);
    $('#profileSince').textContent = p.created ? new Date(p.created).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';

    $('#profileStats').classList.toggle('waiting', !!p.waiting);
    $('#profileStats').replaceChildren(...TRACKS.map((t) => {
      const tile = el('div', 'pstat');
      const icon = el('span', 'pstat-icon');
      icon.innerHTML = svg(t.id);
      const n = t.value(stats);
      tile.append(icon, el('b', '', t.id === 'build' ? hours(n) : n.toLocaleString()), el('small', '', t.label));
      return tile;
    }));

    $('#profileTracks').replaceChildren(...TRACKS.map((t) => {
      const { n, tier, next } = progress(t, stats);
      const row = el('div', 'ptrack');
      const chip = badgeChip({ icon: t.id, cls: tier < 0 ? 'locked' : `t${tier}`, tip: tier < 0 ? `Not earned yet: ${t.tiers[0][1]} at ${t.unit(t.tiers[0][0])}` : `${t.tiers[tier][1]} (${TIER_NAMES[tier]})` }, true);
      const info = el('div', 'ptrack-info');
      const top = el('div', 'ptrack-top');
      top.append(el('b', '', tier < 0 ? t.label : t.tiers[tier][1]), el('small', '', t.unit(t.id === 'build' ? n : Math.floor(n))));
      const bar = el('div', 'pbar');
      const fill = el('i', tier < 0 ? '' : `t${tier}`);
      const from = tier < 0 ? 0 : t.tiers[tier][0];
      fill.style.width = `${next ? Math.max(3, Math.min(100, ((n - from) / (next[0] - from)) * 100)) : 100}%`;
      bar.append(fill);
      const pips = el('div', 'ppips');
      t.tiers.forEach(([need, label], i) => {
        const pip = el('span', i <= tier ? `on t${i}` : '');
        pip.dataset.tip = `${label} (${TIER_NAMES[i]}): ${t.unit(need)}`;
        pips.append(pip);
      });
      info.append(top, bar, el('small', 'ptrack-next', next ? `Next: ${next[1]} at ${t.unit(next[0])}` : 'Every tier earned!'), pips);
      row.append(chip, info);
      return row;
    }));

    $('#profileAdmin').hidden = !(p.me && cloud.can?.('admin')) || editing;
    const actions = [];
    if (!p.me && cloud.can?.('admin') && (p.avatarV || p.bannerV)) {
      actions.push(button('Remove their pictures', 'danger', async () => {
        if (!confirm(`Remove ${p.name}'s profile photo and banner picture?`)) return;
        try { await cloud.call('adminclearimages', { uid: p.uid }); p.avatarV = p.bannerV = 0; draw(); message('Pictures removed.', true); } catch (error) { message(error.message); }
      }));
    }
    if (p.me) {
      const edit = button('Edit Profile', 'accent', () => startEdit());
      edit.disabled = !!p.waiting;            // never save over words that have not arrived yet
      actions.push(edit, button('Account Settings', '', () => { close(); cloud.openAccount(); }));
    }
    else if (p.friend) actions.push(button(`Message ${p.name}`, 'accent', async () => {
      try { await app.collab.openDirect({ uid: p.uid, name: p.name, role: p.role, online: p.online }); close(); } catch (error) { message(error.message); }
    }));
    else actions.push(button('Add Friend', 'accent', async () => {
      try {
        const r = await cloud.call('friendrequest', { to: p.uid });
        message(r.friends ? `You and ${p.name} are friends now.` : `Friend request sent to ${p.name}.`, true);
        app.friends?.refresh();
      } catch (error) { message(error.message); }
    }));
    $('#profileActions').replaceChildren(...actions);
    $('#profileView').hidden = editing;
    $('#profileEdit').hidden = !editing;
  }

  /* -------------------------------------------------------------- editing */

  let pickedBanner = '';
  function startEdit() {
    editing = true;
    pickedBanner = shown.banner;
    pickedEffect = shown.effect;
    $('#profileBioInput').value = shown.bio;
    drawSwatches();
    drawEffects();
    message('');
    // An old server cannot keep pictures or effects: say so at the top. Effects can still be tried.
    $('#profileOld').hidden = !shown.old;
    for (const id of ['#profilePhotoBtn', '#profilePhotoRemove', '#profileBannerBtn', '#profileBannerRemove']) $(id).classList.toggle('profile-edit-locked', !!shown.old);
    draw();
    if (shown.old) $('#profileScroll').scrollTop = 0; else $('#profileBioInput').focus();
  }
  function stopEdit() {
    editing = false;
    previews.forEach((p) => p.stop());
    previews = [];
    $('#profileEffects').replaceChildren();
  }


  // The effect choices, each with a small live preview.
  function drawEffects() {
    previews.forEach((p) => p.stop());
    previews = [];
    $('#profileEffects').replaceChildren(...[{ id: '', name: 'None', tip: 'No effect.' }, ...EFFECTS].map((e) => {
      const tile = el('button', `effect-tile${e.id === pickedEffect ? ' chosen' : ''}`);
      tile.type = 'button';
      tile.dataset.tip = e.tip;
      tile.dataset.effect = e.id;
      const canvas = el('canvas');
      tile.append(el('i', 'dot'), canvas, el('b', '', e.name));
      if (e.id) previews.push(play(canvas, e.id, (w, h) => ({ x: w / 2, y: h * 0.4, r: 13 })));
      tile.addEventListener('click', () => {
        pickedEffect = e.id;
        $$('#profileEffects .effect-tile').forEach((t) => t.classList.toggle('chosen', t.dataset.effect === e.id));
        fx?.set(e.id);
      });
      return tile;
    }));
  }

  /* ------------------------------------------------------------ pictures */

  const LIMITS = { avatar: 1024 * 1024, banner: 3 * 1024 * 1024 };
  const OUT = { avatar: [256, 256], banner: [1100, 300] };      // the banner is 11 : 3, like on the card
  const readAsDataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('That file could not be read.'));
    reader.readAsDataURL(blob);
  });
  const sizeOf = (dataUrl) => Math.floor((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);

  // Shows a picture in a box. crop ('x,y,w,r', for GIFs) says which part of the picture
  // fills the box: its left and top and width as parts of the picture, and the picture's
  // height / width. boxRatio is the box's height / width.
  function place(img, src, crop = '', boxRatio = 1) {
    img.onerror = () => { img.hidden = true; };          // a picture that will not load just disappears
    img.hidden = !src;
    if (src && img.getAttribute('src') !== src) img.src = src;
    if (!src) img.removeAttribute('src');
    const [x, y, w, r] = String(crop).split(',').map(Number);
    const cropped = !!(src && w > 0 && r > 0);
    img.classList.toggle('cropped', cropped);
    img.style.width = cropped ? `${100 / w}%` : '';
    img.style.left = cropped ? `${(-x / w) * 100}%` : '';
    img.style.top = cropped ? `${((-y * r) / w / boxRatio) * 100}%` : '';
  }
  const ratioOf = (box) => (box.offsetWidth ? box.offsetHeight / box.offsetWidth : 1);

  /* The crop window: drag the picture, zoom with the wheel or slider. Resolves with the
     part of the picture inside the circle (photo) or strip (banner), in picture pixels. */
  let cropJob = null;
  function cropPicture(file, kind) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = $('#cropImg');
      img.onload = () => {
        const W = img.naturalWidth, H = img.naturalHeight;
        if (!W || !H) { URL.revokeObjectURL(url); reject(new Error('That picture could not be opened.')); return; }
        const round = kind === 'avatar';
        const [sw, sh] = round ? [300, 300] : [400, 220];
        const [fw, fh] = round ? [250, 250] : [380, 380 * 3 / 11];
        const fx = (sw - fw) / 2, fy = (sh - fh) / 2;
        const stage = $('#cropStage');
        stage.style.width = `${sw}px`;
        stage.style.height = `${sh}px`;
        const hole = $('#cropHole');
        Object.assign(hole.style, { left: `${fx}px`, top: `${fy}px`, width: `${fw}px`, height: `${fh}px` });
        hole.classList.toggle('round', round);
        $('#cropTitle').textContent = round ? 'Crop your photo' : 'Crop your banner';
        const smin = Math.max(fw / W, fh / H);
        const job = { W, H, smin, s: smin, ox: 0, oy: 0, fw, fh, fx, fy, url, resolve, reject };
        job.ox = fx + (fw - W * smin) / 2;
        job.oy = fy + (fh - H * smin) / 2;
        cropJob = job;
        $('#cropZoom').value = 1;
        drawCrop();
        $('#cropPanel').hidden = false;
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be opened.')); };
      img.src = url;
    });
  }
  function drawCrop() {
    const j = cropJob;
    if (!j) return;
    // keep the circle (or strip) filled with picture
    j.ox = Math.min(j.fx, Math.max(j.fx + j.fw - j.W * j.s, j.ox));
    j.oy = Math.min(j.fy, Math.max(j.fy + j.fh - j.H * j.s, j.oy));
    const img = $('#cropImg');
    img.style.width = `${j.W}px`;
    img.style.height = `${j.H}px`;
    img.style.transform = `translate(${j.ox}px, ${j.oy}px) scale(${j.s})`;
  }
  function zoomCrop(next, cx = cropJob.fx + cropJob.fw / 2, cy = cropJob.fy + cropJob.fh / 2) {
    const j = cropJob;
    const s = j.smin * Math.min(5, Math.max(1, next));
    j.ox = cx - ((cx - j.ox) * s) / j.s;           // zoom around that point
    j.oy = cy - ((cy - j.oy) * s) / j.s;
    j.s = s;
    $('#cropZoom').value = s / j.smin;
    drawCrop();
  }
  function endCrop(apply) {
    const j = cropJob;
    if (!j) return;
    cropJob = null;
    $('#cropPanel').hidden = true;
    URL.revokeObjectURL(j.url);
    $('#cropImg').removeAttribute('src');
    j.resolve(apply ? { left: (j.fx - j.ox) / j.s, top: (j.fy - j.oy) / j.s, width: j.fw / j.s, height: j.fh / j.s, W: j.W, H: j.H } : null);
  }
  {
    const stage = $('#cropStage');
    let drag = null;
    stage.addEventListener('pointerdown', (event) => {
      if (!cropJob) return;
      drag = { x: event.clientX, y: event.clientY, ox: cropJob.ox, oy: cropJob.oy };
      stage.setPointerCapture(event.pointerId);
      stage.classList.add('dragging');
    });
    stage.addEventListener('pointermove', (event) => {
      if (!drag || !cropJob) return;
      cropJob.ox = drag.ox + event.clientX - drag.x;
      cropJob.oy = drag.oy + event.clientY - drag.y;
      drawCrop();
    });
    const stop = () => { drag = null; stage.classList.remove('dragging'); };
    stage.addEventListener('pointerup', stop);
    stage.addEventListener('pointercancel', stop);
    stage.addEventListener('wheel', (event) => {
      if (!cropJob) return;
      event.preventDefault();
      const box = stage.getBoundingClientRect();
      zoomCrop((cropJob.s / cropJob.smin) * Math.exp(-event.deltaY * 0.0015), event.clientX - box.left, event.clientY - box.top);
    }, { passive: false });
    $('#cropZoom').addEventListener('input', () => { if (cropJob) zoomCrop(Number($('#cropZoom').value)); });
    $('#cropApply').addEventListener('click', () => endCrop(true));
    $('#cropCancel').addEventListener('click', () => endCrop(false));
    $('#cropPanel').addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') endCrop(false);
      if (event.key === 'Enter') endCrop(true);
    });
  }

  // Still pictures are cut to the chosen part and made the right size here. Animated GIFs
  // that are small enough are sent as they are (so they keep moving) with the crop beside them.
  async function preparePicture(file, kind, area) {
    const fmt = (n) => Math.max(0, n).toFixed(5);
    if (file.type === 'image/gif' && file.size <= LIMITS[kind]) {
      return { data: await readAsDataUrl(file), crop: `${fmt(area.left / area.W)},${fmt(area.top / area.H)},${fmt(area.width / area.W)},${fmt(area.H / area.W)}`, note: '' };
    }
    if (file.type === 'image/gif') {
      // Too big to send as it is: make a smaller GIF that still moves.
      const data = await shrinkGif(file, area, kind === 'avatar' ? [200, 200] : [770, 210], LIMITS[kind]).catch(() => null);
      if (data) return { data, crop: '', note: '' };
    }
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('That picture could not be opened.'); }
    const [W, H] = OUT[kind];
    const canvas = el('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bitmap, area.left, area.top, area.width, area.height, 0, 0, W, H);
    bitmap.close?.();
    let data = canvas.toDataURL('image/webp', 0.88);
    if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/jpeg', 0.88);
    if (sizeOf(data) > LIMITS[kind]) data = canvas.toDataURL('image/jpeg', 0.7);
    return { data, crop: '', note: file.type === 'image/gif' ? ' This browser could not shrink that GIF, so it was saved as a still picture.' : '' };
  }

  const OLD_SERVER = 'Photos, banners and effects cannot be saved right now. Please try again later.';
  async function upload(kind, file) {
    if (!file || !shown?.me) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { message('Pick a PNG, JPG, WebP or GIF picture.'); return; }
    if (shown.old) { message(OLD_SERVER); return; }
    try {
      const area = await cropPicture(file, kind);
      if (!area) return;
      message(file.type === 'image/gif' && file.size > LIMITS[kind] ? 'Shrinking your GIF so it keeps moving...' : kind === 'avatar' ? 'Uploading your photo...' : 'Uploading your banner...', true);
      const { data, crop, note } = await preparePicture(file, kind, area);
      const r = await cloud.call('profileimage', { kind, data, crop });
      shown[`${kind}V`] = r[`${kind}V`];
      shown[`${kind}Crop`] = r[`${kind}Crop`] ?? crop;
      if (kind === 'avatar') paintMe(r.avatarV, shown.avatarCrop);
      remember(shown);
      draw();
      message(`${kind === 'avatar' ? 'Photo' : 'Banner'} saved.${note}`, true);
    } catch (error) {
      message(/not found/i.test(error.message) ? OLD_SERVER : error.message);
    }
  }
  async function removePicture(kind) {
    if (!shown?.me || !shown[`${kind}V`]) return;
    try {
      await cloud.call('profileimage', { kind, data: '' });
      shown[`${kind}V`] = 0;
      shown[`${kind}Crop`] = '';
      if (kind === 'avatar') paintMe(0, '');
      remember(shown);
      draw();
      message(kind === 'avatar' ? 'Photo removed.' : 'Banner picture removed.', true);
    } catch (error) { message(error.message); }
  }
  for (const [kind, name] of [['avatar', 'Photo'], ['banner', 'Banner']]) {
    const input = $(`#profile${name}File`);
    $(`#profile${name}Btn`).addEventListener('click', () => input.click());
    input.addEventListener('change', () => { const file = input.files[0]; input.value = ''; upload(kind, file); });
    $(`#profile${name}Remove`).addEventListener('click', () => removePicture(kind));
  }

  // Your photo on the account button at the top.
  function paintMe(v = cloud.profile?.()?.avatarV, crop = cloud.profile?.()?.avatarCrop) {
    const me = cloud.profile?.();
    if (me && v !== undefined) { me.avatarV = v; me.avatarCrop = crop ?? ''; }
    const face = $('#avatar');
    const src = me?.uid && v ? (app.imageUrl ?? imageUrl)(me.uid, 'avatar', v) : '';
    let img = face.querySelector('img');
    if (src && !img) { img = el('img'); img.alt = ''; face.append(img); }
    if (img) place(img, src, crop);
    face.classList.toggle('has-photo', !!src);
  }
  function drawSwatches() {
    $('#profileSwatches').replaceChildren(...['', ...BANNERS].map((c) => {
      const s = el('button', `pswatch${c === pickedBanner ? ' chosen' : ''}`);
      s.type = 'button';
      s.style.background = c || bannerStyle('', shown.uid);
      s.dataset.tip = c ? 'Banner colour' : 'Your own colour';
      s.setAttribute('aria-label', c ? `Banner colour ${c}` : 'Your own colour');
      s.addEventListener('click', () => {
        pickedBanner = c;
        drawSwatches();
        $('#profileBanner').style.background = bannerStyle(c, shown.uid);
      });
      return s;
    }));
  }
  $('#profileBioInput').addEventListener('input', () => {
    $('#profileBioCount').textContent = `${$('#profileBioInput').value.length} / 190`;
  });
  $('#profileEdit').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const r = await cloud.call('profileedit', { bio: $('#profileBioInput').value, banner: pickedBanner, effect: pickedEffect });
      // An old server keeps the words and colour but drops the effect: say so, never pretend.
      const lost = r.effect === undefined && pickedEffect !== (shown.effect ?? '');
      Object.assign(shown, r);
      stopEdit();
      remember(shown);
      draw();
      message(lost ? `Saved your words and colour, but not the effect. ${OLD_SERVER}` : 'Profile saved.', !lost);
    } catch (error) {
      message(error.message);
    }
  });
  $('#profileCancel').addEventListener('click', () => { stopEdit(); message(''); draw(); });

  /* ---------------------------------------------------------- open/close */

  // Cards seen before are shown straight away while the server is asked for news.
  const seen = new Map();           // uid (or 'me') -> profile
  const storeKey = () => `techsparx.profile.${cloud.user()?.key}`;
  function remember(p) {
    seen.set(p.uid, p);
    if (!p.me) return;
    seen.set('me', p);
    try { localStorage.setItem(storeKey(), JSON.stringify(p)); } catch { /* storage full or private window */ }
  }
  function recall(uid) {
    if (uid) return seen.get(uid);
    if (seen.has('me')) return seen.get('me');
    try { return JSON.parse(localStorage.getItem(storeKey())) || undefined; } catch { return undefined; }
  }
  // New badges: check your own card with the building time not yet sent added on.
  const achievements = initAchievements(app, { TRACKS, progress, badgesOf, badgeChip });
  function announce() {
    const mine = seen.get('me');
    if (mine && cloud.user()) achievements.check({ ...mine, stats: { ...mine.stats, buildSeconds: mine.stats.buildSeconds + pending } });
  }
  // Ask for fresh counts now and then, and right after a friend is added.
  const refresh = () => { if (cloud.online && cloud.user() && !document.hidden) fetchProfile().catch(() => {}); };
  setInterval(() => { if (Date.now() - lastInput < IDLE_MS) refresh(); }, 60 * 1000);
  setInterval(announce, 15 * 1000);
  addEventListener('techsparx:call', (event) => { if (/^friend(request|respond)$/.test(event.detail)) setTimeout(refresh, 800); });

  async function fetchProfile(uid) {
    const p = await cloud.call('profile', uid ? { uid } : {});
    // A server from before photos and effects sends neither: note it, so nothing is lost silently.
    p.old = !('effect' in p);
    p.effect ??= '';
    remember(p);
    if (p.me) announce();
    return p;
  }
  // Before the first answer about yourself: your name and face are already known.
  function standIn() {
    const user = cloud.user(), me = cloud.profile?.();
    return { uid: me?.uid ?? '', name: user.display, role: me?.role, me: true, waiting: true, online: true,
      avatarV: me?.avatarV, avatarCrop: me?.avatarCrop, bannerV: 0, banner: '', effect: '', bio: '', created: 0,
      stats: { buildSeconds: 0, messages: 0, shares: 0, friends: 0 } };
  }
  let asked = 0;                    // only the latest request may draw

  async function open(uid) {
    if (!cloud.online) return;
    if (!cloud.user()) { cloud.signIn('Sign in to see profiles.'); return; }
    stopEdit();
    message('');
    $('#profilePanel').hidden = false;
    $('#profileScroll').scrollTop = 0;
    fx ??= play($('#profileFx'), '', () => {
      const card = $('#profileCard').getBoundingClientRect(), face = $('#profileAvatar').getBoundingClientRect();
      return { x: face.left + face.width / 2 - card.left, y: face.top + face.height / 2 - card.top, r: face.width / 2 };
    });
    fx.set('');
    const mine = ++asked;
    const known = recall(uid) ?? (uid ? undefined : standIn());
    shown = known ?? null;
    $('#profileCard').classList.toggle('loading', !known);
    if (known) draw();
    try {
      const p = await fetchProfile(uid);
      if (mine !== asked) return;
      shown = p;
      $('#profileCard').classList.remove('loading');
      draw();
      if (!editing) $('#profileBioCount').textContent = `${p.bio.length} / 190`;
    } catch (error) {
      if (mine !== asked) return;
      $('#profileCard').classList.remove('loading');
      message(/not found/i.test(error.message) && !uid ? 'Profiles are not available right now. Please try again later.' : error.message);
    }
  }
  function close() {
    $('#profilePanel').hidden = true;
    asked++;
    shown = null;
    stopEdit();
    fx?.stop();
    fx = null;
  }
  $('#profileClose').addEventListener('click', close);
  $('#profileAdmin').addEventListener('click', () => { close(); app.friends?.openAdmin(); });
  $('#profilePanel').addEventListener('click', (event) => { if (event.target.id === 'profilePanel') close(); });
  // Typing in the card must not trigger the editor's keyboard shortcuts.
  $('#profilePanel').addEventListener('keydown', (event) => { if (event.key !== 'Escape') event.stopPropagation(); });
  app.closers.push(close);

  $('#myProfileBtn').addEventListener('click', () => {
    document.querySelector('#auth')?.setAttribute('hidden', '');
    open();
  });
  $('#friendsMe').addEventListener('click', () => open());
  const showButton = (user) => { $('#myProfileBtn').hidden = !(cloud.online && user); };
  app.userHooks.push(showButton);
  showButton(cloud.user());
  if (cloud.online && cloud.user()) setTimeout(() => fetchProfile().catch(() => {}), 600);

  app.profile = {
    open, close, report, paintMe, place, imageUrl: (...a) => (app.imageUrl ?? imageUrl)(...a), get pendingSeconds() { return pending; }, get shown() { return shown; } };
}
