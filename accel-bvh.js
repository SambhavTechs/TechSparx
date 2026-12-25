// Fast picking: a tree of boxes round the triangles of every detailed shape (three-mesh-bvh), so finding what the
// mouse, a foot or a sun ray hits takes well under a millisecond instead of trying each triangle in turn.
//
// A tree is only made for shapes with many triangles, the second time something asks about them unchanged. A shape
// that is being sculpted changes all the time, so it is searched the plain way until it rests. The order of the
// triangles is never touched (`indirect`), so tools that remember triangle numbers keep working. If the library
// cannot be downloaded, picking works as it always did.

import * as THREE from 'three';

const MANY = 300;                                     // triangles: below this the plain way is just as quick
const plain = THREE.Mesh.prototype.raycast;
const known = new WeakMap();                          // geometry -> { mark, tree }
const mark = (g) => `${g.attributes.position?.version},${g.attributes.position?.count},${g.index?.version ?? -1},${g.index?.count ?? 0}`;
export const picking = { ready: false, trees: 0 };

import('three-mesh-bvh').then(({ computeBoundsTree, disposeBoundsTree, acceleratedRaycast }) => {
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;

  function ready(g) {
    const count = (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
    if (count < MANY || g.drawRange.count !== Infinity || g.attributes.position.isInterleavedBufferAttribute || Object.keys(g.morphAttributes).length) return false;
    const now = mark(g), was = known.get(g);
    if (was?.mark === now) {
      if (was.tree === undefined) {
        try { g.boundsTree = null; g.computeBoundsTree({ indirect: true, maxLeafTris: 12 }); was.tree = g.boundsTree; picking.trees++; } catch { was.tree = null; }
      }
      return !!was.tree;
    }
    if (g.boundsTree) g.boundsTree = null;
    known.set(g, { mark: now, tree: undefined });
    return false;
  }
  THREE.Mesh.prototype.raycast = function raycast(raycaster, hits) {
    (this.geometry?.attributes?.position && ready(this.geometry) ? acceleratedRaycast : plain).call(this, raycaster, hits);
  };
  picking.ready = true;
}).catch((error) => console.warn('accel-bvh: picking the plain way', error.message));

window.TechSparxPicking = picking;
