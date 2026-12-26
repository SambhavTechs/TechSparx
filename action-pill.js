// The Quick-Action Pill: a small bar at the bottom middle of the 3D view that appears only
// while something is picked, with the things you most often do next:
//   Gizmo      cycles on-object handles: red/green/blue move arrows, rotation arcs,
//              scale handles, then off
//   Hole       switches between Solid and Hole
//   Group      joins the picked shapes (pick more with Shift+click)
//   Material   jumps to the material settings in the properties panel
//   Edit Shape points, edges and faces (Edit Mode, Tab)
//   Duplicate  and Delete
// With nothing picked the view stays clear.

const GIZMO = [null, 'translate', 'rotate', 'scale'];
const GIZMO_LABEL = { null: 'Gizmo', translate: 'Move', rotate: 'Rotate', scale: 'Scale' };
const ICON = {
  gizmo: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M21 12l-3-3M21 12l-3 3"/>',
  hole: '<rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="3 2.5"/>',
  group: '<path d="M4 4h10v10H4zM10 10h10v10H10z"/>',
  material: '<circle cx="12" cy="12" r="8"/><path d="M8 9a5 5 0 0 1 5-3"/>',
  edit: '<path d="M5 19l4-1 9-9-3-3-9 9-1 4zM14 6l3 3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  play: '<circle cx="12" cy="7" r="3.2"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0M10 13.5v5l4-2.5z"/>',
  change: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="17" r="2"/>',
  remove: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
};

export function initActionPill(app) {
  const { $, state } = app;
  const pill = document.createElement('div');
  pill.id = 'actionPill';
  pill.className = 'action-pill';
  pill.setAttribute('role', 'toolbar');
  pill.setAttribute('aria-label', 'Quick actions for the picked shape');
  pill.hidden = true;
  const button = (id, label, tip) => `<button type="button" data-act="${id}" data-tip="${tip}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg><span>${label}</span></button>`;
  pill.innerHTML = [
    button('play', 'Play as Character', 'Step into their shoes: first person, W A S D to walk, E to talk, Esc to stop. Key: P'),
    button('change', 'Change', 'Opens the Change / Material drawer: brick, plaster, oak, marble, bouclé, titanium, paint and glass.'),
    button('gizmo', 'Gizmo', 'On-object handles: move arrows, then rotation arcs, then scale handles, then off.'),
    button('hole', 'Hole', 'Switches between Solid and Hole. Key: H'),
    button('group', 'Group', 'Joins the picked shapes into one. Pick more with Shift+click. Keys: Ctrl+G'),
    button('material', 'Material', 'Jumps to the material settings: metal, glass, clear coat, glow and more.'),
    button('edit', 'Edit by Hand', 'Move points, edges and faces. O turns soft falloff on. Key: Tab'),
    button('copy', 'Duplicate', 'Makes a copy. Keys: Ctrl+D'),
    button('remove', 'Delete', 'Deletes the picked shapes. Key: Delete'),
  ].join('');
  ($('#stage') ?? document.body).append(pill);

  const act = {
    play() { app.possess?.(state.selected); },
    change() { if (state.selected) app.living?.openDrawer(state.selected); },
    gizmo() {
      const next = GIZMO[(GIZMO.indexOf(app.gizmoMode()) + 1) % GIZMO.length];
      app.setGizmoMode(next);
      app.toast(next ? `${GIZMO_LABEL[next]} handles: drag the colored ${next === 'rotate' ? 'rings' : next === 'scale' ? 'cubes' : 'arrows'}.` : 'Handles off');
    },
    hole() { if (state.selected) app.setHole(!state.selected.userData.hole); },
    group() {
      if (!state.extra.size) { app.toast('Pick two or more shapes first: Shift+click to add one.'); return; }
      app.combine('group');
    },
    material() {
      if ($('#inspCollapse')?.getAttribute('aria-expanded') === 'false') $('#inspCollapse').click();
      const box = $('#matBox');
      if (!box || box.hidden) { app.toast('This shape has no material settings.'); return; }
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      box.classList.remove('flash');
      void box.offsetWidth;
      box.classList.add('flash');
    },
    edit() { app.editMode?.toggle?.(); },
    copy() { app.copySelected(); },
    remove() { app.deleteSelected(); },
  };
  pill.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || state.busy) return;
    act[b.dataset.act]();
    b.blur();
    refresh();
  });

  function refresh() {
    const obj = state.selected;
    const show = !!obj && !state.presenting && !app.walking && !app.editMode?.active;
    pill.hidden = !show;
    if (!obj) {
      // nothing picked: a clean view, handles go away too
      if (app.gizmoMode()) app.setGizmoMode(null);
      return;
    }
    if (!show) return;
    const mode = app.gizmoMode();
    const g = pill.querySelector('[data-act="gizmo"]');
    g.classList.toggle('active', !!mode);
    g.querySelector('span').textContent = GIZMO_LABEL[mode];
    const hole = pill.querySelector('[data-act="hole"]');
    hole.querySelector('span').textContent = obj.userData.hole ? 'Solid' : 'Hole';
    hole.classList.toggle('active', !!obj.userData.hole);
    pill.querySelector('[data-act="group"]').classList.toggle('dim', !state.extra.size);
    pill.querySelector('[data-act="material"]').hidden = !!obj.userData.person;
    pill.querySelector('[data-act="edit"]').hidden = !!obj.userData.person;
    pill.querySelector('[data-act="play"]').hidden = !obj.userData.person || !app.possess || !!obj.userData.hole || state.extra.size > 0;
    pill.querySelector('[data-act="change"]').hidden = !!obj.userData.person || !app.living || !!obj.userData.hole || !!obj.userData.part;
  }
  app.refreshHooks.push(refresh);

  // Fade while a drag is going on, so the pill never sits under the pointer's work.
  let last = null, lastFlags = -1;
  app.frameHooks.push(() => {
    const type = app.gestureType?.();
    const busy = (type && type !== 'view') || app.gizmoDragging?.();
    const flags = state.extra.size * 16 + (app.editMode?.active ? 8 : 0) + (state.presenting ? 4 : 0) + (app.walking ? 2 : 0) + (state.selected?.userData.hole ? 1 : 0);
    if (state.selected !== last || flags !== lastFlags) { last = state.selected; lastFlags = flags; refresh(); }
    pill.classList.toggle('busy', !!busy);
  });
}
