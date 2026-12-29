// Finds the best real human head there is, without ever leaving the screen empty:
//   1. models/actor_head.glb        a head you compiled yourself with scripts/build_actor_glb.py
//   2. models/photoreal_human.glb   any scan or MetaHuman you put there
//   3. public/models/actor_head.glb the Light Stage head with 53 expressions that ships with TechSparx
// and "Photo Scan" fetches a photogrammetry head from the three.js examples (Lee Perry-Smith, Infinite-Realities, CC BY 3.0).

const here = (path) => new URL(path, import.meta.url).href;
const there = async (url) => { try { const r = await fetch(url, { method: 'HEAD', cache: 'no-cache' }); return r.ok && !/text\/html/.test(r.headers.get('content-type') ?? ''); } catch { return false; } };
const open = async (app, options) => { try { await (await import('./actor-studio.js')).openActorStudio(app, options); } catch (error) { console.warn('head-loader', error); app.toast('The face could not be opened. Check your connection and try again.'); } };

let found = null;
const search = () => (found ??= Promise.all([there(here('./models/actor_head.glb')), there(here('./models/photoreal_human.glb'))]));

export async function openActor(app) {
  const [head, human] = await search(); let file = null;
  if (human) try { file = new File([await (await fetch(here('./models/photoreal_human.glb'))).blob()], 'photoreal_human.glb'); } catch { /* the shipped head will do */ }
  await open(app, { head: head ? here('./models/actor_head.glb') : undefined, file });
}

const SCAN = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/LeePerrySmith/';
let scan = null;
export async function openPhotoScan(app) {
  await app.working('Fetching a photo scan (0.7 MB)', async () => {
    try {
      scan ??= await (async () => {
        const [THREE, { GLTFLoader }, { GLTFExporter }] = await Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/exporters/GLTFExporter.js')]), pictures = new THREE.TextureLoader();
        const [gltf, map, normalMap] = await Promise.all([new GLTFLoader().loadAsync(`${SCAN}LeePerrySmith.glb`), pictures.loadAsync(`${SCAN}Map-COL.jpg`), pictures.loadAsync(`${SCAN}Infinite-Level_02_Tangent_SmoothUV.jpg`)]);
        map.colorSpace = THREE.SRGBColorSpace; map.flipY = normalMap.flipY = false; for (const t of [map, normalMap]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
        // these pictures were made for shapes read the other way up
        gltf.scene.traverse((o) => { if (!o.isMesh) return; const uv = o.geometry.attributes.uv; for (let i = 0; uv && i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); o.name = 'Head_Skin'; o.material = new THREE.MeshStandardMaterial({ name: 'Head_Skin', map, normalMap, normalScale: new THREE.Vector2(0.8, -0.8), roughness: 0.55 }); });
        return new File([await new GLTFExporter().parseAsync(gltf.scene, { binary: true })], 'Photo scan by Infinite-Realities.glb');
      })();
    } catch (error) { console.warn('head-loader: no photo scan', error); app.toast('The photo scan could not be downloaded, so here is the built-in Light Stage head.'); }
  });
  await open(app, { file: scan });
}

// Import MetaHuman / 3D Scan: the file never leaves this computer.
export function importHuman(app) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.glb,.gltf,.fbx' });
  input.addEventListener('change', () => { if (input.files[0]) open(app, { file: input.files[0] }); });
  input.click();
}
