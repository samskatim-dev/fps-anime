// تنزيل الشخصيات الـ١٢ + مكتبات three.js من روابط assets.json (يشتغل داخل GitHub Actions)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets.json'), 'utf8'));
const force = process.argv.includes('--force');

async function download(url, dest, kind) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 1024) {
    return { skipped: true, size: fs.statSync(dest).size };
  }
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (kind === 'glb') {
        if (buf.length < 1024 || buf.slice(0, 4).toString('ascii') !== 'glTF') throw new Error('not a GLB (' + buf.length + ' bytes)');
      } else if (buf.length < 5000) {
        throw new Error('too small (' + buf.length + ')');
      }
      fs.writeFileSync(dest, buf);
      return { size: buf.length };
    } catch (e) {
      lastErr = e;
      await new Promise(r => setTimeout(r, 1200 * attempt));
    }
  }
  throw new Error('download failed: ' + url + ' — ' + (lastErr && lastErr.message));
}


// v0.4: بعض مجسمات Kenney تشير لصور Textures/*.png غير موجودة بالمكتبة المصدر.
// نشيل روابط الخامة الخارجية من الـGLB ونحطّ لون PBR مسطّح (color) بدلاً منها — الملف يضل صغير وما في 404.
const PROP_COLORS = {
  factory_box_large: [0.36, 0.42, 0.5],
  factory_box_small: [0.4, 0.46, 0.54],
  factory_box_wide: [0.34, 0.4, 0.48],
  factory_box_long: [0.38, 0.44, 0.52],
  factory_cone: [0.88, 0.36, 0.1],
  urban_pallet: [0.58, 0.42, 0.25],
  urban_dumpster: [0.16, 0.34, 0.24],
  survival_workbench: [0.46, 0.32, 0.2]
};
function sanitizePropGlb(dest, color) {
  const buf = fs.readFileSync(dest);
  if (buf.length < 20 || buf.slice(0, 4).toString('ascii') !== 'glTF') return false;
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4E4F534A) return false;
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const hasExternal = (json.images || []).some((img) => img.uri && !String(img.uri).startsWith('data:'));
  if (!hasExternal) return false;
  const c = color || [0.5, 0.52, 0.55];
  json.images = [];
  json.textures = [];
  json.samplers = [];
  for (const m of json.materials || []) {
    if (m.pbrMetallicRoughness) {
      const pr = m.pbrMetallicRoughness;
      delete pr.baseColorTexture; delete pr.metallicRoughnessTexture;
      pr.baseColorFactor = [c[0], c[1], c[2], 1];
      if (pr.metallicFactor === undefined) pr.metallicFactor = 0.1;
      if (pr.roughnessFactor === undefined) pr.roughnessFactor = 0.8;
    }
    delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture;
  }
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  const pad = (4 - (js.length % 4)) % 4;
  if (pad) js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const rest = buf.slice(20 + jsonLen);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'ascii');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + js.length + rest.length, 8);
  head.writeUInt32LE(js.length, 12);
  head.writeUInt32LE(0x4E4F534A, 16);
  fs.writeFileSync(dest, Buffer.concat([head, js, rest]));
  return true;
}

let bad = 0;
for (const l of cfg.lib || []) {
  try {
    const r = await download(l.url, path.join(ROOT, l.file), 'js');
    console.log('LIB', l.file, r.skipped ? 'ok (cached)' : 'fetched', r.size);
  } catch (e) { bad++; console.log('LIB FAIL', l.file, e.message); }
}
for (const w of cfg.weapons || []) {
  try {
    const r = await download(w.url, path.join(ROOT, w.file), 'glb');
    console.log('WEAPON', w.id, w.file, r.skipped ? 'ok (cached)' : 'fetched', (r.size / 1024).toFixed(1) + 'KB');
  } catch (e) { bad++; console.log('WEAPON FAIL', w.id, e.message); }
}
for (const pr of cfg.props || []) {
  try {
    const r = await download(pr.url, path.join(ROOT, pr.file), 'glb');
    const fixed = sanitizePropGlb(path.join(ROOT, pr.file), PROP_COLORS[pr.id] || pr.color);
    console.log('PROP', pr.id, pr.file, r.skipped ? 'ok (cached)' : 'fetched', (r.size / 1024).toFixed(1) + 'KB', fixed ? 'textures->flat color' : '');
  } catch (e) { bad++; console.log('PROP FAIL', pr.id, e.message); }
}
for (const m of cfg.models || []) {
  try {
    const r = await download(m.url, path.join(ROOT, m.file), 'glb');
    console.log('MODEL', m.id, m.file, r.skipped ? 'ok (cached)' : 'fetched', (r.size / 1048576).toFixed(2) + 'MB');
  } catch (e) { bad++; console.log('MODEL FAIL', m.id, e.message); }
}
if (bad) { console.error('FAILED downloads:', bad); process.exit(1); }
console.log('all assets ready');
