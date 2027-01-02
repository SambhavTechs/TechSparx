// Puts the regular version's Workshop tools to work in this engine. Each file is used as it is; they
// share the `app` from workshop-core.js. One that fails to start is skipped, and the rest still work.
import '../../../generators.js';            // these three teach machine.js every part an older project can hold
import '../../../electronics.js';
import '../../../pc-parts.js';
import { initCombine } from '../../../combine.js';
import { initCadKeys } from '../../../cadkeys.js';
import { initAlignPoints } from '../../../alignpoints.js';
import { initBuild } from '../../../build.js';
import { initHouse } from '../../../house.js';
import { initDrillDown } from '../../../drilldown.js';
import { initProKeys } from '../../../pro-keys.js';
import { initModifiers } from '../../../modifiers.js';
import { initMeshEdit } from '../../../meshedit.js';
import { initSurfaceGlide } from '../../../surface-glide.js';
import { initActionPill } from '../../../action-pill.js';
import { initCadStudio } from '../../../cad-studio.js';
import { initPrecision } from '../../../precision-tools.js';
import { initMotion } from '../../../motion.js';
import { initWalk } from '../../../walk.js';
import { initVision } from '../../../vision.js';
import { initLathe } from '../../../lathe-tools.js';
import { initExportPro } from '../../../export-pro.js';
import { initCircuit } from '../../../circuit.js';
import { initFluid } from '../../../fluid-ssfr.js';
import { initMeshy } from '../../../meshy.js';
import { initHiggsfield } from '../../../higgsfield-bridge.js';
import { initPeople, makePerson, isKind, PEOPLE } from '../../../people.js';
import { again, photoOf } from '../../../human-cast.js';
import { initSit } from '../../../sit.js';
import { initFaces } from '../../../faces.js';
import { initNpcAI } from '../../../npc-ai.js';
import '../../../world-living-studio.js';
import '../../../humans-living.js';
import { initNeonCircuit } from '../../../neon-circuit.js';
import { initPlayKit } from '../../../play-kit.js';
import { initWorkshopLab } from '../../../workshop-lab.js';
import { initQuests } from '../../../npc-quests.js';
import { initOwnWorld } from '../../../own-world.js';
import { initPlayPhysics } from '../../../play-physics.js';
import { initPlayRuntime } from '../../../play-runtime.js';
import { initBlueprints } from '../../../blueprints.js';
import { initExtras } from '../../../studio-extras.js';
import { useFinish } from '../../../look.js';
import { effects } from '../core/effects.js';
import { initOutdoors } from './outdoors.js';
import { initViewSwitch } from '../../../real-scapes.js';
import { initPictureTools } from './picture-tools.js';
import { LiquidSkin } from './liquid.js';
import { buildCar } from './spline-city.js';
import { PARAMETRIC, centerGeometry } from '../../../geometry.js';
import { PARTS, defaultsFor, makePart } from '../../../machine.js';
import { PROFILES } from '../../../lathe-tools.js';
import { bake, bakeNow } from '../../../asset-pipeline.js';
import { useKinds } from '../../../accounts.js';
import { gate } from './workshop-core.js';

useKinds({ param: (k) => !!PARAMETRIC[k], part: (k) => !!PARTS[k], person: isKind });

/** The cars made in code, standing on their wheels. The paint goes by the name asked for. */
function parkedCar(url) {
  const paints = [0x8c1a16, 0x20324a, 0xd8d8d4, 0x15171a, 0xb98a2f], n = [...url].reduce((t, c) => t + c.charCodeAt(0), 0), car = buildCar(null, paints[n % paints.length], { high: true });
  car.wheels.forEach((w, i) => w.position.set(i % 2 ? 0.8 : -0.8, 0, i < 2 ? 1.35 : -1.35)); return car.group;
}

