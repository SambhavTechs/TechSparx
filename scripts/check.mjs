// The one check: every .js file is parsed, and every name imported from another file of ours must really be exported there.
//   node --experimental-vm-modules scripts/check.mjs
import vm from 'node:vm';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), files = readdirSync(root).filter((f) => f.endsWith('.js')), bad = [];
const exportsOf = new Map(), clean = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
for (const f of files) {
  const text = readFileSync(resolve(root, f), 'utf8');
  try { if (vm.SourceTextModule) new vm.SourceTextModule(text, { identifier: f }); else new vm.Script(text); } catch (e) { bad.push(`${f}: ${e.message} ${(e.stack ?? '').split('\n')[0]}`); }
  const names = new Set(), src = clean(text);
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|class|const|let|var)\s+([\w$]+)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const n of m[1].split(',')) { const w = n.trim().split(/\s+as\s+/); if (w.at(-1)) names.add(w.at(-1)); }
  for (const m of src.matchAll(/export\s+const\s+\{([^}]*)\}/g)) for (const n of m[1].split(',')) names.add(n.split(':').at(-1).trim());
  for (const m of src.matchAll(/export\s+(?:const|let)\s+([^;\n]*)/g)) for (const n of m[1].matchAll(/(?:^|,\s*)([\w$]+)\s*=/g)) names.add(n[1]);
  if (/export\s+default/.test(src)) names.add('default');
  exportsOf.set(f, names);
}
for (const f of files) {
  const src = clean(readFileSync(resolve(root, f), 'utf8'));
  for (const m of src.matchAll(/(?:import|export)\s*(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*['"](\.\/[^'"]+)['"]/g)) {
    const to = basename(m[3].split('?')[0]); if (!existsSync(resolve(root, m[3].split('?')[0]))) { bad.push(`${f}: ${m[3]} does not exist`); continue; }
    for (const n of (m[2] ?? '').split(',')) { const name = n.trim().split(/\s+as\s+/)[0]; if (name && exportsOf.has(to) && !exportsOf.get(to).has(name)) bad.push(`${f}: ${to} does not export ${name}`); }
  }
  for (const m of src.matchAll(/import\(\s*['"](\.\/[^'"]+)['"]\s*\)/g)) if (!existsSync(resolve(root, m[1].split('?')[0]))) bad.push(`${f}: ${m[1]} does not exist`);
}
JSON.parse(readFileSync(resolve(root, 'index.html'), 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
console.log(bad.length ? bad.join('\n') : `OK: ${files.length} files`); process.exit(bad.length ? 1 : 0);
