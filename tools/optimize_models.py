#!/usr/bin/env python3
# يجهّز موديلات لوفي/تانجيرو/غوكو/فيجيتا من المصادر الخام:
# - يشيل morph targets الزائدة (لوفي 18MB -> 1.6MB)
# - يثبّت الأذرع المفرودة T-pose لوضعية وقوف طبيعية (الموديلات اللي بلا أنيميشن)
# - يخفّض الخامات لحد 512 بكسل ويحوّلها JPEG إذا بلا شفافية
# - يبقي الأنيميشنات المطلوبة بس (تانجيرو: Idle/Walk/Run/Hit/DashSlash/SwordCombo)
# المصادر الخام بتنزّلها tools/fetch_assets.mjs ع tmp/src/
import os, io, json, struct, math, sys
import numpy as np
from PIL import Image

ROOT = os.getcwd()

def load_glb(fn):
    b = open(fn, 'rb').read()
    magic, ver, length = struct.unpack('<4sII', b[:12])
    off = 12; chunks = []
    while off < length:
        clen, ctype = struct.unpack('<II', b[off:off+8]); off += 8
        chunks.append((ctype, b[off:off+clen])); off += clen
    j = json.loads(chunks[0][1].decode('utf8'))
    binc = chunks[1][1] if len(chunks) > 1 else b''
    return j, binc

def save_glb(j, binc, fn):
    # strip byteOffset/byteLength keys that we manage
    jb = json.dumps(j, separators=(',', ':')).encode('utf8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    binc = binc + b'\0' * ((4 - len(binc) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(binc)
    os.makedirs(os.path.dirname(fn) or '.', exist_ok=True)
    with open(fn, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack('<II', len(binc), 0x004E4942)); f.write(binc)

def trs(n):
    M = np.eye(4, dtype=np.float32)
    if 'matrix' in n:
        return np.array(n['matrix'], dtype=np.float32).reshape(4, 4).T
    t = np.array(n.get('translation', [0, 0, 0]), dtype=np.float32)
    r = np.array(n.get('rotation', [0, 0, 0, 1]), dtype=np.float32)
    s = np.array(n.get('scale', [1, 1, 1]), dtype=np.float32)
    x, y, z, w = r
    R = np.array([
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]], dtype=np.float32)
    M[:3, :3] = R * s[None, :]
    M[:3, 3] = t
    return M

def global_mats(j):
    nodes = j['nodes']; parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []): parent[c] = i
    Gm = {}
    def gm(i):
        if i in Gm: return Gm[i]
        m = trs(nodes[i])
        if i in parent: m = gm(parent[i]) @ m
        Gm[i] = m
        return m
    for i in range(len(nodes)): gm(i)
    return Gm

def mat_to_quat(m):
    t = m[0, 0] + m[1, 1] + m[2, 2]
    if t > 0:
        s = math.sqrt(t + 1) * 2; w = 0.25 * s; x = (m[2, 1]-m[1, 2]) / s; y = (m[0, 2]-m[2, 0]) / s; z = (m[1, 0]-m[0, 1]) / s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1 + m[0, 0]-m[1, 1]-m[2, 2]) * 2; w = (m[2, 1]-m[1, 2]) / s; x = 0.25 * s; y = (m[0, 1]+m[1, 0]) / s; z = (m[0, 2]+m[2, 0]) / s
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1 + m[1, 1]-m[0, 0]-m[2, 2]) * 2; w = (m[0, 2]-m[2, 0]) / s; x = (m[0, 1]+m[1, 0]) / s; y = 0.25 * s; z = (m[1, 2]+m[2, 1]) / s
    else:
        s = math.sqrt(1 + m[2, 2]-m[0, 0]-m[1, 1]) * 2; w = (m[1, 0]-m[0, 1]) / s; x = (m[0, 2]+m[2, 0]) / s; y = (m[1, 2]+m[2, 1]) / s; z = 0.25 * s
    return [x, y, z, w]

