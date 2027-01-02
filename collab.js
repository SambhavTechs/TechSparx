// TechSparx live sharing: up to 5 people build the same project at once.
//
// Each shared project is a "room" on the TechSparx server. Every change to a
// shape (its shape, place, size, colour or settings) is sent to the room, which
// keeps the latest copy of every shape and passes the change to everyone else.
// Shapes are matched by their id number; each person numbers new shapes in their
// own range, so two people never make the same id.

import { encodeShape, decodeShape, cleanShapeData } from './accounts.js';
import { initCall } from './call.js';

const RANGE = 1000000;       // person in seat 1 numbers from 1,000,001, seat 2 from 2,000,001...
const TICK_MS = 400;         // how often local changes are looked for
const ROOM = /^[0-9a-f]{32}$/;

export function initCollab(app) {
  const { $ } = app;
  const cloud = app.cloud;

  let ws = null;             // the live connection
  let room = null;           // { id, name, owner }
  let me = null;             // { key, name, slot, color }
  let people = [];
  let known = new Map();     // id -> { s, geo }: what the room already has
  let seeding = false;       // we just started sharing: send everything we have
  let leaving = false;
  let sending = false;
  let inbox = Promise.resolve();
  let unread = 0;            // project chat messages not looked at yet
  // Unread friend messages: uid -> { uid, name, count, at }. The server keeps them too,
  // so a reply shows up even when that chat was never opened here.
  const waiting = new Map();
  let wanted = null;         // a room to join once signed in
  let retries = 0;
  // The chat panel has up to two channels: the shared project's room, and a direct
  // chat with one friend (opened from the Friends list). Both use the same kind of Room
  // on the server, so the same messages, history and panel.
  let roomLines = [];
  let dm = null;             // { uid, name, room, ws, me, lines, leaving, retries }
  let channel = 'room';      // which one the panel shows
  const voice = initCall(app, {
    channel: () => channel,
    ready: (where) => (where === 'dm' ? dm?.ws?.readyState === 1 && !!dm.me : ws?.readyState === 1 && !!me),
    send: (where, data) => {
      const socket = where === 'dm' ? dm?.ws : ws;
      if (socket?.readyState === 1) socket.send(JSON.stringify(data));
    },
  });

  /* ------------------------------------------------------------ helpers */

  const settingsOf = (o) => ({ p: o.position.toArray(), q: o.quaternion.toArray(), k: o.scale.toArray(), u: o.userData });
  const signature = (o) => JSON.stringify(settingsOf(o));
  const inviteLink = (id) => {
    const url = new URL(location.href), engine = url.searchParams.get('engine');
    url.search = '';
    url.hash = '';
    if (engine) url.searchParams.set('engine', engine);
    url.searchParams.set('join', id);
    return url.toString();
  };
  const setUrl = (id) => {
    const url = new URL(location.href);
    if (id) url.searchParams.set('join', id); else url.searchParams.delete('join');
    history.replaceState(null, '', url);
  };
  const send = (data) => { if (ws?.readyState === 1) ws.send(JSON.stringify(data)); };
  const message = (text, good = false) => {
    $('#collabMessage').textContent = text;
    $('#collabMessage').classList.toggle('good', good);
  };

  // Old Undo steps are kept in line with other people's edits, so Undo only takes back your own.
  function patchHistory(id, obj) {
    app.eachSnapshot((snap) => {
      const i = snap.items.findIndex((item) => item.userData.id === id);
      if (!obj) { if (i >= 0) snap.items.splice(i, 1); return; }
      const item = {
        geometry: obj.geometry, position: obj.position.clone(), quaternion: obj.quaternion.clone(), scale: obj.scale.clone(),
        userData: structuredClone(obj.userData), parts: obj.parts,
      };
      if (i >= 0) snap.items[i] = item; else snap.items.push(item);
    });
  }

  function claimIds() {
    const low = me.slot * RANGE, high = low + RANGE;
    const mine = app.world.children.map((o) => o.userData.id).filter((id) => id > low && id < high);
    app.state.nextId = Math.max(low, ...mine) + 1;
  }

  /* ------------------------------------------------------- your changes */

  async function sendChanges() {
    if (!me || ws?.readyState !== 1 || sending || app.isBusy() || app.motionActive?.()) return;
    sending = true;
    try {
      const small = [];
      const seen = new Set();
      for (const o of [...app.world.children]) {
        const id = o.userData.id;
        seen.add(id);
        const s = signature(o);
        const had = known.get(id);
        if (had && had.s === s && had.geo === o.geometry.uuid) continue;
        const shape = { id, s: JSON.parse(s) };
        known.set(id, { s, geo: o.geometry.uuid });
        if (!had || had.geo !== o.geometry.uuid) {
          shape.g = await encodeShape(o);
          send({ t: 'put', shapes: [shape] });       // shapes with geometry go one at a time
        } else small.push(shape);
      }
      if (small.length) send({ t: 'put', shapes: small });
      const gone = [...known.keys()].filter((id) => !seen.has(id));
      if (gone.length) {
        gone.forEach((id) => known.delete(id));
        send({ t: 'del', ids: gone });
      }
    } catch (error) {
      console.warn('Could not send a change', error);
    } finally {
      sending = false;
    }
  }

  setInterval(sendChanges, TICK_MS);

  /* ---------------------------------------------------- other people's */

  async function applyShape({ id, g, s }) {
    let obj = app.byId(id);
    const made = g ? await decodeShape(g) : null;
    if (!obj && !made) return;
    const data = cleanShapeData(structuredClone(s.u ?? {}));
    data.id = id;
    if (!obj) obj = app.addObject(made.geometry, String(data.name ?? 'Shape'));
    else if (made) app.replaceGeometry(obj, made.geometry);
    if (made) obj.parts = made.parts;
    obj.userData = data;
    obj.position.fromArray(s.p);
    obj.quaternion.fromArray(s.q);
    obj.scale.fromArray(s.k);
    app.applyLook(obj);
    obj.updateMatrixWorld();
    known.set(id, { s: signature(obj), geo: obj.geometry.uuid });
    patchHistory(id, obj);
  }

  function removeShape(id) {
    const obj = app.byId(id);
    known.delete(id);
    if (obj) app.removeObject(obj);
    patchHistory(id, null);
  }

  function changed() {
    app.revision++;
    app.refreshInspector();
  }

  async function receive(msg) {
    if (msg.t === 'hello') {
      me = msg.you;
      voice.hello('room', msg);
      people = msg.people;
      roomLines = [];
      msg.chat.forEach((line) => addLine(line, false, 'room'));
      drawChat();
      if (seeding && !msg.shapes.length) {
        known = new Map();                 // the room is new: everything here gets sent
      } else {
        app.select(null);
        app.clearWorld();
        app.resetHistory();
        known = new Map();
        for (const shape of msg.shapes) {
          try { await applyShape(shape); } catch (error) { console.warn('Skipped a shape', error); }
        }
        changed();
      }
      seeding = false;
      claimIds();
      retries = 0;
      drawPeople();
      drawDialog();
      app.toast(`You are working together on ${room.name}`);
    } else if (msg.t === 'put') {
      for (const shape of msg.shapes ?? []) {
        try { await applyShape(shape); } catch (error) { console.warn('Skipped a shape', error); }
      }
      changed();
    } else if (msg.t === 'del') {
      (msg.ids ?? []).forEach(removeShape);
      changed();
    } else if (msg.t === 'people') {
      const before = new Set(people.map((p) => p.key));
      people = msg.people;
      for (const p of people) if (!before.has(p.key) && p.key !== me?.key) app.toast(`${p.name} joined`);
      drawPeople();
      drawDialog();
    } else if (msg.t === 'rtc') {
      voice.receive('room', msg.d);
    } else if (msg.t === 'chat') {
      addLine(msg.line, true, 'room');
    } else if (msg.t === 'notice') {
      app.toast(msg.text);
    } else if (msg.t === 'closed') {
      leaving = true;
      app.toast(msg.reason);
    }
  }

  /* --------------------------------------------------------- connection */

  async function connect(id, { seed = false, again = false } = {}) {
    disconnect(true);
    leaving = false;
    const pass = await cloud.call('roomjoin', { room: id });
    room = { id, name: pass.name, owner: pass.owner };
    seeding = seed;
    if (!seed && !again) cloud.forgetProject();
    setUrl(id);
    const url = `${cloud.url.replace(/^http/, 'ws')}/room/${id}/ws?ticket=${encodeURIComponent(pass.ticket)}`;
    const socket = new WebSocket(url);
    ws = socket;
    socket.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      inbox = inbox.then(() => receive(msg)).catch((error) => console.warn(error));
    };
    socket.onclose = () => {
      if (ws !== socket) return;
      voice.lost('room');
      ws = null;
      me = null;
      people = [];
      drawPeople();
      if (!leaving && room && retries < 5) {
        retries++;
        app.toast('Connection lost. Reconnecting...');
        setTimeout(() => { if (room && !ws) connect(room.id, { again: true }).catch(() => {}); }, 1500 * retries);
        return;
      }
      if (!leaving) app.toast('Lost the connection to the shared project.');
      room = null;
      setUrl(null);
      drawDialog();
    };
  }

  function disconnect(quiet) {
    leaving = true;
    voice.lost('room');
    const socket = ws;
    ws = null;
    me = null;
    people = [];
    if (socket) socket.close(1000, 'left');
    if (!quiet) { room = null; setUrl(null); }
    known = new Map();
    drawPeople();
    drawDialog();
  }

  async function join(id) {
    wanted = null;
    if (room?.id === id && ws) return;
    if (app.isDirty() && !confirm('Joining shows the shared project instead of what is on your screen. Unsaved work will be lost. Join anyway?')) {
      setUrl(null);
      return;
    }
    try {
      await connect(id);
    } catch (error) {
      setUrl(null);
      room = null;
      app.toast(error.message);
    }
  }

  /* ------------------------------------------------------------- people */

  function face(person, big = false) {
    const el = document.createElement('span');
    el.className = big ? 'face big' : 'face';
    el.style.background = person.color;
    el.textContent = (person.name || '?')[0].toUpperCase();
    el.title = person.key === me?.key ? `${person.name} (you)` : person.name;
    if (person.key === me?.key) el.classList.add('me');
    return el;
  }

  function drawPeople() {
    const bar = $('#peopleBar');
    bar.hidden = !people.length;
    bar.replaceChildren(...people.map((p) => face(p)));
    drawChat();
  }

  /* -------------------------------------------------------------- chat */

  // The panel shows the channel that is open; with both, two buttons switch between them.
  function drawChat() {
    const hasRoom = !!me, hasDm = !!dm;
    if (channel === 'dm' && !hasDm) channel = 'room';
    if (channel === 'room' && !hasRoom && hasDm) channel = 'dm';
    drawBadge();
    if (!hasRoom && !hasDm) { $('#chatPanel').hidden = true; return; }
    $('#chatTitle').textContent = channel === 'dm' ? `Chat with ${dm.name}` : 'Project chat';
    $('#chatSwitch').hidden = !(hasRoom && hasDm);
    $('#chatRoomTab').classList.toggle('active', channel === 'room');
    $('#chatDmTab').classList.toggle('active', channel === 'dm');
    if (hasDm) $('#chatDmTab').textContent = dm.name;
    $('#chatEndDm').hidden = channel !== 'dm';
    const ready = channel === 'dm' ? dm?.ws?.readyState === 1 && !!dm.me : !!me;
    $('#chatInput').disabled = !ready;
    $('#chatInput').placeholder = ready ? 'Say something...' : 'Connecting...';
    const lines = channel === 'dm' ? dm.lines : roomLines;
    $('#chatLog').replaceChildren(...lines.map(lineRow));
    if (channel === 'dm' && !lines.length && ready) {
      $('#chatLog').append(Object.assign(document.createElement('p'), {
        className: 'note chat-empty', textContent: `Say hello to ${dm.name}. Messages stay here, so you can chat even when you are not building together.`,
      }));
    }
    $('#chatLog').scrollTop = $('#chatLog').scrollHeight;
  }

  const isMine = (line, where) => (line.key ? line.key === cloud.user()?.key : where === 'room' && line.slot === me?.slot);

  // "3:42 pm", with the date too for anything older than today.
  function stamp(at) {
    const d = new Date(at);
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
  }

  // A message bubble: the name, the words, and the time in the bottom right corner.
  function lineRow(line) {
    const mine = isMine(line, channel);
    const row = document.createElement('div');
    row.className = `chat-line${mine ? ' mine' : ''}`;
    const who = Object.assign(document.createElement('b'), { textContent: mine ? 'You' : line.name });
    who.style.color = line.color;
    const text = Object.assign(document.createElement('span'), { textContent: line.text });
    const when = Object.assign(document.createElement('small'), { textContent: stamp(line.at), title: new Date(line.at).toLocaleString() });
    row.append(who, text, when);
    return row;
  }

  /* ----------------------------------------------------- unread messages */

  // The chat button shows when there is a chat open or a message waiting, with a count.
  function drawBadge() {
    const total = unread + [...waiting.values()].reduce((n, w) => n + w.count, 0);
    $('#chatBtn').hidden = !me && !dm && !total;
    $('#chatBadge').hidden = !total;
    $('#chatBadge').textContent = total > 9 ? '9+' : String(total);
    $('#chatBtn').classList.toggle('has-unread', !!total);
    document.title = `${total ? `(${total > 9 ? '9+' : total}) ` : ''}${document.title.replace(/^\(\d\+?\) /, '')}`;
  }

  const looking = (where) => !$('#chatPanel').hidden && channel === where && !document.hidden;

  // The messages on screen have been seen: clear them here and on the server.
  function seen() {
    if (looking('room')) unread = 0;
    if (dm && looking('dm')) {
      waiting.delete(dm.uid);
      cloud.call('dmread', { friend: dm.uid }).catch(() => {});       // an older server has no dmread
    }
    drawBadge();
  }

  // What the server says is waiting (friends.js asks every few seconds).
  function setUnread(list) {
    const before = new Map(waiting);
    waiting.clear();
    for (const w of list) {
      if (dm?.uid === w.uid && looking('dm')) continue;
      waiting.set(w.uid, { ...w });
      const had = before.get(w.uid);
      if (w.count > (had?.count ?? 0) && dm?.uid !== w.uid) app.toast(`New message from ${w.name}, ${stamp(w.at)}`);
    }
    drawBadge();
  }

  function addLine(line, live, where) {
    const lines = where === 'dm' ? dm?.lines : roomLines;
    if (!lines) return;
    lines.push(line);
    if (lines.length > 200) lines.shift();
    const shown = !$('#chatPanel').hidden && channel === where;
    if (channel === where) {
      $('#chatLog').querySelector('.chat-empty')?.remove();
      const log = $('#chatLog');
      log.append(lineRow(line));
      log.scrollTop = log.scrollHeight;
    }
    if (!live || isMine(line, where)) return;
    if (shown && !document.hidden) { if (where === 'dm') seen(); return; }
    if (where === 'dm') {
      const w = waiting.get(dm.uid) ?? { uid: dm.uid, name: dm.name, count: 0 };
      waiting.set(dm.uid, { ...w, count: w.count + 1, at: line.at });
      app.toast(`${line.name}: ${line.text.slice(0, 60)}`);
    } else unread++;
    drawBadge();
  }

  function toggleChat(show) {
    const open = show ?? $('#chatPanel').hidden;
    $('#chatPanel').hidden = !open;
    if (open) {
      drawChat();
      seen();
      if (!$('#chatInput').disabled) $('#chatInput').focus();
    }
  }

  // The chat button: a friend's waiting message opens that chat, newest first.
  function pressChat() {
    const latest = [...waiting.values()].sort((a, b) => b.at - a.at)[0];
    if (latest && $('#chatPanel').hidden) openDirect(latest).catch((error) => app.toast(error.message));
    else toggleChat();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#chatPanel').hidden) seen(); });

  $('#chatBtn').addEventListener('click', pressChat);
  $('#chatClose').addEventListener('click', () => toggleChat(false));
  $('#chatRoomTab').addEventListener('click', () => { channel = 'room'; drawChat(); seen(); });
  $('#chatDmTab').addEventListener('click', () => { channel = 'dm'; drawChat(); seen(); });
  $('#chatEndDm').addEventListener('click', () => closeDirect());
  $('#chatForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = $('#chatInput').value.trim();
    if (!text) return;
    if (channel === 'dm') {
      if (dm?.ws?.readyState !== 1) return;
      dm.ws.send(JSON.stringify({ t: 'chat', text }));
    } else {
      if (!me) return;
      send({ t: 'chat', text });
    }
    $('#chatInput').value = '';
  });

  /* ------------------------------------------------ direct chat with a friend */

  async function connectDirect(d) {
    const pass = await cloud.call('dmjoin', { friend: d.uid });
    if (dm !== d) return;
    d.room = pass.room;
    d.name = pass.name;
    const socket = new WebSocket(`${cloud.url.replace(/^http/, 'ws')}/room/${pass.room}/ws?ticket=${encodeURIComponent(pass.ticket)}`);
    d.ws = socket;
    socket.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (dm !== d) return;
      if (msg.t === 'hello') {
        d.me = msg.you;
        voice.hello('dm', msg);
        d.lines = [];
        d.retries = 0;
        (msg.chat ?? []).forEach((line) => d.lines.push(line));
        drawChat();
      } else if (msg.t === 'rtc') voice.receive('dm', msg.d);
      else if (msg.t === 'chat') addLine(msg.line, true, 'dm');
      else if (msg.t === 'closed') { d.leaving = true; app.toast(msg.reason); }
    };
    socket.onclose = () => {
      if (dm !== d || d.ws !== socket) return;
      voice.lost('dm');
      d.ws = null;
      d.me = null;
      drawChat();
      if (!d.leaving && d.retries < 5) {
        d.retries++;
        setTimeout(() => { if (dm === d && !d.ws) connectDirect(d).catch(() => {}); }, 1500 * d.retries);
      } else if (!d.leaving) app.toast(`Lost the chat with ${d.name}.`);
    };
    drawChat();
  }

  // Opens the chat panel on the direct chat with a friend ({ uid, name }).
  async function openDirect(friend) {
    if (!cloud.user()) throw new Error('Sign in to chat with friends.');
    if (dm?.uid !== friend.uid) {
      closeDirect(true);
      dm = { uid: friend.uid, name: friend.name, room: null, ws: null, me: null, lines: [], leaving: false, retries: 0 };
      channel = 'dm';
      toggleChat(true);
      try {
        await connectDirect(dm);
      } catch (error) {
        closeDirect();
        throw error;
      }
    } else {
      channel = 'dm';
      toggleChat(true);
    }
  }

  function closeDirect(quiet = false) {
    const d = dm;
    if (!d) return;
    voice.lost('dm');
    d.leaving = true;
    dm = null;
    try { d.ws?.close(1000, 'left'); } catch { /* already closed */ }
    if (!quiet) drawChat();
  }
  // Typing in the chat must not trigger the editor's keyboard shortcuts.
  $('#chatPanel').addEventListener('keydown', (event) => event.stopPropagation());

  /* ------------------------------------------------------------- dialog */

  function drawDialog() {
    const user = cloud.user();
    $('#collabOffline').hidden = cloud.online;
    $('#collabSignedOut').hidden = !cloud.online || !!user;
    $('#collabStart').hidden = !cloud.online || !user || !!room;
    $('#collabLive').hidden = !room;
    if (room) {
      $('#collabTitle').textContent = room.name;
      $('#inviteLink').value = inviteLink(room.id);
      $('#collabPeople').replaceChildren(...people.map((p) => {
        const row = document.createElement('div');
        row.className = 'person-row';
        row.append(face(p, true), Object.assign(document.createElement('span'), {
          textContent: `${p.name}${p.key === me?.key ? ' (you)' : ''}${p.key === room.owner ? ' · owner' : ''}`,
        }));
        return row;
      }));
      $('#collabCount').textContent = me ? `${people.length} of 5 people here` : 'Connecting...';
      $('#stopSharingBtn').hidden = user?.key !== room.owner;
    } else {
      $('#collabTitle').textContent = 'Work together';
      if (!$('#roomName').value) $('#roomName').value = cloud.projectName() ?? 'Our project';
    }
  }

  function openDialog() {
    message('');
    $('#roomName').value = '';
    drawDialog();
    $('#collab').hidden = false;
  }
  const closeDialog = () => { $('#collab').hidden = true; };

  $('#collabBtn').addEventListener('click', () => {
    $('#shareMenu').hidden = true;
    openDialog();
  });
  $('#collabClose').addEventListener('click', closeDialog);
  $('#collabSignIn').addEventListener('click', () => { closeDialog(); cloud.signIn('Sign in to work together.'); });
  $('#startSharingBtn').addEventListener('click', async () => {
    const button = $('#startSharingBtn');
    button.disabled = true;
    message('Starting...', true);
    try {
      const made = await cloud.call('roomcreate', { name: $('#roomName').value });
      await connect(made.room, { seed: true });
      message('Copy the invite link and send it to up to 4 friends.', true);
    } catch (error) {
      message(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $('#copyInviteBtn').addEventListener('click', async () => {
    const field = $('#inviteLink');
    try { await navigator.clipboard.writeText(field.value); } catch { field.select(); document.execCommand('copy'); }
    message('Invite link copied. Anyone with it can join after signing in.', true);
  });
  $('#leaveRoomBtn').addEventListener('click', () => {
    disconnect(false);
    message('You left. Your screen keeps a copy of the project.', true);
  });
  $('#stopSharingBtn').addEventListener('click', async () => {
    if (!confirm('Stop sharing? Everyone is removed and the invite link stops working. You keep a copy on your screen.')) return;
    try {
      await cloud.call('roomstop', { room: room.id });
      disconnect(false);
      message('Sharing stopped.', true);
    } catch (error) {
      message(error.message);
    }
  });
  app.closers.push(closeDialog, () => toggleChat(false));

  /* ------------------------------------------------------ invite links */

  app.userHooks.push((user) => {
    if (!user && room) disconnect(false);
    if (!user) { closeDirect(); waiting.clear(); unread = 0; drawBadge(); }
    if (user && wanted) join(wanted);
    if (!$('#collab').hidden) drawDialog();
  });

  const invited = new URL(location.href).searchParams.get('join');
  if (invited && ROOM.test(invited) && cloud.online) {
    wanted = invited;
    // A remembered sign-in takes a moment to check; after that, ask to sign in.
    setTimeout(() => {
      if (wanted && !cloud.user()) cloud.signIn('Sign in or create an account to join the shared project.');
    }, 2500);
  }

  app.collab = {
    room: () => room, people: () => people, me: () => me, connected: () => ws?.readyState === 1,
    openDirect, closeDirect, setUnread, unreadFrom: (uid) => waiting.get(uid)?.count ?? 0, direct: () => (dm ? { uid: dm.uid, name: dm.name, connected: dm.ws?.readyState === 1 } : null),
  };
}
