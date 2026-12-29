// يفحص ملفات GLB (بلا متصفح): الأنيميشنات، السكنات، عدد المثلثات — يكتب models/_probe.json
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const dir = path.join(ROOT, 'models');
const out = { when: new Date().toISOString(), models: {} };

if (fs.existsSync(dir)) {
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.glb')).sort()) {
    try {
      const buf = fs.readFileSync(path.join(dir, f));
      const jlen = buf.readUInt32LE(12);
      const j = JSON.parse(buf.slice(20, 20 + jlen).toString('utf8'));
      const anims = (j.animations || []).map(a => a.name || '(unnamed)');
      let tris = 0;
      for (const m of j.meshes || []) for (const p of m.primitives || []) if (p.indices !== undefined) tris += Math.floor(j.accessors[p.indices].count / 3);
      out.models[f] = {
        sizeKB: Math.round(buf.length / 1024), anims, clips: anims.length,
        meshes: (j.meshes || []).length, skins: (j.skins || []).length, materials: (j.materials || []).length,
        images: (j.images || []).length, tris
      };
      console.log(f.padEnd(16), (buf.length / 1048576).toFixed(2) + 'MB', 'tris=' + tris, 'skins=' + (j.skins || []).length, 'anims=' + JSON.stringify(anims));
    } catch (e) {
      out.models[f] = { error: String(e && e.message || e) };
      console.log('PROBE FAIL', f, e.message);
    }
  }
}
fs.writeFileSync(path.join(dir, '_probe.json'), JSON.stringify(out, null, 1));
