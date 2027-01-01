// The Controls panel: every keyboard and trackpad command in one place.
// Opened from the keyboard button in the top bar, or by pressing ?.

// Keys that are pressed together are joined with +, choices with a slash.
const GROUPS = [
  ['Editing', [
    ['Ctrl + Z', 'Undo'],
    ['Ctrl + Y / Ctrl + Shift + Z', 'Redo'],
    ['Ctrl + S', 'Save'],
    ['Ctrl + Shift + D', 'Reset the shape and the tool settings'],
    ['Delete / Backspace', 'Delete the selected shape'],
    ['Esc', 'Close menus and panels'],
  ]],
  ['Building', [
    ['Ctrl + D', 'Copy in place. Move, turn or resize the copy, press again to repeat that'],
    ['H', 'Switch between Solid and Hole'],
    ['Ctrl + G', 'Group: holes cut into the solids'],
    ['Ctrl + Shift + G', 'Ungroup back into the pieces'],
    ['M', 'Mirror left to right'],
    ['Shift + M', 'Mirror front to back'],
    ['Alt + M', 'Mirror upside down'],
    ['D', 'Drop onto what is underneath'],
    ['L', 'Align: dots to line up two or more picked shapes'],
  ]],
  ['Circuits', [
    ['Click / drag from a pin', 'With Wire on: join two pins. Drag a plug to move that end'],
    ['Click a wire', 'Bend it, color it, lay it out neatly or remove it'],
    ['F', 'Close-up of the picked board or breadboard'],
    ['Delete', 'Remove the picked wire'],
    ['Esc', 'Let go of the wire, then put the Wire tool away'],
    ['Ctrl + Enter (in code)', 'Keep the sketch and start it again'],
  ]],
  ['Play Game', [
    ['Alt + P', 'Start playing, and stop'],
    ['W A S D, Shift', 'Move and sprint'],
    ['Space', 'Jump, climb a ledge, or let go of the rope'],
    ['E', 'Use, talk, take a zipline or throw your rope'],
    ['F', 'Get into the nearest car, or out of it'],
    ['T', 'Slow motion'],
    ['C', 'Photo Mode. Enter saves the picture'],
    ['V', 'Third person or first person'],
    ['R', 'Tumble'],
  ]],
  ['Pro moves (mouse over the 3D view)', [
    ['G / R / S', 'Move, turn or resize with the mouse. Click or Enter keeps it, right-click or Esc cancels'],
    ['then X / Y / Z', 'Keep it on that axis. Shift + X keeps it off that axis'],
    ['then type a number', 'An exact amount: mm, degrees, or how many times bigger'],
    ['Shift / Ctrl (held)', 'Go slowly / snap to steps'],
    ['F3', 'Search every command by name'],
    ['Shift + S', 'Snap menu: floor, grid, middle, onto the picked one'],
    ['Shift + A', 'Draw a curve tube: click points, Enter to finish'],
    ['Shift + O', 'Outliner: show, hide or lock each object'],
    ['Alt (held while dragging)', 'Drag without the laser guides'],
    ['Numpad .', 'Zoom to the picked shape'],
    ['Z', 'Shading: wireframe, clay, material, studio, or Studio Ray Trace (then 1 to 5)'],
  ]],
  ['Precision', [
    ['Shift + click', 'Pick more edges, or more parts for a pattern'],
    ['Shift (held while dragging)', 'Finer steps: 0.1 mm'],
    ['Enter', 'Close the polygon, or finish the picked edges'],
    ['Backspace', 'Take back the last polygon corner'],
    ['Esc', 'Step back, then leave the tool'],
  ]],
  ['Edit Mode (Tab)', [
    ['Tab', 'Edit the picked shape\'s points and faces. Tab again when done'],
    ['1 / 2 / 3', 'Pick points, edges or faces'],
    ['Click / Shift + click / drag', 'Pick, pick more, or box-pick'],
    ['A', 'Pick all, or none'],
    ['E', 'Extrude the picked faces'],
    ['I', 'Inset the picked faces'],
    ['O', 'Soft falloff: nearby points follow. Scroll to change how far'],
    ['Delete', 'Remove the picked faces'],
  ]],
  ['Move a selected shape', [
    ['↑ / ↓', 'Move it away or closer'],
    ['← / →', 'Move it left or right'],
    ['Shift + Arrow', 'Move it further'],
    ['Page Up / Fn + ↑', 'Move it up'],
    ['Page Down / Fn + ↓', 'Move it down'],
  ]],
  ['Camera', [
    ['Drag empty space', 'Rotate the view'],
    ['Right-click + drag', 'Slide the view (rotates with drawing tools)'],
    ['Two-finger scroll / Wheel', 'Zoom in and out'],
  ]],
  ['Walk mode (Dive In)', [
    ['W / ↑', 'Walk forward'],
    ['S / ↓', 'Walk back'],
    ['A / ←', 'Step left'],
    ['D / →', 'Step right'],
    ['Q / E', 'Turn left or right'],
    ['Shift', 'Hold to walk faster'],
    ['Drag', 'Look around'],
    ['Esc', 'Leave walk mode'],
  ]],
  ['Walk-in homes', [
    ['V', 'Enter the nearest home'],
  ]],
  ['Play as Character', [
    ['P', 'Play as the picked person, or the nearest one'],
    ['W A S D / Arrows', 'Walk'],
    ['Shift', 'Hold to run'],
    ['Mouse', 'Look around'],
    ['Space', 'Jump'],
    ['1 2 3', 'Use attack 1, 2 or 3'],
    ['Click', 'Use attack 1'],
    ['E', 'Talk to the person in front of you, or take their quest'],
    ['5 6 7 8', 'Compliment, joke, ask about work, say sorry'],
    ['M', 'Voices and city sound on or off'],
    ['Esc', 'Stop playing'],
  ]],
  ['Chat and voice', [
    ['C', 'Open or close the chat'],
    ['F', 'Open or close your friend list'],
    ['Enter', 'Send your message'],
    ['Join Voice', 'Start or join a call, from inside the chat'],
    ['Mute / Deafen / Leave', 'Buttons shown while you are in a call'],
  ]],
  ['Other', [
    ['?', 'Open or close this panel'],
    ['[', 'Hide or show the shapes panel'],
    [']', 'Hide or show the properties panel'],
    ['Esc', 'Leave presentation or the tour'],
    ['← / →', 'Previous or next step in the tour'],
    ['Enter', 'Confirm a photo crop'],
  ]],
];