def rot_axis(axis, deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    if axis == 'x': return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    if axis == 'y': return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def apply_poses(j, poses):
    nodes = j['nodes']; names = [n.get('name', '') for n in nodes]
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []): parent[c] = i
    Gm = global_mats(j)
    for (bn, axis, deg) in poses:
        idxs = [i for i, nm in enumerate(names) if nm == bn] or [i for i, nm in enumerate(names) if nm.startswith(bn)]
        if not idxs:
            print('  WARN bone not found:', bn); continue
        i = idxs[0]; p = parent.get(i)
        gp = Gm[i][:3, 3]; R = rot_axis(axis, deg)
        Tp = np.eye(4); Tp[:3, :3] = R; Tp[:3, 3] = gp - R @ gp
        Mnew = Tp @ Gm[i]
        Pg4 = Gm[p] if p is not None else np.eye(4)
        Lnew = np.linalg.inv(Pg4) @ Mnew
        q = mat_to_quat(Lnew[:3, :3])
        nodes[i]['rotation'] = [float(x) for x in q]
        print('  posed', bn, 'idx', i)

def optimize(src, dst, keep_anims=None, rename_anims=None, poses=None, max_tex=512, strip_morph=True, drop_vrm=True, jpeg_q=82, keep_anims_re=None):
    j, binc = load_glb(src)
    if poses: apply_poses(j, poses)
    if strip_morph:
        for m in j.get('meshes', []):
            m.pop('weights', None)
            for p in m.get('primitives', []):
                p.pop('targets', None)
    if 'animations' in j:
        if keep_anims is not None:
            keep = [a for a in j['animations'] if (a.get('name') or '') in keep_anims]
            j['animations'] = keep
            if not keep: del j['animations']
        if keep_anims_re:
            import re as _re
            pat = _re.compile(keep_anims_re, _re.I)
            keep2 = [a for a in j.get('animations', []) if pat.search(a.get('name') or '')]
            if keep2 and len(keep2) < len(j.get('animations', [])):
                j['animations'] = keep2
                print('  kept anims:', [a.get('name') for a in keep2])
            else:
                print('  anims (fallback keep all):', [a.get('name') for a in j.get('animations', [])])
        if rename_anims:
            for a in j.get('animations', []):
                nm = a.get('name') or ''
                if nm in rename_anims: a['name'] = rename_anims[nm]
        for a in j.get('animations', []):
            chans = []
            for ch in a.get('channels', []):
                if ch.get('target', {}).get('path') not in ('translation', 'rotation'): continue
                chans.append(ch)
            new_s = []; old2new = {}
            for ch in chans:
                si = ch['sampler']
                if si not in old2new:
                    old2new[si] = len(new_s); new_s.append(a['samplers'][si])
                ch['sampler'] = old2new[si]
            a['channels'] = chans; a['samplers'] = new_s
    if drop_vrm and 'extensions' in j:
        j['extensions'].pop('VRM', None)
        if not j['extensions']: del j['extensions']
        j['extensionsUsed'] = [e for e in j.get('extensionsUsed', []) if e != 'VRM']
        if not j['extensionsUsed']: j.pop('extensionsUsed', None)
        j.pop('extensionsRequired', None)
    for m in j.get('materials', []):
        if 'extensions' in m:
            m['extensions'].pop('VRM', None)
            if not m['extensions']: del m['extensions']
    used = set()
    for m in j.get('meshes', []):
        for p in m.get('primitives', []):
            for v in p.get('attributes', {}).values(): used.add(v)
            if 'indices' in p: used.add(p['indices'])
            for t in p.get('targets', []):
                for v in t.values(): used.add(v)
    for sk in j.get('skins', []):
        if 'inverseBindMatrices' in sk: used.add(sk['inverseBindMatrices'])
    for a in j.get('animations', []):
        for s in a.get('samplers', []):
            used.add(s['input']); used.add(s['output'])
    acc_old = sorted(used)
    amap = {o: i for i, o in enumerate(acc_old)}
    new_acc = []; used_bv = set()
    for o in acc_old:
        a = json.loads(json.dumps(j['accessors'][o]))
        if 'bufferView' in a: used_bv.add(a['bufferView'])
        new_acc.append(a)
    for im in j.get('images', []):
        if 'bufferView' in im: used_bv.add(im['bufferView'])
    img_bv_to_img = {}
    for ii, im in enumerate(j.get('images', [])):
        if 'bufferView' in im: img_bv_to_img.setdefault(im['bufferView'], []).append(ii)
    new_bin = bytearray(); bv_map = {}; new_bvs = []
    for bvo in sorted(used_bv):
        bv = j['bufferViews'][bvo]
        start = bv.get('byteOffset', 0); ln = bv['byteLength']
        data = binc[start:start+ln]
        newmime = None
        if bvo in img_bv_to_img:
            try:
                im = Image.open(io.BytesIO(data))
                w, h = im.size
                has_alpha = im.mode in ('RGBA', 'LA') and (np.array(im.getchannel('A')).min() < 250)
                if max(w, h) > max_tex:
                    sc = max_tex / max(w, h)
                    im2 = im.resize((max(1, int(w*sc)), max(1, int(h*sc))), Image.LANCZOS)
                else:
                    im2 = im
                buf = io.BytesIO()
                if has_alpha:
                    im2.save(buf, format='PNG', optimize=True); newmime = 'image/png'
                else:
                    if im2.mode in ('RGBA', 'LA', 'P'): im2 = im2.convert('RGB')
                    im2.save(buf, format='JPEG', quality=jpeg_q, optimize=True); newmime = 'image/jpeg'
                data = buf.getvalue()
            except Exception as e:
                print('  img resize err', e)
        pad = (4 - len(new_bin) % 4) % 4
        new_bin += b'\0' * pad
        off = len(new_bin); new_bin += data
        nbv = {k: v for k, v in bv.items() if k not in ('byteOffset', 'byteLength')}
        nbv['buffer'] = 0; nbv['byteOffset'] = off; nbv['byteLength'] = len(data)
        bv_map[bvo] = len(new_bvs); new_bvs.append(nbv)
        if newmime:
            for ii in img_bv_to_img[bvo]: j['images'][ii]['mimeType'] = newmime
    for a in new_acc:
        if 'bufferView' in a: a['bufferView'] = bv_map[a['bufferView']]
    for m in j.get('meshes', []):
        for p in m.get('primitives', []):
            p['attributes'] = {k: amap[v] for k, v in p.get('attributes', {}).items()}
            if 'indices' in p: p['indices'] = amap[p['indices']]
            if 'targets' in p: p['targets'] = [{k: amap[v] for k, v in t.items()} for t in p['targets']]
    for sk in j.get('skins', []):
        if 'inverseBindMatrices' in sk: sk['inverseBindMatrices'] = amap[sk['inverseBindMatrices']]
    for a in j.get('animations', []):
        for s in a.get('samplers', []):
            s['input'] = amap[s['input']]; s['output'] = amap[s['output']]
    for im in j.get('images', []):
        if 'bufferView' in im: im['bufferView'] = bv_map[im['bufferView']]
    j['accessors'] = new_acc
    j['bufferViews'] = new_bvs
    j['buffers'] = [{'byteLength': len(new_bin)}]
    save_glb(j, bytes(new_bin), dst)
    print('OK', src, '->', dst, round(os.path.getsize(dst)/1024), 'KB')

KEEP_RE = r'^(Idle_Loop|Walk_Loop|Jog_Fwd_Loop|Sprint_Loop|Jump_Start|Jump_Loop|Jump_Land|Crouch_Idle_Loop|Crouch_Fwd_Loop|Pistol_Shoot|Pistol_Aim_Neutral|Pistol_Reload|Hit_Chest|Death01|Roll)$'
SPECS = [
  # v0.5 — أوبريترز واقعيين: Quaternius Universal Base Characters + UAL1/2 (٨٦ أنيميشن) -> نموذج خفيف بكليبات الحركة الأساسية
  dict(id='operator_m', src='tmp/src/operator_m.glb', dst='models/operator_m.glb', max_tex=256, keep_anims_re=KEEP_RE),
  dict(id='operator_f', src='tmp/src/operator_f.glb', dst='models/operator_f.glb', max_tex=256, keep_anims_re=KEEP_RE),
]


if __name__ == '__main__':
    for sp in SPECS:
        src = os.path.join(ROOT, sp['src'])
        if not os.path.exists(src):
            print('SKIP (missing)', src); continue
        kw = {k: v for k, v in sp.items() if k not in ('id', 'src', 'dst')}
        optimize(src, os.path.join(ROOT, sp['dst']), **kw)