/** Starts the tools. `shelves` are the library sections they fill: the Part Workshop, people and worlds. Returns what the page needs from them. */
export function startTools(core, { active, shelves, engine, busy }) {
  const { app } = core, { $ } = app, run = gate(active), failed = [];
  const start = (name, fn, on = app) => { try { run(() => fn(on)); } catch (error) { failed.push(name); console.error(`${name} did not start:`, error); } };
  app.renderFrame = () => core.picture?.(); app.liquidSkin = new LiquidSkin(core.scene); app.effects = effects; useFinish((o) => app.applyLook(o));
  app.bakeModel = (root) => { const g = bakeNow(root, { height: 2, span: 6 }); centerGeometry(g); return g; };
  // Older projects can hold walk-in buildings: they still work, but are no longer offered.
  const living = (a) => { window.TechSparxLiving.init(a); a.commands = a.commands.filter((c) => !c.name.startsWith('Add a walk-in building')); };
  const order = { combine: initCombine, cadkeys: initCadKeys, alignpoints: initAlignPoints, people: initPeople, build: initBuild, house: initHouse, 'picture-tools': (a) => initPictureTools(a, { engine, core }), sit: initSit, outdoors: (a) => initOutdoors(a, { engine, core }), 'real-scapes': initViewSwitch, 'world-living-studio': living, drilldown: initDrillDown, 'pro-keys': initProKeys, modifiers: initModifiers, meshedit: initMeshEdit, faces: initFaces, 'npc-ai': initNpcAI, 'surface-glide': initSurfaceGlide, 'humans-living': (a) => window.TechSparxHumans.init(a), 'action-pill': initActionPill, 'cad-studio': initCadStudio, 'precision-tools': initPrecision, motion: initMotion, walk: initWalk, vision: initVision, 'lathe-tools': initLathe, 'fluid-ssfr': initFluid, meshy: initMeshy, 'higgsfield-bridge': initHiggsfield };
  // These look for the circuit and for each other, and give each other a place in the panels, so they come last.
  const games = { 'neon-circuit': initNeonCircuit, 'play-kit': initPlayKit, 'workshop-lab': initWorkshopLab, 'npc-quests': initQuests, 'own-world': initOwnWorld, 'play-physics': initPlayPhysics, 'play-runtime': initPlayRuntime, blueprints: initBlueprints, 'studio-extras': initExtras };
  document.body.append(...shelves); for (const [name, fn] of Object.entries(order)) start(name, fn);
  // The bench tools for circuits built in the Workshop. They keep quiet until there is a circuit here, as the same buttons run the Electronics Lab.
  const wired = () => active() && (kit.bench || core.world.children.some((o) => PARTS[o.userData.part?.kind]?.group === 'electronics'));
  try { gate(wired)(() => initCircuit(app)); } catch (error) { failed.push('circuit'); console.error('circuit did not start:', error); }
  const cast = $('#peopleGrid'), ready = again();
  for (const [id, who] of Object.entries(PEOPLE)) cast.append(app.libraryButton({ name: who.name, image: photoOf(id), tip: who.tip }, () => app.working('Adding', async () => {
    if (!await ready && !await again()) { app.toast('The people could not be loaded. Check your connection and try again.'); return; }
    const person = window.TechSparxHumans.newcomer(id); app.spawn(makePerson(person), who.name, { person });
  })));
  for (const [name, fn] of Object.entries(games)) start(name, fn);
  for (const s of shelves) s.remove(); core.rememberToolDefaults();

  /** Opens a .glb from a file or the online library as an editable shape, 2 squares tall. */
  app.addModelFromUrl = async (url, name, credit = '') => {
    busy('Loading model');
    try { const file = url.startsWith('proc:') ? { scene: parkedCar(url) } : await engine.loaders.gltf.loadAsync(url), g = await bake(file.scene, { height: 2, span: 6 }); centerGeometry(g); return app.spawn(g, name, { credit }); }
    catch (error) { console.error(error); app.toast(`Sorry, "${name}" could not be loaded.`); return null; } finally { busy(''); }
  };
  const kit = {
    failed, wired,
    /** Set while somebody asks for the bench tools with no circuit here yet. */
    bench: false,
    /** The Export window and its backups need the whole project, so they start with accounts. */
    withProject: (whole) => start('export-pro', initExportPro, whole),
    /** Round parts you draw yourself. */
    turned: Object.entries(PROFILES ?? {}).length && PARTS.lathe ? () => app.spawn(makePart('lathe', defaultsFor('lathe')), PARTS.lathe.name, { part: { kind: 'lathe', values: defaultsFor('lathe'), color: PARTS.lathe.color } }) : null,
  };
  return kit;
}
