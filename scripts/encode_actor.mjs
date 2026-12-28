// Helper for build_actor_glb.py: the three jobs whose encoders only exist as WebAssembly.
//   node encode_actor.mjs simplify job.json    triangle lists for each level of detail (meshoptimizer)
//   node encode_actor.mjs pack job.json        Meshopt-compressed buffers and KTX2 pictures
// The encoders are fetched once, at fixed versions, into the system's temp folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const CDN = 'https://cdn.jsdelivr.net/', TOOLS = path.join(os.tmpdir(), 'techsparx-actor-tools');
async function tool(name, address) {
  const file = path.join(TOOLS, name);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(TOOLS, { recursive: true });
    const answer = await fetch(CDN + address);
    if (!answer.ok) throw new Error(`Could not fetch ${address}: ${answer.status}`);
    fs.writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  }
  return file;
}
const meshopt = async (kind) => {
  const lib = (await import(pathToFileURL(await tool(`meshopt_${kind}_0220.mjs`, `npm/meshoptimizer@0.22.0/meshopt_${kind}.module.js`))))[kind === 'encoder' ? 'MeshoptEncoder' : 'MeshoptSimplifier'];
  await lib.ready;
  return lib;
};

const [mode, jobFile] = process.argv.slice(2), dir = path.dirname(jobFile), job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
const read = (name) => { const b = fs.readFileSync(path.join(dir, name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

if (mode === 'simplify') {
  const S = await meshopt('simplifier');
  S.useExperimentalFeatures = true;
  for (const part of job.parts) {
    const position = new Float32Array(read(part.position)), extra = new Float32Array(read(part.extra)), stride = part.weights.length;
    let index = new Uint32Array(read(part.index));
    part.targets.forEach((target, level) => {
      // each level starts from the one before, so all levels use the same few corners
      if (target * 3 < index.length) index = S.simplifyWithAttributes(index, position, 3, extra, stride, part.weights, null, target * 3, 1, [])[0];
      fs.writeFileSync(path.join(dir, `${part.name}.lod${level}.bin`), new Uint8Array(index.buffer, index.byteOffset, index.byteLength));
    });
  }
} else {
  const E = await meshopt('encoder');
  for (const v of job.views) fs.writeFileSync(path.join(dir, `${v.file}.mo`), E.encodeGltfBuffer(new Uint8Array(read(v.file)), v.count, v.stride, v.mode));
  if (job.images.length) {
    const Basis = createRequire(import.meta.url)(await tool('basis_encoder_1164.cjs', 'gh/BinomialLLC/basis_universal@1.16.4/webgl/encoder/build/basis_encoder.js'));
    const B = await Basis({ wasmBinary: fs.readFileSync(await tool('basis_encoder_1164.wasm', 'gh/BinomialLLC/basis_universal@1.16.4/webgl/encoder/build/basis_encoder.wasm')) });
    B.initializeBasis();
    for (const i of job.images) {
      const e = new B.BasisEncoder(), out = new Uint8Array(i.width * i.height * 4 + 65536);
      e.setCreateKTX2File(true);
      e.setUASTC(i.uastc);
      if (i.uastc) { e.setKTX2UASTCSupercompression(true); e.setPackUASTCFlags(2); e.setRDOUASTC(true); e.setRDOUASTCQualityScalar(i.rdo ?? 1); } else { e.setQualityLevel(220); e.setCompressionLevel(2); }
      e.setKTX2SRGBTransferFunc(i.srgb); e.setPerceptual(i.srgb); e.setMipSRGB(i.srgb); e.setMipGen(true);
      if (i.wrap) e.setMipWrapping(true);
      if (!e.setSliceSourceImage(0, new Uint8Array(read(i.file)), i.width, i.height, false)) throw new Error(`${i.file} was refused`);
      const size = e.encode(out);
      if (!size) throw new Error(`${i.file} could not be packed`);
      fs.writeFileSync(path.join(dir, `${i.file}.ktx2`), out.subarray(0, size));
      e.delete();
    }
  }
}
