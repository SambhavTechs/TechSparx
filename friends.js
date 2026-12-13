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
  const can = (what) => (what === 'admin' ? role() === 'admin' : role() === 'admin' || role() === 'beta_tester');
  app.roleHooks ??= [];

  function setProfile(next) {
    const before = role();
    profile = next;
    document.body.classList.toggle('role-admin', can('admin'));
    document.body.classList.toggle('role-beta', can('beta'));
    const tag = $('#roleTag');
    tag.hidden = !can('beta');
    tag.textContent = role() === 'admin' ? 'ADMIN' : 'BETA';
    tag.className = `role-badge ${role() === 'admin' ? 'admin' : 'beta'}`;
    $('#adminOpen').hidden = !can('admin');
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
    if (p.role === 'admin') return el('small', 'role-badge admin', 'ADMIN');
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

  async function adminSearch() {
    const q = $('#adminSearch').value.trim();
    try {
      const { users } = await cloud.call('adminusers', { q });
      if ($('#adminSearch').value.trim() !== q) return;
      $('#adminList').replaceChildren(...(users.length ? users.map((u) => {
        const joined = new Date(u.created).toLocaleDateString();
        const status = `${u.online ? 'Online' : ago(u.lastSeen)} · joined ${joined}`;
        if (u.role === 'admin') return row(u, status, el('small', 'note locked', 'Admin (server)'));
        const toggle = el('div', 'seg-toggle');
        for (const [value, label] of [['user', 'User'], ['beta_tester', 'Beta tester']]) {
          const b = button(label, u.role === value ? 'active' : '', async () => {
            if (u.role === value) return;
            try {
              await cloud.call('adminrole', { key: u.key, role: value });
              adminMessage(`${u.name} is now ${value === 'beta_tester' ? 'a beta tester' : 'a normal user'}.`, true);
              adminSearch();
              refresh();
            } catch (error) {
              adminMessage(error.message);
            }
          });
          toggle.append(b);
        }
        return row(u, status, toggle);
      }) : [empty('No accounts found.')]));
    } catch (error) {
      adminMessage(/not found/i.test(error.message) ? 'The server needs updating for the admin panel. Run cloud\\deploy.ps1.' : error.message);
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
  $('#adminOpen').addEventListener('click', openAdmin);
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
      setProfile({ key: user.key, uid: me.uid, role: me.role ?? 'user', avatarV: me.avatarV ?? 0, avatarCrop: me.avatarCrop ?? '' });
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
