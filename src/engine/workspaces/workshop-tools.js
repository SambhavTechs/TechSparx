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
import { LiquidSkin } from './liquid.js';
import { PARAMETRIC, centerGeometry } from '../../../geometry.js';
import { PARTS, defaultsFor, makePart } from '../../../machine.js';
import { PROFILES } from '../../../lathe-tools.js';
import { bake } from '../../../asset-pipeline.js';
import { useKinds } from '../../../accounts.js';
import { gate } from './workshop-core.js';

useKinds({ param: (k) => !!PARAMETRIC[k], part: (k) => !!PARTS[k] });

/** Starts the tools. `shelf` is a library section the Part Workshop fills. Returns what the page needs from them. */
export function startTools(core, { active, shelf, engine, busy }) {
  const { app } = core, run = gate(active), failed = [];
  const start = (name, fn, on = app) => { try { run(() => fn(on)); } catch (error) { failed.push(name); console.error(`${name} did not start:`, error); } };
  app.renderFrame = () => core.picture?.(); app.liquidSkin = new LiquidSkin(core.scene);
  const order = { combine: initCombine, cadkeys: initCadKeys, alignpoints: initAlignPoints, build: initBuild, house: initHouse, drilldown: initDrillDown, 'pro-keys': initProKeys, modifiers: initModifiers, meshedit: initMeshEdit, 'surface-glide': initSurfaceGlide, 'action-pill': initActionPill, 'cad-studio': initCadStudio, 'precision-tools': initPrecision, motion: initMotion, walk: initWalk, vision: initVision, 'lathe-tools': initLathe, 'fluid-ssfr': initFluid, meshy: initMeshy, 'higgsfield-bridge': initHiggsfield };
  document.body.append(shelf); for (const [name, fn] of Object.entries(order)) start(name, fn); shelf.remove();
  // The bench tools for circuits built in the Workshop. They keep quiet until there is a circuit here, as the same buttons run the Electronics Lab.
  const wired = () => active() && (kit.bench || core.world.children.some((o) => PARTS[o.userData.part?.kind]?.group === 'electronics'));
  try { gate(wired)(() => initCircuit(app)); } catch (error) { failed.push('circuit'); console.error('circuit did not start:', error); }
  core.rememberToolDefaults();

  /** Opens a .glb from a file or the online library as an editable shape, 2 squares tall. */
  app.addModelFromUrl = async (url, name, credit = '') => {
    busy('Loading model');
    try { const file = await engine.loaders.gltf.loadAsync(url), g = await bake(file.scene, { height: 2, span: 6 }); centerGeometry(g); return app.spawn(g, name, { credit }); }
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
