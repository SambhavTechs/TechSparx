// Bone names of the code-driven rig, parents before children.
export const BONES = Object.freeze([
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  ...['L', 'R'].flatMap((id) =>
    ['collar', 'upper', 'lower', 'hand', 'thigh', 'shin', 'foot', 'toe'].map((name) => name + id),
  ),
]);
