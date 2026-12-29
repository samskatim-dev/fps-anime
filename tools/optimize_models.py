#!/usr/bin/env python3
# يجهّز الموديلات من المصادر الخام (أوبريترز Quaternius + UAL v0.5):
# - يشيل morph targets الزائدة
# - يخفّض الخامات لحد max_tex ويحوّلها JPEG إذا بلا شفافية
# - يبقي الأنيميشنات المطلوبة بس
# - v0.5c: ضغط الأنيميشن — رمي قنوات الأصابع/المساعدة، ترجمة للورك/الجذر بس، تقليل العيّنات لـ 12fps
# المصادر الخام بتنزّلها tools/fetch_assets.mjs ع tmp/src/
import os, io, json, struct, math, sys, re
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

# ---------- v0.5c: ضغط الأنيميشن ----------
ANIM_DROP_RE = re.compile(r'finger|thumb|index|middle|ring|pinky|little|toe|ik|twist|roll|handslot|weapon|prop', re.I)
ANIM_HIP_RE = re.compile(r'hip|pelvis|root', re.I)

def _acc_read(j, binc, ai):
    a = j['accessors'][ai]
    if a.get('componentType') != 5126 or 'sparse' in a:
        return None
    bv = j['bufferViews'][a['bufferView']]
    comp = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}.get(a['type'])
    if not comp:
        return None
    stride = bv.get('byteStride')
    if stride and stride != comp * 4:
        return None
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    n = a['count'] * comp
    if off + n * 4 > len(binc):
        return None
    arr = np.frombuffer(bytes(binc), dtype='<f4', count=n, offset=off).astype(np.float32)
    return arr.reshape(a['count'], comp).copy()

def _acc_add(j, binc, arr, typ):
    data = arr.astype('<f4').tobytes()
    pad = (4 - len(binc) % 4) % 4
    if pad: binc += b'\0' * pad
    off = len(binc); binc += data
    j['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data)})
    acc = {'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': int(arr.shape[0]), 'type': typ}
    if typ == 'SCALAR':
        acc['min'] = [float(arr.min())]
        acc['max'] = [float(arr.max())]
    j['accessors'].append(acc)
    return len(j['accessors']) - 1

def compress_anims(j, binc, target_fps=12, max_keys_per_clip=600):
    """يرجّع binc الجديد (bytearray) بعد ضغط كل الأنيميشنات."""
    nodes = j.get('nodes', [])
    bb = bytearray(binc)
    def node_name(i):
        try:
            n = nodes[i]
            return (n.get('name') or '')
        except Exception:
            return ''
    for a in j.get('animations', []):
        try:
            keep = []
            for ch in a.get('channels', []):
                t = ch.get('target', {})
                node = t.get('node'); path = t.get('path')
                if node is None or path not in ('rotation', 'translation'):
                    continue
                nm = node_name(node)
                if ANIM_DROP_RE.search(nm):
                    continue
                if path == 'translation' and not ANIM_HIP_RE.search(nm):
                    continue
                keep.append(ch)
            if not keep:
                continue
            cache = {}
            new_samplers = []
            for ch in keep:
                si = ch['sampler']
                s = a['samplers'][si]
                key = (s.get('input'), s.get('output'), s.get('interpolation', 'LINEAR'))
                if key not in cache:
                    times = _acc_read(j, bb, s['input'])
                    vals = _acc_read(j, bb, s['output'])
                    if times is None or vals is None or len(times) < 2:
                        cache[key] = None
                    else:
                        times = times[:, 0]
                        n = len(times)
                        dur = float(times[-1] - times[0]) if n > 1 else 0.0
                        maxn = max(2, int(round(max(dur, 0.05) * target_fps)) + 1, 2)
                        maxn = min(maxn, max_keys_per_clip)
                        if maxn < n:
                            idxs = np.unique(np.round(np.linspace(0, n - 1, maxn)).astype(int))
                            t2 = times[idxs].reshape(-1, 1); v2 = vals[idxs]
                        else:
                            t2 = times.reshape(-1, 1); v2 = vals
                        ni = _acc_add(j, bb, t2, 'SCALAR')
                        no = _acc_add(j, bb, v2, 'VEC4' if v2.shape[1] == 4 else 'VEC3')
                        cache[key] = len(new_samplers)
                        new_samplers.append({'input': ni, 'output': no, 'interpolation': s.get('interpolation', 'LINEAR')})
                        print('  anim', a.get('name'), 'keys', len(times), '->', (maxn if maxn < len(times) else len(times)))
                if cache[key] is None:
                    # fallback: خلّي السمبلر الأصلي
                    if si not in [x.get('__old') for x in new_samplers]:
                        new_samplers.append({'__old': si})
                    ch['sampler'] = len(new_samplers) - 1
                else:
                    ch['sampler'] = cache[key]
            # رجّع السمبلرات القديمة إذا في fallback
            final_samplers = []
            remap = {}
            for i, ns in enumerate(new_samplers):
                if '__old' in ns:
                    remap[i] = len(final_samplers)
                    final_samplers.append(a['samplers'][ns['__old']])
                else:
                    remap[i] = len(final_samplers)
                    final_samplers.append(ns)
            for ch in keep:
                ch['sampler'] = remap[ch['sampler']]
            a['channels'] = keep
            a['samplers'] = final_samplers
        except Exception as e:
            print('  anim compress error', a.get('name'), e)
    return bb

def optimize(src, dst, keep_anims=None, rename_anims=None, poses=None, max_tex=512, strip_morph=True, drop_vrm=True, jpeg_q=82, keep_anims_re=None, anim_fps=12, anim_max_keys=600):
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
            pat = re.compile(keep_anims_re, re.I)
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
        if j.get('animations') and anim_fps:
            binc = bytes(compress_anims(j, binc, target_fps=anim_fps, max_keys_per_clip=anim_max_keys))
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
SOLDIER_ANIMS_RE = r'^(Idle|Walk|Run)$'
SOLDIERS = ['infantry', 'desert', 'pilot', 'tank', 'jungle', 'medic']
SPECS = [
  # v0.5e — المانح: Quaternius UAL مضغوط (كليبات إعادة الاستهداف فقط، ما بينعرض باللعبة)
  dict(id='donor', src='tmp/src/donor.glb', dst='models/donor.glb', max_tex=256, keep_anims_re=KEEP_RE, anim_fps=12, anim_max_keys=600),
]
# v0.5e — ٦ جنود بزيّ تكتيكي (vinish.dev CC BY 4.0): نخفّض الخامات ≤512 ونضغط كليباتهم الأصلية Idle/Walk/Run
for _sid in SOLDIERS:
    SPECS.append(dict(id='op_' + _sid, src='tmp/src/op_%s.glb' % _sid, dst='models/op_%s.glb' % _sid,
                      max_tex=512, keep_anims_re=SOLDIER_ANIMS_RE, anim_fps=15, anim_max_keys=400))

if __name__ == '__main__':
    for sp in SPECS:
        src = os.path.join(ROOT, sp['src'])
        if not os.path.exists(src):
            print('SKIP (missing)', src); continue
        kw = {k: v for k, v in sp.items() if k not in ('id', 'src', 'dst')}
        optimize(src, os.path.join(ROOT, sp['dst']), **kw)
