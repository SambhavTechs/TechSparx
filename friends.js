// TechSparx friends and roles.
//
// Roles come from the server: 'admin' (the usernames in the ADMIN_USERNAME secret),
// 'beta_tester' (chosen by an admin) or 'user'. The page gets body classes for them, and
// anything marked data-beta (or data-admin) in the page is only shown to those roles.
// The server checks the role again for anything it does, so hiding is only for tidiness.
//
// Friends: a drawer with your friends (online or not, with a Chat button), friend
// requests, and a search to add people. Chat opens the existing chat panel on a direct
// chat with that friend (collab.js), kept on the server like a shared project's chat.

const POLL_MS = 15 * 1000;          // presence, new requests and messages, while TechSparx is open
const OPEN_POLL_MS = 15 * 1000;     // a bit more often while the Friends drawer is open

export function initFriends(app) {
  const { $, $$ } = app;
  const cloud = app.cloud;

  let profile = null;               // { uid, role } of the signed-in account
  let lists = { friends: [], incoming: [], outgoing: [] };
  let pane = 'list';
  let oldServer = false;            // the Worker has not been updated for friends yet
  let searchTimer = 0;

  /* ---------------------------------------------------------------- roles */

  const role = () => profile?.role ?? null;
  // can('beta'): admins and beta testers. can('admin'): admins only.
  // can('head'): the head admin, who alone can make and remove admins.
  const can = (what) => (what === 'head' ? role() === 'admin' && !!profile?.head
    : what === 'admin' ? role() === 'admin' : role() === 'admin' || role() === 'beta_tester');
  app.roleHooks ??= [];

  function setProfile(next) {
    const before = role();
    profile = next;
    document.body.classList.toggle('role-admin', can('admin'));
    document.body.classList.toggle('role-beta', can('beta'));
    const tag = $('#roleTag');
    tag.hidden = !can('beta');
    tag.textContent = can('head') ? 'HEAD ADMIN' : role() === 'admin' ? 'ADMIN' : 'BETA';
    tag.className = `role-badge ${role() === 'admin' ? 'admin' : 'beta'}`;
    $('#friendsBtn').hidden = !(cloud.online && cloud.user());
    if (role() !== before) app.roleHooks.forEach((hook) => hook(role()));
  }

  Object.assign(cloud, { role, can, profile: () => profile });

  /* ------------------------------------------------------------- helpers */

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label, className, onClick, tip) => {
    const b = el('button', `btn ${className ?? ''}`.trim());
    b.type = 'button';
    b.append(el('span', '', label));
    if (tip) b.dataset.tip = tip;
    b.addEventListener('click', onClick);
    return b;
  };
  const message = (text, good = false) => {
    $('#friendsMessage').textContent = text;
    $('#friendsMessage').classList.toggle('good', good);
  };
  // Each person gets their own colour, worked out from their id.
  const hue = (uid) => [...String(uid)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  function avatar(p) {
    const a = el('span', 'face big', (p.name || '?')[0].toUpperCase());
    a.style.background = `hsl(${hue(p.uid)} 80% 68%)`;
    if (p.avatarV && app.profile) {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      app.profile.place(img, app.profile.imageUrl(p.uid, 'avatar', p.avatarV), p.avatarCrop);
      a.append(img);
    }
    return a;
  }
  function badge(p) {
    if (p.role === 'admin') return el('small', 'role-badge admin', p.head ? 'HEAD ADMIN' : 'ADMIN');
    if (p.role === 'beta_tester') return el('small', 'role-badge beta', 'BETA');
    return null;
  }
  function ago(t) {
    if (!t) return 'Not seen yet';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 60) return `Seen ${Math.max(1, m)} min ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `Seen ${h} h ago`;
    return `Seen ${Math.round(h / 24)} days ago`;
  }
  // One row: face, name and badge, a status line, and buttons on the right.
  function row(p, status, ...buttons) {
    const r = el('div', 'friend-row');
    const who = el('div', 'who');
    const top = el('div', 'name-line');
    top.append(el('b', '', p.name));
    const b = badge(p);
    if (b) top.append(b);
    const line = el('small', `status${p.online ? ' online' : ''}`);
    line.append(el('i', 'dot'), document.createTextNode(status ?? (p.online ? 'Online' : ago(p.lastSeen))));
    who.append(top, line);
    const actions = el('div', 'actions');
    actions.append(...buttons.filter(Boolean));
    const face = avatar(p);
    // The face and name open their profile card (profile.js).
    if (p.uid) {
      for (const part of [face, who]) {
        part.classList.add('clickable');
        part.dataset.tip = `See ${p.name}'s profile and badges.`;
        part.addEventListener('click', () => app.profile?.open(p.uid));
      }
    }
    r.append(face, who, actions);
    return r;
  }
  const empty = (text) => el('p', 'note empty', text);

  async function act(job, done) {
    message('');
    try {
      await job();
      if (done) message(done, true);
      await refresh();
    } catch (error) {
      message(error.message);
    }
  }

  /* ---------------------------------------------------------------- lists */

  function drawLists() {
    const { friends, incoming, outgoing } = lists;
    const online = friends.filter((f) => f.online).length;
    $('#friendsTitle').textContent = friends.length ? `Friends · ${online} online` : 'Friends';

    const sorted = [...friends].sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
    $('#friendList').replaceChildren(...(sorted.length ? sorted.map((f) => row(f, null,
      button(app.collab.unreadFrom(f.uid) ? `Chat (${app.collab.unreadFrom(f.uid)} new)` : 'Chat', 'accent', () => chat(f), `Chat with ${f.name}. They see your messages next time they open the chat.`),
      button('×', 'ghost remove', () => {
        if (confirm(`Remove ${f.name} from your friends?`)) act(() => cloud.call('unfriend', { uid: f.uid }), `${f.name} is no longer your friend.`);
      }, 'Remove friend'),
    )) : [empty('No friends yet. Use Add Friend to find people by their username.')]));

    $('#incomingList').replaceChildren(...(incoming.length ? incoming.map((r) => row(r.user, 'Wants to be your friend',
      button('Accept', 'accent', () => act(() => cloud.call('friendrespond', { id: r.id, accept: true }), `You and ${r.user.name} are friends now.`)),
      button('Decline', '', () => act(() => cloud.call('friendrespond', { id: r.id, accept: false }))),
    )) : [empty('No new requests.')]));
    $('#outgoingList').replaceChildren(...(outgoing.length ? outgoing.map((r) => row(r.user, 'Request sent, waiting',
      button('Cancel', '', () => act(() => cloud.call('friendcancel', { id: r.id }))),
    )) : [empty('Nothing waiting.')]));

    setCount(incoming.length);
    if (pane === 'add') search();
  }

  function setCount(n) {
    for (const id of ['#friendsBadge', '#requestsCount']) {
      $(id).hidden = !n;
      $(id).textContent = n > 9 ? '9+' : String(n);
    }
  }

  async function refresh() {
    if (!cloud.user() || oldServer) return;
    try {
      lists = await cloud.call('friends');
      drawLists();
    } catch (error) {
      if (/not found/i.test(error.message)) markOld(); else message(error.message);
    }
  }

  function markOld() {
    oldServer = true;
    $('#friendsOld').hidden = false;
    $$('#friendsDrawer .drawer-pane').forEach((p) => { p.hidden = true; });
  }

  async function chat(friend) {
    try {
      await app.collab.openDirect(friend);
      closeDrawer();
    } catch (error) {
      message(error.message);
    }
  }

  /* --------------------------------------------------------------- search */

  async function search() {
    const q = $('#friendSearch').value.trim().toLowerCase();
    if (q.length < 3) { $('#searchList').replaceChildren(); return; }
    try {
      const { users } = await cloud.call('friendsearch', { q });
      if ($('#friendSearch').value.trim().toLowerCase() !== q) return;      // typed on since
      const friendIds = new Set(lists.friends.map((f) => f.uid));
      const sentTo = new Map(lists.outgoing.map((r) => [r.user.uid, r]));
      const from = new Map(lists.incoming.map((r) => [r.user.uid, r]));
      $('#searchList').replaceChildren(...(users.length ? users.map((u) => {
        if (friendIds.has(u.uid)) return row(u, 'Already your friend', button('Chat', 'accent', () => chat(u)));
        if (from.has(u.uid)) return row(u, 'Asked to be your friend', button('Accept', 'accent', () => act(() => cloud.call('friendrespond', { id: from.get(u.uid).id, accept: true }), `You and ${u.name} are friends now.`)));
        if (sentTo.has(u.uid)) return row(u, 'Request sent', button('Cancel', '', () => act(() => cloud.call('friendcancel', { id: sentTo.get(u.uid).id }))));
        return row(u, ' ', button('Add', 'accent', () => act(() => cloud.call('friendrequest', { to: u.uid }), `Friend request sent to ${u.name}.`)));
      }) : [empty(`Nobody's username starts with "${q}".`)]));
    } catch (error) {
      message(error.message);
    }
  }

  $('#friendSearch').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, 280);
  });

  /* --------------------------------------------------------------- drawer */

  function showPane(next) {
    pane = next;
    $$('#friendsTabs .tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.pane === pane);
      t.setAttribute('aria-selected', t.dataset.pane === pane);
    });
    if (oldServer) return;
    $$('#friendsDrawer .drawer-pane').forEach((p) => { p.hidden = p.dataset.pane !== pane; });
    if (pane === 'add') { $('#friendSearch').focus(); search(); }
  }
  $$('#friendsTabs .tab').forEach((t) => t.addEventListener('click', () => showPane(t.dataset.pane)));

  function openDrawer() {
    if (!cloud.user()) { cloud.signIn('Sign in to see your friends.'); return; }
    message('');
    $('#friendsDrawer').hidden = false;
    showPane(lists.incoming.length && pane === 'list' && !lists.friends.length ? 'requests' : pane);
    refresh();
  }
  const closeDrawer = () => { $('#friendsDrawer').hidden = true; };
  $('#friendsBtn').addEventListener('click', () => ($('#friendsDrawer').hidden ? openDrawer() : closeDrawer()));
  $('#friendsClose').addEventListener('click', closeDrawer);
  // Typing in the drawer must not trigger the editor's keyboard shortcuts.
  $('#friendsDrawer').addEventListener('keydown', (event) => { if (event.key !== 'Escape') event.stopPropagation(); });

  /* ---------------------------------------------------------- admin panel */

  let adminTimer = 0;
  const adminMessage = (text, good = false) => {
    $('#adminMessage').textContent = text;
    $('#adminMessage').classList.toggle('good', good);
  };

  const BAN_TIMES = [[15, '15 minutes'], [60, '1 hour'], [360, '6 hours'], [1440, '1 day'], [4320, '3 days'], [10080, '7 days'], [43200, '30 days'], [0, 'Custom...']];
  const timeLeft = (until) => {
    const m = Math.ceil((until - Date.now()) / 60000);
    if (m < 60) return `${m} min left`;
    if (m < 2880) return `${Math.round(m / 60)} h left`;
    return `${Math.round(m / 1440)} days left`;
  };
  async function ban(u, minutes, reason = '') {
    try {
      await cloud.call('adminban', { key: u.key, minutes, reason });
      adminMessage(minutes ? `${u.name} is banned.` : `${u.name} is no longer banned.`, true);
      adminSearch();
    } catch (error) {
      adminMessage(/not found\.?$/i.test(error.message) ? 'Bans need the server update first: run cloud\\deploy.ps1.' : error.message);
    }
  }
  function banForm(u) {
    const form = el('form', 'ban-form');
    form.hidden = true;
    const time = el('select');
    time.setAttribute('aria-label', 'How long');
    time.append(...BAN_TIMES.map(([minutes, label]) => Object.assign(el('option', '', label), { value: String(minutes) })));
    time.value = '1440';
    const custom = el('div', 'ban-custom');
    custom.hidden = true;
    const amount = Object.assign(el('input'), { type: 'number', min: '1', step: '1', value: '2' });
    amount.setAttribute('aria-label', 'Amount');
    const unit = el('select');
    unit.setAttribute('aria-label', 'Unit');
    unit.append(...[[1, 'minutes'], [60, 'hours'], [1440, 'days'], [10080, 'weeks']].map(([m, label]) => Object.assign(el('option', '', label), { value: String(m) })));
    unit.value = '1440';
    custom.append(amount, unit);
    time.addEventListener('change', () => { custom.hidden = time.value !== '0'; });
    const reason = Object.assign(el('input'), { type: 'text', maxLength: 200, placeholder: 'Reason, shown to them (optional)' });
    reason.setAttribute('aria-label', 'Reason');
    const go = el('button', 'btn danger');
    go.type = 'submit';
    go.append(el('span', '', `Ban ${u.name}`));
    form.append(time, custom, reason, go);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const minutes = time.value === '0' ? Math.round(Number(amount.value) * Number(unit.value)) : Number(time.value);
      if (!(minutes >= 1 && minutes <= 366 * 24 * 60)) { adminMessage('Pick a time between 1 minute and 1 year.'); return; }
      ban(u, minutes, reason.value);
    });
    return form;
  }

  async function adminSearch() {
    const q = $('#adminSearch').value.trim();
    try {
      const { users } = await cloud.call('adminusers', { q });
      if ($('#adminSearch').value.trim() !== q) return;
      $('#adminList').replaceChildren(...(users.length ? users.map((u) => {
        const joined = new Date(u.created).toLocaleDateString();
        const status = `${u.online ? 'Online' : ago(u.lastSeen)} · joined ${joined}`;
        const head = can('head');
        if (u.head) return row(u, status, el('small', 'note locked', 'Head admin'));
        if (u.role === 'admin' && !head) return row(u, status, el('small', 'note locked', 'Admin'));
        const toggle = el('div', 'seg-toggle');
        const choices = [['user', 'User'], ['beta_tester', 'Beta'], ...(head ? [['admin', 'Admin']] : [])];
        for (const [value, label] of choices) {
          const b = button(label, u.role === value ? 'active' : '', async () => {
            if (u.role === value) return;
            if (value === 'admin' && !confirm(`Make ${u.name} an admin? They can choose beta testers and ban people. Only you can remove them.`)) return;
            try {
              await cloud.call('adminrole', { key: u.key, role: value });
              adminMessage(`${u.name} is now ${value === 'admin' ? 'an admin' : value === 'beta_tester' ? 'a beta tester' : 'a normal user'}.`, true);
              adminSearch();
              refresh();
            } catch (error) {
              adminMessage(error.message);
            }
          });
          toggle.append(b);
        }
        const entry = el('div', 'admin-entry');
        if (u.bannedUntil > Date.now()) {
          const why = `Banned, ${timeLeft(u.bannedUntil)}${u.banReason ? ` · ${u.banReason}` : ''}`;
          entry.append(row({ ...u, online: false }, why, toggle, button('Unban', 'accent', () => ban(u, 0))));
        } else {
          const form = banForm(u);
          entry.append(row(u, status, toggle, button('Ban', 'danger', () => { form.hidden = !form.hidden; }, `Ban ${u.name} for a while.`)), form);
        }
        return entry;
      }) : [empty('No accounts found.')]));
    } catch (error) {
      adminMessage(/not found/i.test(error.message) ? 'The admin panel is not available right now.' : error.message);
    }
  }

  function openAdmin() {
    if (!can('admin')) return;
    adminMessage('');
    $('#adminPanel').hidden = false;
    $('#adminSearch').focus();
    adminSearch();
  }
  const closeAdmin = () => { $('#adminPanel').hidden = true; };
  $('#adminClose').addEventListener('click', closeAdmin);
  $('#adminSearch').addEventListener('input', () => {
    clearTimeout(adminTimer);
    adminTimer = setTimeout(adminSearch, 280);
  });
  $('#adminPanel').addEventListener('keydown', (event) => { if (event.key !== 'Escape') event.stopPropagation(); });

  app.closers.push(closeDrawer, closeAdmin);

  /* ---------------------------------------------- who you are, and presence */

  async function ping() {
    if (!cloud.user() || oldServer || document.hidden) return;
    try {
      const r = await cloud.call('ping');
      setCount(r.requests);
      app.collab.setUnread(r.unread ?? []);
      if (!$('#friendsDrawer').hidden) drawLists();
      if (r.role !== role()) setProfile({ ...profile, role: r.role });
    } catch (error) {
      if (/not found/i.test(error.message)) markOld();
    }
  }

  app.userHooks.push(async (user) => {
    lists = { friends: [], incoming: [], outgoing: [] };
    oldServer = false;
    $('#friendsOld').hidden = true;
    if (!user || !cloud.online) {
      closeDrawer();
      closeAdmin();
      setProfile(null);
      setCount(0);
      return;
    }
    setProfile(profile?.key === user.key ? profile : null);
    try {
      const me = await cloud.call('me');
      if (cloud.user()?.key !== user.key) return;
      if (!me.uid) markOld();
      setProfile({ key: user.key, uid: me.uid, role: me.role ?? 'user', head: !!me.head, avatarV: me.avatarV ?? 0, avatarCrop: me.avatarCrop ?? '' });
      app.profile?.paintMe();
      ping();
      if (!$('#friendsDrawer').hidden) refresh();
    } catch { /* the account code shows sign-in problems */ }
  });

  setInterval(ping, POLL_MS);
  setInterval(() => { if (!$('#friendsDrawer').hidden) refresh(); }, OPEN_POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ping(); });

  app.friends = { open: openDrawer, close: closeDrawer, refresh, openAdmin, lists: () => lists };
}