const node = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text ?? '' });

function keys(text) {
  const box = node('span', 'ctl-keys');
  text.split(' / ').forEach((choice, i) => {
    if (i) box.append(node('em', '', 'or'));
    choice.split(' + ').forEach((key, j) => {
      if (j) box.append(node('em', '', '+'));
      box.append(node('kbd', '', key));
    });
  });
  return box;
}

const panel = document.querySelector('#controlsPanel');
const list = document.querySelector('#controlsList');
for (const [title, rows] of GROUPS) {
  const group = node('section', 'ctl-group');
  group.append(node('h3', '', title));
  for (const [press, does] of rows) {
    const row = node('div', 'ctl-row');
    row.append(node('span', 'ctl-does', does), keys(press));
    group.append(row);
  }
  list.append(group);
}

const show = (open) => { panel.hidden = !open; };
document.querySelector('#controlsBtn').addEventListener('click', () => show(true));
document.querySelector('#controlsClose').addEventListener('click', () => show(false));
panel.addEventListener('click', (e) => { if (e.target === panel) show(false); });
// C for the chat and F for friends, unless you are typing or a window is open.
const SHORTCUTS = { c: '#chatBtn', f: '#friendsBtn' };
window.addEventListener('keydown', (e) => {
  const id = SHORTCUTS[e.key.toLowerCase()];
  if (!id || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
  if (e.target.matches?.('input, textarea, select, [contenteditable]')) return;
  if ([...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
  const button = document.querySelector(id);
  if (button.hidden) return;            // signed out, or no chat to open yet
  e.preventDefault();                   // so the letter is not typed into the box that opens
  button.click();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return show(false);
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target.matches?.('input, textarea, select, [contenteditable]')) return;
  if (panel.hidden && [...document.querySelectorAll('.overlay')].some((o) => !o.hidden)) return;
  show(panel.hidden);
});
