// أنمي سترايك ٣ ضد ٣ — FPS من منظور الشخص الأول (three.js r128)
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  function arNum(n) { return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function angDiff(a, b) { var d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
  function fmtTime(s) { s = Math.max(0, Math.ceil(s)); var m = Math.floor(s / 60), r = s % 60; return arNum(m) + ':' + arNum(r < 10 ? '0' + r : r); }
  function distXZ(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return Math.sqrt(dx * dx + dz * dz); }

  var ROSTER = window.ROSTER, WEAPONS = window.WEAPONS, SHOP = window.SHOP || [], GRENADES = window.GRENADES || {};
  var BY_ID = {}; ROSTER.forEach(function (d) { BY_ID[d.id] = d; });
  var SHOP_BY_ID = {}; SHOP.forEach(function (it) { SHOP_BY_ID[it.id] = it; });

  // ---------- ثوابت ----------
  var EYE = 1.6, BODY_H = 1.8, RADIUS = 0.36, GRAV = 22, JUMP_V = 7.4;
  var BASE_SPEED = 4.5, SENS = 0.0023, FOV = 74, ROUND_TIME = 80, FIRST_TO = 5, COUNTDOWN = 3;
  var HERO_SPOT = { x: -0.6, z: 3.2 };
  // v0.2: قنبلة + اقتصاد + صعوبات
  var BOMB_TIME = 35, PLANT_TIME = 2.6, DEFUSE_TIME = 4.2, BUY_TIME = 12, BUY_TIME_FIRST = 12;
  var START_MONEY = 800, REWARD_KILL = 300, REWARD_WIN = 3000, REWARD_LOSS = 1900, REWARD_PLANT = 300;
  var DIFFS = {
    easy:   { key: 'easy',   ar: 'سهل',   dmg: 0.5,  reactMin: 0.5,  reactMax: 1.0,  err: 1.65, think: 1.3, speed: 0.9,  burstMul: 0.7, reloadMul: 1.25 },
    medium: { key: 'medium', ar: 'متوسط', dmg: 0.62, reactMin: 0.2,  reactMax: 0.5,  err: 1.0,  think: 1.0, speed: 1.0,  burstMul: 1.0, reloadMul: 1.0 },
    hard:   { key: 'hard',   ar: 'صعب',   dmg: 0.8,  reactMin: 0.1,  reactMax: 0.28, err: 0.65, think: 0.78, speed: 1.05, burstMul: 1.35, reloadMul: 0.85 }
  };
  var DIFF_ORDER = ['easy', 'medium', 'hard'];

  var G = {
    screen: 'loading', phase: 'idle', paused: false, quality: 'med',
    roster: ROSTER, assets: {}, errors: [], loadProgress: 0, loaded: false, loadMs: 0,
    lineup: [[null, null, null], [null, null, null]],
    activeHero: null,
    fighters: [], player: null, scores: [0, 0], round: 1, timeLeft: ROUND_TIME, roundEndT: 0, cdT: 0,
    matchTime: 0, lastWinner: -1, fps: 0, frameCount: 0, renderCalls: 0,
    // v0.2
    mode: 'bomb', economy: true, difficulty: 'medium',
    attackerTeam: 0, bomb: null, grenades: [], buyT: 0, buyOpen: false,
    act: { kind: null, t: 0, need: 0, target: null },
    flashT: 0, shakeT: 0, shakeMag: 0, boardOpen: false, fx: []
  };

  // ---------- three.js ----------
  var renderer, scene, camera, world, rigGroup;
  var gunGroups = {}, gunMeta = {};
  // v0.3: مجسمات الأسلحة الحقيقية (GLB مرخّصة CC0) — بديل المجسّمات المبنية بالكود
  var weaponModels = {};        // id -> { root, len, muzzle, ok }
  var WMODEL_LEN = { rifle: 0.86, smg: 0.62, shotgun: 0.92, sniper: 1.08, pistol: 0.30, knife: 0.42 };
  var BOT_LEN = { rifle: 0.72, smg: 0.46, shotgun: 0.78, sniper: 0.98, pistol: 0.24, knife: 0.30 };
  var flashMesh = null, flashT = 0;
  var tracerPool = [], tracerI = 0;
  var thumb = { renderer: null, scene: null, cam: null };
  var clock0 = performance.now();

  // ---------- تحميل الموديلات ----------
  var gltfLoader = null;

  function measureBox(root) {
    root.updateMatrixWorld(true);
    var box = new THREE.Box3(); box.makeEmpty();
    var v = new THREE.Vector3();
    root.traverse(function (o) {
      if (o.isSkinnedMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
        var pos = o.geometry.attributes.position;
        var step = Math.max(1, Math.floor(pos.count / 700));
        for (var i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i);
          if (o.boneTransform) o.boneTransform(i, v);
          v.applyMatrix4(o.matrixWorld);
          box.expandByPoint(v);
        }
      } else if (o.isMesh && o.geometry) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
      }
    });
    if (box.isEmpty()) box = new THREE.Box3().setFromObject(root);
    return box;
  }

  function prepModel(scene3, def) {
    var wrap = new THREE.Group();
    wrap.add(scene3);
    var box = measureBox(wrap);
    var size = box.getSize(new THREE.Vector3());
    var h = size.y > 0.0001 ? size.y : 1;
    scene3.scale.multiplyScalar(BODY_H / h);
    wrap.updateMatrixWorld(true);
    box = measureBox(wrap);
    var ctr = box.getCenter(new THREE.Vector3());
    scene3.position.x -= ctr.x; scene3.position.z -= ctr.z; scene3.position.y -= box.min.y;
    wrap.rotation.y = (def.yawFix || 0) * Math.PI / 180;
    if (def.mScale) { wrap.scale.setScalar(def.mScale); wrap.updateMatrixWorld(true); }
    wrap.traverse(function (o) {
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false;
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) {
          if (!m) return;
          if (m.map) m.map.encoding = THREE.sRGBEncoding;
          if (m.isMeshStandardMaterial) {
            if (m.metalness !== undefined) m.metalness = Math.min(m.metalness, 0.35);
            if (m.roughness !== undefined) m.roughness = Math.max(m.roughness, 0.55);
          }
          m.needsUpdate = true;
        });
      }
    });
    return wrap;
  }

  // v0.5: خريطة الكليبات عبر AnimSys (idle/walk/run/sprint/jump/fall/land/crouch/shoot/death/hit/strafe/back)
  function mapClips(clips) {
    if (window.AnimSys && AnimSys.ownClipMap) return AnimSys.ownClipMap(clips);
    function find(re) { for (var i = 0; i < clips.length; i++) { var n = clips[i].name || ''; if (re.test(n)) return clips[i]; } return null; }
    var m = {
      idle: find(/idle|stand/i) || clips[0] || null,
      walk: find(/walk/i) || null,
      run: find(/run|jog|sprint|fast/i) || null,
      attack: find(/attack|shoot|fire|punch|swing|slash|strike/i),
      death: find(/death|die|lose|fall/i),
      hit: find(/^hit$|hit|hurt|damage/i)
    };
    if (!m.walk) m.walk = m.run; if (!m.run) m.run = m.walk;
    m.shoot = m.attack; m.fall = m.death;
    return m;
  }
  function clipCoverage(m) {
    if (!m) return 0;
    var need = ['idle', 'walk', 'run', 'shoot', 'death'], n = 0;
    need.forEach(function (k) { if (m[k]) n++; });
    return n;
  }
  // v0.5: تجهيز الأوبريتر — خوذة تكتيكية + سترة على عظام الهيكل (world-space ثم attach للعظمة)
  function findBone(wrap, re) {
    var found = null;
    wrap.traverse(function (o) { if (!found && o.isBone && re.test(o.name || '')) found = o; });
    return found;
  }
  function dressOperator(wrap, def) {
    if (!def || def.dress === false) return;
    try {
      wrap.updateMatrixWorld(true);
      var head = findBone(wrap, /(^|[_\s.])head([_\s.]|$)/i) || findBone(wrap, /head/i);
      if (head) {
        var hp = new THREE.Vector3(); head.getWorldPosition(hp);
        var g = new THREE.Group();
        var shellMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(def.helmet || '#2c333d'), roughness: 0.6, metalness: 0.25 });
        var visorMat = new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.2, metalness: 0.7, emissive: 0x0a1622, emissiveIntensity: 0.45 });
        var shell = new THREE.Mesh(new THREE.SphereGeometry(0.146, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), shellMat);
        shell.scale.set(1.0, 1.06, 1.12); g.add(shell);
        var visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.06), visorMat);
        visor.position.set(0, -0.005, 0.128); g.add(visor);
        var rim = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.15, 0.03, 14, 1, true), shellMat);
        rim.position.set(0, -0.062, 0.01); rim.rotation.x = 0.12; g.add(rim);
        g.position.set(hp.x, hp.y + 0.092, hp.z + 0.004);
        g.updateMatrixWorld(true);
        head.attach(g);
      }
      var chest = findBone(wrap, /spine2|upperchest|chest/i) || findBone(wrap, /spine/i);
      if (chest) {
        var cp = new THREE.Vector3(); chest.getWorldPosition(cp);
        var vg = new THREE.Group();
        var vestMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(def.vest || '#353d48'), roughness: 0.86, metalness: 0.05 });
        var vest = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.27), vestMat); vg.add(vest);
        var pouchMat = new THREE.MeshStandardMaterial({ color: 0x1d2229, roughness: 0.92 });
        [-0.12, 0, 0.12].forEach(function (px) {
          var pch = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.06), pouchMat);
          pch.position.set(px, -0.09, 0.155); vg.add(pch);
        });
        vg.position.set(cp.x, cp.y - 0.02, cp.z + 0.01);
        vg.updateMatrixWorld(true);
        chest.attach(vg);
      }
    } catch (e) { /* تجاهل */ }
  }

  function loadGLB(url) {
    return new Promise(function (resolve, reject) {
      gltfLoader.load(url, resolve, undefined, function (e) { reject(new Error('فشل تحميل ' + url)); });
    });
  }

  // v0.3: تطبيع مجسم سلاح GLB — يوازي أطول محور على Z، الفوهة باتجاه -Z، ويِسكَل لطول ثابت
  function prepWeaponModel(scene3, id) {
    var targetLen = WMODEL_LEN[id] || 0.6;
    var holder = new THREE.Group();
    var inner = new THREE.Group();
    inner.add(scene3);
    holder.add(inner);
    holder.updateMatrixWorld(true);

    function bounds() {
      inner.updateMatrixWorld(true);
      var box = new THREE.Box3(); box.makeEmpty();
      inner.traverse(function (o) {
        if (o.isMesh && o.geometry) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
        }
      });
      if (box.isEmpty()) box = new THREE.Box3(new THREE.Vector3(-0.3, -0.1, -0.3), new THREE.Vector3(0.3, 0.1, 0.3));
      return box;
    }
    var box = bounds(), size = box.getSize(new THREE.Vector3());
    // أطول محور → Z
    if (size.x >= size.y && size.x >= size.z) {
      inner.rotation.y = Math.PI / 2;
    } else if (size.y >= size.x && size.y >= size.z) {
      inner.rotation.x = Math.PI / 2;
    }
    box = bounds(); size = box.getSize(new THREE.Vector3());
    // تحديد جهة الفوهة: الطرف الأنحف (تبعثر أقل بالمقطع العرضي) = الفوهة باتجاه -Z
    var v = new THREE.Vector3();
    var ends = { front: { n: 0, sx: 0, sy: 0, minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9 }, back: { n: 0, minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9 } };
    var zMin = box.min.z, zMax = box.max.z, span = Math.max(0.001, zMax - zMin);
    inner.traverse(function (o) {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      var pos = o.geometry.attributes.position;
      var step = Math.max(1, Math.floor(pos.count / 400));
      for (var i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        var e = (v.z - zMin) / span < 0.18 ? ends.front : ((v.z - zMin) / span > 0.82 ? ends.back : null);
        if (!e) continue;
        e.n++;
        if (v.x < e.minX) e.minX = v.x; if (v.x > e.maxX) e.maxX = v.x;
        if (v.y < e.minY) e.minY = v.y; if (v.y > e.maxY) e.maxY = v.y;
      }
    });
    var spFront = ends.front.n ? Math.max(ends.front.maxX - ends.front.minX, ends.front.maxY - ends.front.minY) : 9;
    var spBack = ends.back.n ? Math.max(ends.back.maxX - ends.back.minX, ends.back.maxY - ends.back.minY) : 9;
    if (spBack < spFront) { inner.rotation.y += Math.PI; } // اقلب: الطرف الأنحف لـ-Z
    // مقياس لطول موحّد + توسيط
    box = bounds(); size = box.getSize(new THREE.Vector3());
    var k = targetLen / Math.max(0.001, size.z);
    inner.scale.multiplyScalar(k);
    box = bounds();
    var ctr = box.getCenter(new THREE.Vector3());
    inner.position.x -= ctr.x; inner.position.y -= ctr.y; inner.position.z -= ctr.z;
    holder.updateMatrixWorld(true);
    inner.traverse(function (o) {
      if (o.isMesh) {
        o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) {
          if (!m) return;
          if (m.map) m.map.encoding = THREE.sRGBEncoding;
          if (m.isMeshStandardMaterial) {
            m.roughness = clamp(m.roughness === undefined ? 0.6 : m.roughness, 0.35, 0.92);
            m.metalness = clamp(m.metalness === undefined ? 0.3 : m.metalness, 0.05, 0.85);
            m.envMapIntensity = 0.9;
          }
          m.needsUpdate = true;
        });
      }
    });
    return { root: holder, len: targetLen, muzzle: new THREE.Vector3(0, 0, -targetLen / 2), ok: true };
  }

  // v0.4: مجسمات ديكور CC0 للمستودع (Kenney + Quaternius عبر Touhid-HZ/shooter-asset-library)
  var propState = { ids: 0, loaded: 0, placed: 0, failed: 0 };
  var PROP_FILES = {
    factory_box_large: 'models/props/factory_box_large.glb',
    factory_box_small: 'models/props/factory_box_small.glb',
    factory_box_wide: 'models/props/factory_box_wide.glb',
    factory_box_long: 'models/props/factory_box_long.glb',
    factory_cone: 'models/props/factory_cone.glb',
    scifi_shelves: 'models/props/scifi_shelves.glb',
    scifi_locker: 'models/props/scifi_locker.glb',
    scifi_crate: 'models/props/scifi_crate.glb',
    scifi_barrel: 'models/props/scifi_barrel.glb',
    urban_pallet: 'models/props/urban_pallet.glb',
    urban_dumpster: 'models/props/urban_dumpster.glb',
    survival_workbench: 'models/props/survival_workbench.glb'
  };
  var PROP_PLACEMENTS = [
    { id: 'factory_box_large', x: -20.6, z: 15.4, yaw: 0.2, h: 1.25, collide: true },
    { id: 'factory_box_small', x: -19.2, z: 15.9, yaw: 0.6, h: 0.6, collide: true },
    { id: 'factory_box_wide', x: 20.6, z: 12.8, yaw: 0.12, h: 0.85, collide: true },
    { id: 'factory_box_long', x: 20.5, z: 15.7, yaw: -0.1, h: 0.55, collide: true },
    { id: 'factory_cone', x: 10.2, z: 0.5, yaw: 0, h: 0.58, collide: false },
    { id: 'factory_cone', x: 12.5, z: -0.2, yaw: 0.5, h: 0.58, collide: false },
    { id: 'scifi_shelves', x: -22.0, z: 15.3, yaw: 0, h: 2.15, collide: true },
    { id: 'scifi_locker', x: 21.9, z: 12.6, yaw: 0, h: 1.95, collide: true },
    { id: 'scifi_crate', x: -19.3, z: 2.2, yaw: 0.3, h: 1.15, collide: true },
    { id: 'scifi_barrel', x: 11.2, z: 8.5, yaw: 0, h: 1.02, collide: true },
    { id: 'scifi_barrel', x: 12.1, z: 9.4, yaw: 0.8, h: 1.02, collide: true },
    { id: 'urban_pallet', x: -12.0, z: 3.2, yaw: 0.15, h: 0.18, collide: false },
    { id: 'urban_dumpster', x: 21.8, z: 16.4, yaw: 0, h: 1.18, collide: true },
    { id: 'survival_workbench', x: -22.2, z: -13.2, yaw: 0, h: 0.95, collide: true }
  ];

  function prepPropScene(scene3) {
    var wrap = new THREE.Group();
    wrap.add(scene3);
    wrap.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(scene3);
    var size = box.getSize(new THREE.Vector3());
    var k = 1 / Math.max(0.05, size.y);
    scene3.scale.multiplyScalar(k);
    box.setFromObject(scene3);
    var ctr = box.getCenter(new THREE.Vector3());
    scene3.position.x -= ctr.x; scene3.position.z -= ctr.z; scene3.position.y -= box.min.y;
    scene3.traverse(function (o) {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) {
          if (!m) return;
          if (m.map) m.map.encoding = THREE.sRGBEncoding;
          if (m.isMeshStandardMaterial) { m.envMapIntensity = 0.8; m.needsUpdate = true; }
        });
      }
    });
    wrap.userData.size = { x: size.x * k, y: 1, z: size.z * k };
    return wrap;
  }

  function loadProps(done) {
    var placements = PROP_PLACEMENTS;
    var ids = [];
    placements.forEach(function (p) { if (ids.indexOf(p.id) < 0) ids.push(p.id); });
    propState.ids = ids.length;
    if (!ids.length) { done(); return; }
    var loader = new THREE.GLTFLoader();
    var left = ids.length;
    function finish() { if (--left <= 0) done(); }
    ids.forEach(function (id) {
      loader.load(PROP_FILES[id], function (gltf) {
        try {
          var tpl = prepPropScene(gltf.scene);
          placements.forEach(function (p) {
            if (p.id !== id) return;
            var inst = tpl.clone(true);
            inst.scale.set(p.h, p.h, p.h);
            inst.position.set(p.x, 0, p.z);
            inst.rotation.y = p.yaw || 0;
            scene.add(inst);
            propState.placed++;
            if (p.collide && world) {
              var c = Math.abs(Math.cos(p.yaw || 0)), s = Math.abs(Math.sin(p.yaw || 0));
              var sx = tpl.userData.size.x * p.h, sz2 = tpl.userData.size.z * p.h;
              var hx = (c * sx + s * sz2) / 2, hz = (s * sx + c * sz2) / 2;
              world.colliders.push({ minX: p.x - hx, maxX: p.x + hx, minY: 0, maxY: p.h * 0.94, minZ: p.z - hz, maxZ: p.z + hz, tall: p.h > 1.45, mesh: inst });
            }
          });
          propState.loaded++;
        } catch (e) { propState.failed++; }
        finish();
      }, undefined, function () { propState.failed++; finish(); });
    });
  }

  function loadAllWeapons(done) {
    var ids = window.WEAPON_ORDER || ['rifle', 'smg', 'shotgun', 'sniper', 'pistol', 'knife'];
    var left = ids.length;
    function finish() { if (--left <= 0) done(); }
    ids.forEach(function (id) {
      loadGLB('models/weapons/' + id + '.glb').then(function (gltf) {
        weaponModels[id] = prepWeaponModel(gltf.scene, id);
        installWeaponModel(id);
      }).catch(function (err) {
        weaponModels[id] = { ok: false, err: String(err && err.message || err) };
        G.errors.push('weapon ' + id + ': ' + (err && err.message || err));
      }).then(finish);
    });
  }

  function renderThumb(asset, def) {
    try {
      var wrap = asset.wrap;
      var oldY = wrap.rotation.y;
      wrap.rotation.y = asset.baseYaw + 0.5;
      wrap.position.set(0, 0, 0);
      thumb.scene.add(wrap);
      if (asset.mixer) asset.mixer.update(0.02);
      thumb.renderer.render(thumb.scene, thumb.cam);
      asset.thumb = thumb.renderer.domElement.toDataURL('image/png');
      thumb.scene.remove(wrap);
      wrap.rotation.y = oldY;
    } catch (e) { asset.thumb = null; G.errors.push('thumb ' + def.id + ': ' + e.message); }
  }

  function loadAllAssets() {
    var t0 = Date.now();
    gltfLoader = new THREE.GLTFLoader();
    THREE.Cache.enabled = true;

    thumb.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    thumb.renderer.setClearColor(0x22344e, 1);
    thumb.renderer.setSize(200, 240);
    thumb.renderer.outputEncoding = THREE.sRGBEncoding;
    thumb.renderer.setPixelRatio(1);
    thumb.scene = new THREE.Scene();
    thumb.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    var td = new THREE.DirectionalLight(0xffffff, 1.0); td.position.set(1.5, 3, 2.5); thumb.scene.add(td);
    thumb.cam = new THREE.PerspectiveCamera(27, 200 / 240, 0.1, 40);
    thumb.cam.position.set(0.25, 1.2, 4.3); thumb.cam.lookAt(0, 0.95, 0);

    // v0.3: حمّل مجسمات الأسلحة الحقيقية أول (٦ ملفات صغيرة)
    // v0.4: مجسمات ديكور CC0 للمستودع ثم الأسلحة ثم الشخصيات
    loadProps(function () {
      loadAllWeapons(function () { startRoster(); });
    });
    return;
    function startRoster() {
    var list = ROSTER.slice(), done = 0, total = list.length;
    function next() {
      if (!list.length) {
        finalizeAnims();
        try { thumb.renderer.dispose(); if (thumb.renderer.forceContextLoss) thumb.renderer.forceContextLoss(); } catch (e) {}
        thumb.renderer = null;
        onAllLoaded(t0);
        return;
      }
      var def = list.shift();
      loadGLB(def.url).then(function (gltf) {
        var wrap = prepModel(gltf.scene, def);
        dressOperator(wrap, def);
        var clips = gltf.animations || [];
        var map = mapClips(clips);
        var mixer = new THREE.AnimationMixer(wrap);
        var actions = {};
        if (map.idle) { var a = mixer.clipAction(map.idle); a.play(); actions.idle = a; }
        var asset = { ok: true, wrap: wrap, baseYaw: wrap.rotation.y, mixer: mixer, actions: actions, map: map, clips: clips, thumb: null, err: null, inUse: false, coverage: clipCoverage(map), model: def.model || def.url };
        mixer.update(0.2);
        renderThumb(asset, def);
        G.assets[def.id] = asset;
        wrap.visible = false; scene.add(wrap);
      }).catch(function (err) {
        G.assets[def.id] = { ok: false, err: String(err && err.message || err), thumb: null };
        G.errors.push('model ' + def.id + ': ' + (err && err.message || err));
      }).then(function () {
        done++;
        G.loadProgress = Math.round(done / total * 100);
        $('loadBar').style.width = G.loadProgress + '%';
        $('loadPct').textContent = arNum(G.loadProgress) + '٪';
        $('loadMsg').textContent = 'تحميل الشخصيات ' + arNum(done) + '/' + arNum(total) + '…';
        next();
      });
    }
    next();
    }
  }

  // v0.5: لو شخصية ناقصة كليبات، اخبز الناقص من أول شخصية كاملة الكليبات (retarget عبر AnimSys.bakeClip)
  function finalizeAnims() {
    if (!window.AnimSys || !AnimSys.bakeClip) return;
    var donor = null;
    ROSTER.forEach(function (d) { var a = G.assets[d.id]; if (!donor && a && a.ok && clipCoverage(a.map) >= 4) donor = a; });
    if (!donor) return;
    var coreKeys = ['idle', 'walk', 'run', 'jump', 'fall', 'shoot', 'death', 'hit'];
    ROSTER.forEach(function (d) {
      var a = G.assets[d.id];
      if (!a || !a.ok || a === donor) return;
      var missing = coreKeys.filter(function (k) { return !a.map[k]; });
      if (!missing.length) { a.retargeted = 0; return; }
      try {
        var dInfo = AnimSys.mapBones(donor.wrap);
        var tInfo = AnimSys.mapBones(a.wrap);
        var dp = donor.wrap.position.clone(), dq = donor.wrap.quaternion.clone();
        var tp = a.wrap.position.clone(), tq = a.wrap.quaternion.clone();
        donor.wrap.position.set(0, 0, 0); donor.wrap.quaternion.identity();
        a.wrap.position.set(0, 0, 0); a.wrap.quaternion.identity();
        donor.wrap.updateMatrixWorld(true); a.wrap.updateMatrixWorld(true);
        var baked = 0;
        missing.forEach(function (k) {
          var src = donor.map[k] || (k === 'fall' ? (donor.map.death || donor.map.fall) : null);
          if (!src) return;
          var bc = AnimSys.bakeClip('rt_' + k + '_' + d.id, src, donor.wrap, dInfo, a.wrap, tInfo, { fps: 24 });
          if (bc) { a.map[k] = bc; a.clips.push(bc); baked++; }
        });
        donor.wrap.position.copy(dp); donor.wrap.quaternion.copy(dq);
        a.wrap.position.copy(tp); a.wrap.quaternion.copy(tq);
        a.retargeted = baked;
      } catch (e) { a.retargeted = 0; }
    });
  }

  function onAllLoaded(t0) {
    G.loadMs = Date.now() - t0;
    G.loaded = true;
    buildLobbyUI();
    G.screen = 'lobby';
    $('loading').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    G.lineup[0][0] = (ROSTER.filter(function (d) { return G.assets[d.id] && G.assets[d.id].ok; })[0] || ROSTER[0]).id;
    shuffleLineup(true);
    preview(G.lineup[0][0]);
    setupLobbyCamera();
  }

  // =====================================================================
  //  الردهة
  // =====================================================================
  function shuffleLineup(keepHero) {
    var hero = keepHero ? G.lineup[0][0] : null;
    var pool = ROSTER.map(function (d) { return d.id; }).filter(function (id) { return G.assets[id] && G.assets[id].ok; });
    if (!pool.length) pool = ROSTER.map(function (d) { return d.id; });
    function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
    shuffle(pool);
    if (hero) pool = [hero].concat(pool.filter(function (id) { return id !== hero; }));
    if (pool.length && pool.length < 6) { var base = pool.slice(); while (pool.length < 6) pool.push(base[pool.length % base.length]); }
    G.lineup[0][0] = pool[0];
    G.lineup[0][1] = pool[1]; G.lineup[0][2] = pool[2];
    G.lineup[1][0] = pool[3]; G.lineup[1][1] = pool[4]; G.lineup[1][2] = pool[5];
    renderSlots(); refreshCards();
  }

  function buildLobbyUI() {
    // بطاقات الشخصيات
    var wrap = $('cards');
    wrap.innerHTML = '';
    ROSTER.forEach(function (def) {
      var a = G.assets[def.id];
      var el = document.createElement('div');
      el.className = 'card' + (a && a.ok ? '' : ' fail');
      el.dataset.id = def.id;
      el.innerHTML = '<span class="use useA"></span><span class="use useB"></span><span class="use useC"></span>' +
        '<img src="' + (a && a.thumb ? a.thumb : '') + '" alt=""><b>' + def.ar + '</b><span class="nm">' + def.en + '</span>';
      el.addEventListener('click', function () { onCardClick(def.id); });
      wrap.appendChild(el);
    });
    if (!$('lobby').dataset.bound) {
      $('lobby').dataset.bound = '1';
      $('startBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); startMatch(); });
      $('shuffleBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); var h = G.lineup[0][0]; shuffleLineup(true); preview(G.lineup[0][0]); });
      $('qualityBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); cycleQuality(); });
      $('modeBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); G.mode = G.mode === 'bomb' ? 'elim' : 'bomb'; refreshOptions(); });
      $('diffBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); G.difficulty = DIFF_ORDER[(DIFF_ORDER.indexOf(G.difficulty) + 1) % 3]; refreshOptions(); });
      $('econBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); G.economy = !G.economy; refreshOptions(); });
      refreshOptions();
    }
  }

  function refreshOptions() {
    var q = G.quality, d = DIFFS[G.difficulty];
    $('qualityBtn').innerHTML = 'الرسوميات: <b>' + (q === 'low' ? 'منخفض' : (q === 'high' ? 'عالي' : 'متوسط')) + '</b>';
    $('modeBtn').innerHTML = 'الوضع: <b>' + (G.mode === 'bomb' ? 'قنبلة' : 'إقصاء') + '</b>';
    $('diffBtn').innerHTML = 'الصعوبة: <b>' + d.ar + '</b>';
    $('econBtn').innerHTML = 'الشراء: <b>' + (G.economy ? 'مفعّل' : 'موقوف') + '</b>';
    $('modeBtn').classList.toggle('on', G.mode === 'bomb');
    $('econBtn').classList.toggle('on', G.economy);
    $('diffBtn').classList.toggle('on', G.difficulty !== 'medium');
  }

  function cycleQuality() {
    G.quality = G.quality === 'med' ? 'high' : (G.quality === 'high' ? 'low' : 'med');
    applyQuality();
    refreshOptions();
  }
  function applyQuality() {
    var q = G.quality;
    if ($('qualityBtn')) $('qualityBtn').innerHTML = 'الرسوميات: <b>' + (q === 'low' ? 'منخفض' : (q === 'high' ? 'عالي' : 'متوسط')) + '</b>';
    if (!renderer) return;
    var dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 1.75) : (q === 'low' ? 0.7 : Math.min(dpr, 1.1)));
    var shadows = (q === 'high');
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (world) {
      if (world.setShadows) world.setShadows(shadows);
      if (world.setQuality) world.setQuality(q);
    }
    if (G.assets) {
      Object.keys(G.assets).forEach(function (id) {
        var a = G.assets[id];
        if (a && a.wrap) a.wrap.traverse(function (o) { if (o.isMesh || o.isSkinnedMesh) o.castShadow = shadows; });
      });
    }
    if (scene && scene.fog) scene.fog.far = q === 'low' ? 70 : 92;
    onResize();
  }

  function renderSlots() {
    ['A', 'B'].forEach(function (teamKey, ti) {
      var box = $('slots' + teamKey);
      box.innerHTML = '';
      for (var s = 0; s < 3; s++) {
        var id = G.lineup[ti][s], def = BY_ID[id], a = G.assets[id];
        var el = document.createElement('div');
        el.className = 'slot on' + (teamKey === 'A' && s === 0 ? ' me' : '');
        el.dataset.team = ti; el.dataset.slot = s;
        el.innerHTML = '<span class="tag">' + (teamKey === 'A' && s === 0 ? 'أنت' : (ti === 0 ? 'بوت' : 'خصم')) + '</span>' +
          '<img src="' + (a && a.thumb ? a.thumb : '') + '" alt=""><span class="sn"><b>' + (def ? def.ar : '-') + '</b><span>' + (def ? def.tag : '') + '</span></span>';
        if (teamKey === 'A' && s === 0) el.addEventListener('click', function () { $('cardsWrap').scrollIntoView(); toast('اختر شخصيتك من الشريط تحت'); });
        box.appendChild(el);
      }
    });
  }

  function refreshCards() {
    var used = {};
    G.lineup[0].forEach(function (id, i) { used[id] = i === 0 ? 'C' : 'A'; });
    G.lineup[1].forEach(function (id) { used[id] = 'B'; });
    Array.prototype.forEach.call(document.querySelectorAll('#cards .card'), function (el) {
      var id = el.dataset.id;
      el.classList.toggle('sel', id === G.lineup[0][0]);
      var ua = el.querySelector('.useA'), ub = el.querySelector('.useB'), uc = el.querySelector('.useC');
      ua.style.display = used[id] === 'A' ? 'block' : 'none';
      ub.style.display = used[id] === 'B' ? 'block' : 'none';
      uc.style.display = used[id] === 'C' ? 'block' : 'none';
    });
  }

  function onCardClick(id) {
    if (G.screen !== 'lobby') return;
    var a = G.assets[id];
    if (!a || !a.ok) { toast('هذه الشخصية ما تحمّلت'); return; }
    if (window.Sfx) Sfx.select();
    // إذا كانت الشخصية مع بوت، بدّلها مع الشخصية القديمة للاعب
    var old = G.lineup[0][0];
    for (var t = 0; t < 2; t++) for (var s = 0; s < 3; s++) {
      if (t === 0 && s === 0) continue;
      if (G.lineup[t][s] === id) G.lineup[t][s] = old;
    }
    G.lineup[0][0] = id;
    renderSlots(); refreshCards(); preview(id);
  }

  function preview(id) {
    if (G.activeHero && G.assets[G.activeHero] && G.assets[G.activeHero].wrap) {
      G.assets[G.activeHero].wrap.visible = false;
      G.assets[G.activeHero].inUse = false;
    }
    G.activeHero = id;
    var def = BY_ID[id], a = G.assets[id];
    if (a && a.ok) {
      a.wrap.visible = true;
      a.wrap.rotation.x = 0;
      a.wrap.position.set(HERO_SPOT.x, 0, HERO_SPOT.z);
      a.wrap.rotation.y = (a.baseYaw || 0) - 0.25;
      a.inUse = true;
    }
    $('heroName').textContent = def.ar;
    $('heroTag').textContent = def.tag + ' — ' + (WEAPONS[def.weapon] ? WEAPONS[def.weapon].ar : '');
    $('heroPerk').textContent = '★ ' + def.perk;
    refreshCards();
  }

  function setupLobbyCamera() {
    camera.fov = 46; camera.updateProjectionMatrix();
    camera.position.set(HERO_SPOT.x + 0.55, 1.28, HERO_SPOT.z + 3.55);
    camera.rotation.set(0, 0, 0);
    camera.lookAt(HERO_SPOT.x, 1.05, HERO_SPOT.z);
    if (rigGroup) rigGroup.visible = false;
  }

  function updateLobby(dt) {
    if (G.activeHero && G.assets[G.activeHero] && G.assets[G.activeHero].ok) {
      var a = G.assets[G.activeHero];
      var t = (performance.now() - clock0) / 1000;
      a.wrap.rotation.y = (a.baseYaw || 0) - 0.28 + Math.sin(t * 0.7) * 0.22;
      if (a.mixer) a.mixer.update(dt);
    }
  }

  var toastT = 0;
  function toast(msg) {
    var el = $('toast'); el.textContent = msg; el.style.opacity = 1; toastT = 1.6;
  }

  // =====================================================================
  //  الأسلحة: مجسّمات المنظور الأول
  // =====================================================================
  function buildViewModels() {
    rigGroup = new THREE.Group();
    camera.add(rigGroup);
    var metal = new THREE.MeshPhongMaterial({ color: 0x2b3038, shininess: 70, specular: 0x666666 });
    var dark = new THREE.MeshPhongMaterial({ color: 0x15181d, shininess: 30, specular: 0x333333 });
    var wood = new THREE.MeshPhongMaterial({ color: 0x6b3f1c, shininess: 14, specular: 0x222222 });
    var tan = new THREE.MeshPhongMaterial({ color: 0x8a7a55, shininess: 10, specular: 0x222222 });
    var olive = new THREE.MeshPhongMaterial({ color: 0x3d4a32, shininess: 18, specular: 0x222222 });
    var gold = new THREE.MeshPhongMaterial({ color: 0xc79a2a, shininess: 80, specular: 0xaaaa66 });
    var silver = new THREE.MeshPhongMaterial({ color: 0xd7dde4, shininess: 120, specular: 0xffffff });
    var grip = new THREE.MeshPhongMaterial({ color: 0x1c1f24, shininess: 12 });

    function part(g, mat, w, h, d, x, y, z, rx, ry, rz) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; if (rz) m.rotation.z = rz;
      g.add(m); return m;
    }
    function cyl(g, mat, r, len, x, y, z, rx) {
      var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
      m.rotation.x = Math.PI / 2 + (rx || 0); m.position.set(x, y, z); g.add(m); return m;
    }
    function mk(id, base) {
      var g = new THREE.Group();
      g.position.set(base[0], base[1], base[2]);
      g.visible = false;
      rigGroup.add(g);
      gunGroups[id] = g;
      gunMeta[id] = { base: base.slice(), muzzle: new THREE.Vector3(0, 0.02, -0.62) };
      return g;
    }

    // بندقية هجومية AK
    var g = mk('rifle', [0.255, -0.225, -0.42]);
    part(g, metal, 0.065, 0.085, 0.5, 0, 0, -0.05);
    part(g, wood, 0.07, 0.075, 0.2, 0, -0.012, 0.28);
    part(g, wood, 0.075, 0.07, 0.22, 0, -0.02, -0.26);
    part(g, dark, 0.04, 0.2, 0.11, 0, -0.14, -0.02, 0.28);
    part(g, dark, 0.05, 0.14, 0.07, 0, -0.11, 0.17, -0.25);
    part(g, metal, 0.022, 0.022, 0.3, 0, 0.02, -0.44);
    part(g, metal, 0.016, 0.05, 0.016, 0, 0.07, -0.5);
    part(g, metal, 0.05, 0.018, 0.02, 0, 0.075, -0.2);
    gunMeta.rifle.muzzle.set(0, 0.02, -0.6);

    // رشاش خفيف
    g = mk('smg', [0.25, -0.215, -0.4]);
    part(g, olive, 0.06, 0.075, 0.34, 0, 0, -0.04);
    part(g, dark, 0.035, 0.24, 0.07, 0, -0.15, 0.0);
    part(g, dark, 0.045, 0.13, 0.06, 0, -0.1, 0.13, -0.2);
    part(g, metal, 0.018, 0.018, 0.2, 0, 0.02, -0.3);
    part(g, metal, 0.03, 0.05, 0.1, 0, 0.06, 0.14);
    part(g, metal, 0.05, 0.012, 0.012, 0, 0.06, -0.02);
    gunMeta.smg.muzzle.set(0, 0.02, -0.42);

    // شوزن
    g = mk('shotgun', [0.26, -0.23, -0.42]);
    part(g, metal, 0.062, 0.075, 0.34, 0, 0, 0.0);
    cyl(g, dark, 0.02, 0.52, 0, 0.028, -0.4);
    cyl(g, dark, 0.018, 0.44, 0, -0.008, -0.36);
    part(g, wood, 0.06, 0.06, 0.3, 0, -0.02, -0.33);   // الأخمص (المضخة)
    part(g, wood, 0.07, 0.085, 0.24, 0, -0.02, 0.3);
    part(g, dark, 0.05, 0.13, 0.07, 0, -0.1, 0.16, -0.25);
    gunMeta.shotgun.muzzle.set(0, 0.028, -0.68);

    // قنّاصة
    g = mk('sniper', [0.25, -0.22, -0.44]);
    part(g, olive, 0.06, 0.08, 0.44, 0, -0.01, 0.05);
    cyl(g, dark, 0.017, 0.62, 0, 0.025, -0.48);
    cyl(g, dark, 0.028, 0.12, 0, 0.02, -0.8);
    cyl(g, metal, 0.032, 0.34, 0, 0.095, -0.12);       // المنظار
    part(g, dark, 0.03, 0.04, 0.04, 0, 0.06, -0.12);
    part(g, tan, 0.065, 0.075, 0.26, 0, -0.02, 0.35);
    part(g, dark, 0.045, 0.13, 0.06, 0, -0.1, 0.2, -0.25);
    part(g, dark, 0.03, 0.09, 0.03, 0, -0.06, -0.28);
    gunMeta.sniper.muzzle.set(0, 0.025, -0.88);

    // مسدس
    g = mk('pistol', [0.24, -0.215, -0.42]);
    part(g, metal, 0.045, 0.06, 0.26, 0, 0.01, -0.06);
    part(g, dark, 0.042, 0.13, 0.07, 0, -0.07, 0.05, -0.25);
    part(g, metal, 0.016, 0.016, 0.06, 0, 0.015, -0.21);
    part(g, dark, 0.02, 0.03, 0.022, 0, 0.05, -0.18);
    gunMeta.pistol.muzzle.set(0, 0.02, -0.3);

    // سكين
    g = mk('knife', [0.25, -0.19, -0.32]);
    part(g, silver, 0.014, 0.05, 0.3, 0, 0.02, -0.22);
    part(g, silver, 0.012, 0.038, 0.08, 0, 0.02, -0.4);
    part(g, gold, 0.05, 0.018, 0.03, 0, 0.02, -0.07);
    part(g, grip, 0.034, 0.045, 0.14, 0, 0, 0.0);
    gunMeta.knife.muzzle.set(0, 0.02, -0.45);

    // وميض الفوهة
    var fc = document.createElement('canvas'); fc.width = fc.height = 64;
    var fg = fc.getContext('2d');
    var grd = fg.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,230,1)'); grd.addColorStop(0.35, 'rgba(255,200,90,.85)'); grd.addColorStop(1, 'rgba(255,120,20,0)');
    fg.fillStyle = grd;
    fg.beginPath();
    for (var i = 0; i < 8; i++) { var a = i / 8 * Math.PI * 2; var r = i % 2 ? 12 : 32; fg.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    fg.closePath(); fg.fill();
    var flashMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    flashMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), flashMat);
    flashMesh.visible = false;
    rigGroup.add(flashMesh);
    G._botFlashMat = flashMat;
    G.gunGroups = gunGroups; G.gunMeta = gunMeta;
    // v0.3: إذا مجسمات GLB جاهزة (ما بتصير أول مرة) ركّبها
    Object.keys(gunGroups).forEach(function (id) { installWeaponModel(id); });
  }

  // v0.3: استبدال مجسّم السلاح المبنية بالكود بمجسّم GLB حقيقي
  function installWeaponModel(id) {
    var wm = weaponModels[id];
    var g = gunGroups[id];
    if (!wm || !wm.ok || !g || g.userData.glbInstalled) return false;
    while (g.children.length) g.remove(g.children[0]);
    var inst = wm.root.clone(true);
    inst.position.set(0, 0, 0); inst.rotation.set(0, 0, 0);
    g.add(inst);
    g.userData.glbInstalled = true;
    if (gunMeta[id]) {
      gunMeta[id].muzzle.copy(wm.muzzle);
      gunMeta[id].source = 'glb';
      gunMeta[id].len = wm.len;
      if (!gunMeta[id].baseAdj) { gunMeta[id].base[2] -= 0.06; gunMeta[id].baseAdj = true; }
    }
    return true;
  }

  function setGunVisible(id) {
    Object.keys(gunGroups).forEach(function (k) { gunGroups[k].visible = (k === id); });
  }

  // =====================================================================
  //  اللاعب والبوتات
  // =====================================================================
  function modsFor(def) {
    var m = { speed: def.speed || 1, hp: def.hp || 100, hitScale: def.hitScale || 1, reloadMul: def.reloadMul || 1, spreadMul: def.spreadMul || 1, recoilMul: def.recoilMul || 1, reserveMul: def.reserveMul || 1, jumpMul: def.jumpMul || 1, swapMul: def.swapMul || 1 };
    return m;
  }

  function makeAmmo(weaponIds, reserveMul, heroWeaponReserve) {
    var ammo = {};
    weaponIds.forEach(function (id) {
      var w = WEAPONS[id];
      if (w.melee) { ammo[id] = { mag: 0, reserve: 0, maxMag: 0 }; return; }
      var res = Math.round(w.reserve * reserveMul);
      ammo[id] = { mag: w.mag, reserve: res, maxMag: w.mag };
    });
    return ammo;
  }

  function createPlayer() {
    var def = BY_ID[G.lineup[0][0]];
    var mods = modsFor(def);
    var weapons = [def.weapon];
    if (def.weapon !== 'pistol') weapons.push('pistol');
    weapons.push('knife');
    var p = {
      id: 'player', team: 0, isPlayer: true, def: def, mods: mods, slot: 0,
      pos: new THREE.Vector3(), yaw: 0, pitch: 0, vy: 0, grounded: true, moving: false,
      hp: mods.hp, maxHp: mods.hp, alive: true,
      weapons: weapons, cur: 0, ammo: makeAmmo(weapons, mods.reserveMul),
      fireCD: 0, reloading: 0, reloadTotal: 1, bloom: 0, recoilP: 0, recoilY: 0,
      ads: 0, adsHeld: false, bobT: 0, stepT: 0, swapT: 0, swapTotal: 0.25,
      gunKick: 0, gunRot: 0, hitT: 0, hurtT: 0, kills: 0, deaths: 0, heads: 0, shots: 0, hits: 0,
      scoped: false,
      // v0.2
      money: START_MONEY, armor: 0, nades: { he: 0, flash: 0 }, defaultWeapon: def.weapon,
      blindT: 0, walked: 0,
      // v0.3: فيزياء حركة — سرعة/تسارع، ميل الكاميرا، ارتداد الهبوط، خطوات
      vx: 0, vz: 0, coyote: 0, landDip: 0, tilt: 0, viewY: 0, moveFrac: 0
    };
    return p;
  }

  function botWeaponFor(def) { return def.weapon; }

  function createBot(id, team, slot) {
    var def = BY_ID[id];
    var mods = modsFor(def);
    var wid = botWeaponFor(def);
    var w = WEAPONS[wid];
    var a = G.assets[id];
    var f = {
      id: id + '_' + team + '_' + slot, def: def, team: team, slot: slot, isPlayer: false, mods: mods,
      pos: new THREE.Vector3(), yaw: team === 0 ? Math.PI : 0, vy: 0,
      hp: mods.hp, maxHp: mods.hp, alive: true,
      weaponId: wid, ammo: makeAmmo([wid], mods.reserveMul), mag: w.mag, reserve: Math.round((w.reserve || 0) * mods.reserveMul),
      fireCD: rand(0.3, 0.8), reloadT: 0, reloadTotal: 1,
      target: null, thinkT: 0, navIdx: -1, navT: 0, stuckT: 0, lastX: 0, lastZ: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1, strafeT: rand(0.8, 2.0),
      reactT: rand(0.15, 0.45), burstLeft: 3, burstPause: 0, aimT: 0,
      kills: 0, deaths: 0, deadT: 0, visibleModel: false,
      wrap: a && a.ok ? a.wrap : null, mixer: a && a.ok ? a.mixer : null, actions: a && a.ok ? a.actions : {},
      animMap: a && a.ok ? a.map : {}, baseYaw: a && a.ok ? a.baseYaw : 0, curAct: null, attackT: 0,
      hpSprite: null, hpCtx: null, hpTex: null, scale: mods.hitScale,
      // v0.2
      money: START_MONEY, armor: 0, nades: { he: 0, flash: 0 }, defaultWeapon: wid, homeX: 0, homeZ: 0,
      hasBomb: false, plantT: 0, defuseT: 0, bombSite: null, blindT: 0, nadeCD: rand(4, 9),
      gunGroup: null, flashMesh: null, lod: 0, animRate: 0,
      vx: 0, vz: 0, moveFrac: 0,
      // v0.5: AnimSys + CharCtl
      anim: null, ctl: null, fellByAnim: false
    };
    f.mag = f.ammo[wid].mag; f.reserve = f.ammo[wid].reserve;
    if (a && a.ok && window.AnimSys && AnimSys.createChar) {
      try { f.anim = AnimSys.createChar(f.wrap, a.map); f.mixer = f.anim.mixer; } catch (e) { f.anim = null; }
    }
    if (window.CharCtl) f.ctl = CharCtl.create(world, { run: 3.7 * def.speed, sprint: 5.0 * def.speed, walk: 1.9 * def.speed, crouchSpeed: 1.5 });
    attachBotGun(f);
    return f;
  }

  // مسدس بسيط بيد البوت (يتبع الجسم — أوضح من بوت بلا سلاح)
  var botGunMats = null;
  function botGunMatsInit() {
    if (botGunMats) return botGunMats;
    botGunMats = {
      metal: new THREE.MeshPhongMaterial({ color: 0x2c323a, shininess: 60, specular: 0x555555 }),
      wood: new THREE.MeshPhongMaterial({ color: 0x6b3f1c, shininess: 14 })
    };
    return botGunMats;
  }
  function attachBotGun(f) {
    if (!f.wrap) return;
    var m = botGunMatsInit();
    var g = new THREE.Group();
    var wid = f.weaponId;
    var len = wid === 'sniper' ? 0.95 : (wid === 'shotgun' ? 0.72 : (wid === 'smg' ? 0.5 : (wid === 'pistol' ? 0.22 : 0.6)));
    var wm = weaponModels[wid];
    if (wm && wm.ok) {
      // v0.3: سلاح GLB حقيقي بيد البوت (الفوهة +Z لأنه مربوط بالشخصية)
      var inst = wm.root.clone(true);
      var targetLen = BOT_LEN[wid] || 0.6;
      inst.scale.multiplyScalar(targetLen / wm.len);
      inst.rotation.y = Math.PI;
      inst.position.set(0, 0, targetLen * 0.35);
      g.add(inst);
      len = targetLen;
    } else {
      var body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.075, len), wid === 'sniper' || wid === 'shotgun' ? m.wood : m.metal);
      body.position.z = len / 2;
      g.add(body);
      if (wid !== 'pistol') {
        var mag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.07), m.metal);
        mag.position.set(0, -0.1, len * 0.35); g.add(mag);
        var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len * 0.5, 6), m.metal);
        barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, len * 0.9); g.add(barrel);
      }
      if (wid === 'sniper') {
        var scope = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.28, 8), m.metal);
        scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.085, len * 0.45); g.add(scope);
      }
    }
    g.position.set(0.2, 1.12, 0.3);
    g.rotation.y = -(f.baseYaw || 0);
    g.visible = false;
    g.userData.baseZ = g.position.z;
    f.wrap.add(g);
    f.gunGroup = g;
    // وميض فوهة للبوت
    if (!f.flashMesh && G._botFlashMat) {
      var fm = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), G._botFlashMat);
      fm.position.set(0, 0.02, len + 0.08); fm.visible = false; g.add(fm); f.flashMesh = fm;
    }
  }

  function makeHpSprite(f) {
    var cv = document.createElement('canvas'); cv.width = 256; cv.height = 72;
    var ctx = cv.getContext('2d');
    var tex = new THREE.CanvasTexture(cv);
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(1.5, 0.42, 1);
    f.hpSprite = sp; f.hpCtx = ctx; f.hpTex = tex;
    drawHpSprite(f);
    scene.add(sp);
  }
  function drawHpSprite(f) {
    if (!f.hpCtx) return;
    var ctx = f.hpCtx, w = 256, h = 72;
    ctx.clearRect(0, 0, w, h);
    ctx.font = 'bold 30px Cairo, Tahoma, Arial';
    ctx.textAlign = 'center'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,.85)';
    var nm = f.def.ar;
    ctx.strokeText(nm, w / 2, 30); ctx.fillStyle = f.team === 0 ? '#7fd0ff' : '#ff8a7f'; ctx.fillText(nm, w / 2, 30);
    var bw = 150, bx = (w - bw) / 2, by = 42;
    ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(bx - 2, by - 2, bw + 4, 16);
    var frac = clamp(f.hp / f.maxHp, 0, 1);
    ctx.fillStyle = f.team === 0 ? '#3aa8ff' : '#ff5647'; ctx.fillRect(bx, by, bw * frac, 12);
    f.hpTex.needsUpdate = true;
  }

  function setBotAction(f, key) {
    if (!f.mixer || f.curAct === key) return;
    var clip = f.animMap[key];
    if (!clip) return;
    var next = f.mixer.clipAction(clip);
    if (f.curAct && f.actions[f.curAct]) f.actions[f.curAct].fadeOut(0.2);
    next.reset(); next.fadeIn(0.2); next.play();
    f.actions[key] = next; f.curAct = key;
  }

  // =====================================================================
  //  المباراة
  // =====================================================================
  function startMatch() {
    if (window.Sfx) { Sfx.init(); Sfx.ambientStart(); }
    // نظّف أي شخصية معروضة بالردهة
    if (G.activeHero && G.assets[G.activeHero]) {
      G.assets[G.activeHero].wrap.visible = false; G.assets[G.activeHero].inUse = false;
    }
    G.screen = 'match';
    G.scores = [0, 0]; G.round = 1; G.matchTime = 0; G.lastWinner = -1;
    G.playerKills = 0; G.playerDeaths = 0;
    $('lobby').classList.add('hidden');
    $('result').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('hintBar').style.display = '';
    clearGrenades(); clearBomb();
    // ابنِ المقاتلين
    removeFighters();
    G.player = createPlayer();
    G.fighters = [G.player];
    var spawnOrder = [[G.lineup[0][1], 0, 1], [G.lineup[0][2], 0, 2], [G.lineup[1][0], 1, 0], [G.lineup[1][1], 1, 1], [G.lineup[1][2], 1, 2]];
    spawnOrder.forEach(function (s) { var b = createBot(s[0], s[1], s[2]); makeHpSprite(b); G.fighters.push(b); });
    applyQuality();
    buildShopUI();
    if (G.economy) startBuy(false); else { prepareRound(false); startRound(); }
  }

  // =====================================================================
  //  v0.2: الاقتصاد والشراء بين الجولات
  // =====================================================================
  function buildShopUI() {
    var row = $('shopRow');
    if (!row || row.dataset.built) return;
    row.dataset.built = '1';
    row.innerHTML = '';
    SHOP.forEach(function (it) {
      var el = document.createElement('div');
      el.className = 'shopItem';
      el.dataset.id = it.id;
      el.innerHTML = '<span class="tagOwn"></span><span class="ic">' + it.icon + '</span><span class="nm">' + it.ar + '</span><span class="sb">' + it.sub + '</span><span class="pr">' + arNum(it.price) + '$</span>';
      el.addEventListener('click', function () { buyItem(it.id); });
      row.appendChild(el);
    });
    $('readyBtn').addEventListener('click', function () { if (window.Sfx) Sfx.ui(); endBuy(); });
  }

  function refreshShopUI() {
    if (!$('buyPanel')) return;
    var p = G.player;
    if (!p) return;
    $('buyMoney').textContent = arNum(p.money) + '$';
    $('buyTime').textContent = arNum(Math.ceil(G.buyT)) + 'ث';
    var curW = p.weapons[0];
    $('buyLoad').textContent = 'السلاح: ' + (WEAPONS[curW] ? WEAPONS[curW].code + ' — ' + WEAPONS[curW].ar : '—') + ' • درع ' + arNum(p.armor) + ' • HE ' + arNum(p.nades.he) + ' • FL ' + arNum(p.nades.flash);
    Array.prototype.forEach.call(document.querySelectorAll('#shopRow .shopItem'), function (el) {
      var id = el.dataset.id, it = SHOP_BY_ID[id];
      var locked = (it.kind === 'weapon' && curW !== id);
      var owned = (it.kind === 'weapon' && curW === id) || (it.kind === 'armor' && p.armor >= 100) || (it.kind === 'nade' && p.nades[id] >= GRENADES[id].max);
      var cant = p.money < it.price;
      el.classList.toggle('owned', !!owned);
      el.classList.toggle('cant', cant && !owned);
      el.classList.toggle('locked', locked);
      el.querySelector('.tagOwn').textContent = locked ? '🔒' : (owned ? '✓' : '');
    });
  }

  function buyItem(id) {
    var p = G.player;
    if (!p || G.phase !== 'buy') return false;
    var it = SHOP_BY_ID[id];
    if (!it) return false;
    if (window.Sfx) Sfx.init();
    if (it.kind === 'weapon') {
      // v0.3: سلاح كل شخصية ثابت — ما في شراء سلاح غيره
      if (window.Sfx) Sfx.denied();
      toast('كل شخصية سلاحها ثابت: ' + (WEAPONS[p.weapons[0]] ? WEAPONS[p.weapons[0]].ar : ''));
      return false;
    } else if (it.kind === 'armor') {
      if (p.armor >= 100) return false;
      if (p.money < it.price) { if (window.Sfx) Sfx.denied(); toast('ما معك مصاري كفاية'); return false; }
      p.money -= it.price; p.armor = 100;
      if (window.Sfx) Sfx.buy();
    } else if (it.kind === 'nade') {
      var g = GRENADES[id];
      if (!g) return false;
      if (p.nades[id] >= g.max) return false;
      if (p.money < it.price) { if (window.Sfx) Sfx.denied(); toast('ما معك مصاري كفاية'); return false; }
      p.money -= it.price; p.nades[id]++;
      if (window.Sfx) Sfx.buy();
    }
    refreshShopUI();
    return true;
  }

  function botBuy(b) {
    if (!b || !b.alive) return;
    // v0.3: سلاح كل شخصية ثابت — البوتات ما تبدّل سلاحها، بس درع وقنابل
    if (b.armor < 100 && b.money >= 650) { b.money -= 650; b.armor = 100; }
    if (b.money >= 300 && b.nades.he < 1 && Math.random() < 0.55) { b.money -= 300; b.nades.he++; }
    if (b.money >= 200 && b.nades.flash < 1 && Math.random() < 0.3) { b.money -= 200; b.nades.flash++; }
  }

  function setBotWeapon(b, wid) {
    var w = WEAPONS[wid];
    if (!w) return;
    b.weaponId = wid;
    b.ammo[wid] = { mag: w.mag, reserve: Math.round((w.reserve || 0) * (b.mods.reserveMul || 1)), maxMag: w.mag };
    b.mag = b.ammo[wid].mag; b.reserve = b.ammo[wid].reserve;
    // بدّل شكل السلاح باليد
    if (b.gunGroup && b.gunGroup.parentNode) { b.gunGroup.parentNode.removeChild(b.gunGroup); }
    b.gunGroup = null; b.flashMesh = null;
    attachBotGun(b);
  }

  function startBuy(first) {
    G.phase = 'buy';
    G.buyOpen = true;
    G.buyT = first ? BUY_TIME_FIRST : BUY_TIME;
    prepareRound(true);
    // البوتات تشتري
    G.fighters.forEach(function (f) { if (!f.isPlayer) botBuy(f); });
    $('buyPanel').classList.add('show');
    $('hintBar').style.display = 'none';
    refreshShopUI();
    if (window.Sfx) Sfx.beep(true);
  }
  function endBuy() {
    if (G.phase !== 'buy') return;
    G.buyOpen = false;
    $('buyPanel').classList.remove('show');
    startRound();
  }

  function removeFighters() {
    G.fighters.forEach(function (f) {
      if (f.hpSprite) scene.remove(f.hpSprite);
      if (f.wrap) { f.wrap.visible = false; f.wrap.rotation.x = 0; f.wrap.rotation.z = 0; }
    });
    G.fighters = [];
  }

  // تجهيز المقاتلين لبداية الجولة (يستعملها الشراء + بدء الجولة)
  function prepareRound(buyOnly) {
    $('roundBanner').style.opacity = 0;
    $('respawnMsg').style.display = 'none';
    hideRoundBanner();
    $('scope').style.display = 'none'; $('crosshair').style.display = 'block';
    $('reloadFill').style.width = '0%';
    clearGrenades(); clearBomb();
    G.fighters.forEach(function (f) {
      var sp = world.spawns[f.team][f.isPlayer ? 0 : (f.slot % 3)];
      f.pos.set(sp.x, 0, sp.z);
      f.alive = true; f.deadT = 0;
      f.hasBomb = false; f.plantT = 0; f.defuseT = 0; f.blindT = 0; f.hurtT = 0; f.fellByAnim = false; f.bombSite = null;
      if (f.isPlayer) {
        f.yaw = sp.yaw; f.pitch = 0; f.vy = 0; f.grounded = true;
        f.vx = 0; f.vz = 0; f.coyote = 0; f.landDip = 0; f.tilt = 0; f.viewY = f.pos.y; f.moveFrac = 0;
        f.crouching = false;
        if (window.CharCtl) { f.ctl = CharCtl.create(world, { run: BASE_SPEED * f.mods.speed, sprint: 6.2 * f.mods.speed, walk: 2.2, crouchSpeed: 1.9 }); f.ctl.teleport(sp.x, 0, sp.z); }
        f.hp = f.maxHp; f.cur = 0; f.reloading = 0; f.fireCD = 0; f.bloom = 0; f.recoilP = 0; f.recoilY = 0; f.ads = 0; f.swapT = 0; f.gunKick = 0;
        f.weapons.forEach(function (wid) {
          var w = WEAPONS[wid];
          if (w.melee || !f.ammo[wid]) return;
          f.ammo[wid].mag = w.mag; f.ammo[wid].reserve = Math.round(w.reserve * (f.mods.reserveMul || 1));
        });
        f.scoped = false;
        camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ';
        updateCameraFromPlayer(0, 0, true);
        rigGroup.visible = true;
        setGunVisible(f.weapons[f.cur]);
      } else {
        f.yaw = f.team === 0 ? Math.PI : 0;
        f.pos.y = 0; f.hp = f.maxHp; f.mag = f.ammo[f.weaponId].mag;
        f.reserve = Math.round((WEAPONS[f.weaponId].reserve || 0) * (f.mods.reserveMul || 1));
        f.reloadT = 0; f.fireCD = rand(0.3, 0.8); f.target = null; f.thinkT = rand(0, 0.2); f.reactT = rand(0.2, 0.5);
        f.burstLeft = 3; f.burstPause = 0; f.navIdx = -1; f.navT = 0; f.stuckT = 0; f.curAct = null; f.attackT = 0;
        f.vx = 0; f.vz = 0; f.moveFrac = 0;
        f.homeX = sp.x; f.homeZ = sp.z; f.bombSite = null;
        if (f.ctl) f.ctl.teleport(sp.x, 0, sp.z);
        if (f.wrap) {
          f.wrap.visible = true; f.wrap.rotation.x = 0; f.wrap.rotation.z = 0;
          f.wrap.position.set(f.pos.x, 0, f.pos.z);
          f.wrap.rotation.y = (f.baseYaw || 0) + f.yaw;
          f.wrap.traverse(function (o) { if (o.isMesh || o.isSkinnedMesh) { o.visible = true; } });
        }
        if (f.gunGroup) f.gunGroup.visible = true;
        if (f.anim) { f.anim.reset(); }
        else { if (f.mixer) { f.mixer.stopAllAction(); f.mixer.update(0.01); } setBotAction(f, 'idle'); }
        f.curAct = 'idle';
        if (f.hpSprite) { f.hpSprite.visible = true; drawHpSprite(f); f.hpSprite.position.set(f.pos.x, 2.1, f.pos.z); }
      }
    });
    if (G.player) $('hitmarker').style.opacity = 0;
    updateScoreHud();
    updateWeaponHud();
    updateHudAll();
    if (buyOnly) return;
  }

  function startRound() {
    G.timeLeft = ROUND_TIME;
    G.phase = 'countdown';
    G.cdT = COUNTDOWN;
    $('countdown').style.display = 'flex';
    $('cdNum').textContent = arNum(Math.ceil(G.cdT));
    $('cdTxt').textContent = G.round === 1 ? 'استعد!' : 'الجولة ' + arNum(G.round);
    $('hintBar').style.display = '';
    hideRoundBanner();
    // v0.2: وضع القنبلة — فريق المهاجمين يتبدّل كل جولة
    clearBomb();
    if (G.mode === 'bomb') {
      G.attackerTeam = ((G.round - 1) % 2 === 0) ? 0 : 1;
      var carrier = null;
      if (G.attackerTeam === 0) carrier = G.player;
      else {
        var cands = G.fighters.filter(function (f) { return !f.isPlayer && f.team === 1 && f.alive; });
        carrier = cands[Math.floor(Math.random() * cands.length)] || null;
      }
      if (carrier) {
        carrier.hasBomb = true;
        G.bomb = { state: 'carried', carrier: carrier, pos: { x: carrier.pos.x, y: carrier.pos.y + 0.1, z: carrier.pos.z }, timer: BOMB_TIME, site: null, beepT: 0, mesh: null, light: null, tick: 0, defuseBy: null };
      }
    }
    updateBombHud();
    if (window.Sfx) Sfx.beep(false);
  }

  // =====================================================================
  //  v0.2: القنبلة الموقوتة (زرع / فك / انفجار)
  // =====================================================================
  var bombMat = null, bombLightMat = null;
  function clearBomb() {
    if (G.bomb && G.bomb.mesh) {
      scene.remove(G.bomb.mesh);
      if (G.bomb.light) scene.remove(G.bomb.light);
    }
    G.bomb = null;
    var bb = $('bombBar'); if (bb) bb.className = '';
  }
  function makeBombMesh(x, z) {
    if (!bombMat) {
      bombMat = new THREE.MeshPhongMaterial({ color: 0x30343a, shininess: 30 });
      bombLightMat = new THREE.MeshBasicMaterial({ color: 0xff3a2a });
    }
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.22), bombMat);
    body.position.y = 0.08; g.add(body);
    var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), bombLightMat.clone());
    lamp.position.set(0, 0.18, 0); g.add(lamp);
    var led = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.05), new THREE.MeshBasicMaterial({ color: 0x44ff88 }));
    led.position.set(0, 0.16, 0.06); g.add(led);
    var pl = new THREE.PointLight(0xff3a2a, 1.1, 6, 2); pl.position.set(0, 0.35, 0); g.add(pl);
    g.position.set(x, 0.02, z);
    scene.add(g);
    return { group: g, lamp: lamp, light: pl };
  }
  function updateBomb(dt) {
    var b = G.bomb;
    if (!b || G.mode !== 'bomb') return;
    if (b.state === 'carried' && b.carrier) {
      b.pos.x = b.carrier.pos.x; b.pos.y = b.carrier.pos.y + 0.1; b.pos.z = b.carrier.pos.z;
      if (!b.carrier.alive) { b.state = 'dropped'; b.carrier.hasBomb = false; b.carrier = null; if (window.Sfx) Sfx.grenadeBounce(); }
    } else if (b.state === 'dropped') {
      // التقاط: اللاعب أو بوت مهاجم
      G.fighters.forEach(function (f) {
        if (b.state !== 'dropped' || !f.alive || f.team !== G.attackerTeam) return;
        if (distXZ(f.pos.x, f.pos.z, b.pos.x, b.pos.z) < 1.15 && Math.abs(f.pos.y - (b.pos.y - 0.1)) < 1.0) {
          b.state = 'carried'; b.carrier = f; f.hasBomb = true;
          if (f.isPlayer) toast('التقطت القنبلة');
        }
      });
    } else if (b.state === 'planted') {
      b.timer -= dt;
      // صفير متسارع
      var frac = clamp(b.timer / BOMB_TIME, 0, 1);
      var interval = lerp(0.16, 1.0, frac * frac);
      b.beepT -= dt;
      if (b.beepT <= 0) {
        b.beepT = interval;
        if (window.Sfx) Sfx.bombBeep(frac < 0.35);
        if (b.lamp) b.lamp.material.color.setHex(0xff3a2a);
        if (b.light) b.light.intensity = 2.2;
        b.blinkOff = 0.09;
      }
      if (b.blinkOff > 0) {
        b.blinkOff -= dt;
        if (b.blinkOff <= 0) { if (b.lamp) b.lamp.material.color.setHex(0x551a14); if (b.light) b.light.intensity = 0.4; }
      }
      if (b.timer <= 0) { explodeBomb(); }
    }
  }
  function finishPlant(f) {
    var b = G.bomb;
    if (!b || b.state !== 'carried') return;
    var site = world.siteAt(f.pos.x, f.pos.z);
    b.state = 'planted'; b.timer = BOMB_TIME; b.site = site ? site.id : null;
    b.pos.x = f.pos.x; b.pos.y = f.pos.y + 0.02; b.pos.z = f.pos.z;
    b.carrier = null; f.hasBomb = false;
    var m = makeBombMesh(b.pos.x, b.pos.z);
    b.mesh = m.group; b.lamp = m.lamp; b.light = m.light; b.beepT = 0.4;
    if (G.economy) f.money += REWARD_PLANT;
    if (window.Sfx) { Sfx.bombPlanted(); }
    if (f.isPlayer) toast('زرعت القنبلة في موقع ' + (b.site || '؟'));
    updateBombHud();
  }
  function finishDefuse(f) {
    var b = G.bomb;
    if (!b || b.state !== 'planted') return;
    b.state = 'defused';
    if (window.Sfx) Sfx.defused();
    if (b.mesh) { scene.remove(b.mesh); b.mesh = null; }
    if (b.light) { scene.remove(b.light); b.light = null; }
    endRound(1 - G.attackerTeam, 'defuse');
  }
  function explodeBomb() {
    var b = G.bomb;
    if (!b || b.state !== 'planted') return;
    b.state = 'exploded';
    explodeAt(b.pos.x, b.pos.y + 0.2, b.pos.z, 9.5, 240, null, 'bomb');
    if (b.mesh) { scene.remove(b.mesh); b.mesh = null; }
    if (b.light) { scene.remove(b.light); b.light = null; }
    G._inBoom = true;
    G.fighters.forEach(function (f) {
      if (!f.alive) return;
      var d = Math.sqrt((f.pos.x - b.pos.x) * (f.pos.x - b.pos.x) + (f.pos.z - b.pos.z) * (f.pos.z - b.pos.z));
      if (d > 9.5) return;
      if (!world.losClear(b.pos.x, b.pos.y + 0.4, b.pos.z, f.pos.x, f.pos.y + 1.0, f.pos.z)) return;
      var dmg = Math.max(8, Math.round(240 * Math.pow(1 - d / 9.5, 1.15)));
      damageFighter(f, dmg, null, false, 'bomb');
    });
    G._inBoom = false;
    endRound(G.attackerTeam, 'explode');
  }
  function updateBombHud() {
    var bar = $('bombBar');
    if (!bar) return;
    var b = G.bomb;
    if (G.mode !== 'bomb' || !b) { bar.className = ''; $('bombHint').style.display = 'none'; return; }
    var p = G.player;
    if (b.state === 'planted') {
      bar.className = 'show planted';
      $('bombTxt').textContent = 'القنبلة مزروعة في ' + (b.site ? 'موقع ' + b.site : 'الموقع') + ' — ';
      $('bombTimer').textContent = arNum(Math.max(0, Math.ceil(b.timer)));
    } else if (b.state === 'carried') {
      bar.className = 'show carried';
      if (b.carrier === p) { $('bombTxt').textContent = 'معك القنبلة — ازرعها في A أو B'; $('bombTimer').textContent = ''; }
      else if (b.carrier && b.carrier.team === 0) { $('bombTxt').textContent = 'القنبلة مع زميلك ' + b.carrier.def.ar; $('bombTimer').textContent = ''; }
      else { $('bombTxt').textContent = 'الخصم حامل القنبلة — امنع الزرع'; $('bombTimer').textContent = ''; }
    } else if (b.state === 'dropped') {
      bar.className = 'show dropped';
      $('bombTxt').textContent = G.attackerTeam === 0 ? 'القنبلة على الأرض — التقطها' : 'القنبلة ساقطة';
      $('bombTimer').textContent = '';
    } else { bar.className = ''; }
    // تلميح الموقع عند اللاعب الحامل
    var hint = $('bombHint');
    if (b.state === 'carried' && b.carrier === p && p.alive) {
      var s = world.siteAt(p.pos.x, p.pos.z);
      hint.style.display = 'block';
      hint.textContent = s ? ('أنت داخل موقع ' + s.id + ' — استمر بالضغط على «زرع»') : 'اذهب لموقع A أو B (المعلّم بالأصفر) وازرع القنبلة';
      hint.style.bottom = '104px';
    } else if (b.state === 'planted' && p.alive && p.team !== G.attackerTeam) {
      var d = distXZ(p.pos.x, p.pos.z, b.pos.x, b.pos.z);
      hint.style.display = d < 3.6 ? 'block' : 'none';
      if (d < 3.6) hint.textContent = 'قف عند القنبلة واستمر بالضغط على «فكّ»';
    } else if (b.state === 'dropped' && p.alive && G.attackerTeam === 0) {
      hint.style.display = 'block'; hint.textContent = 'القنبلة على الأرض — اقترب منها لالتقاطها';
    } else hint.style.display = 'none';
  }

  // =====================================================================
  //  v0.2: القنابل اليدوية + الفلاش + مؤثرات الانفجار
  // =====================================================================
  var nadeGeo = null, nadeMats = null;
  function clearGrenades() {
    G.grenades.forEach(function (g) { if (g.mesh) scene.remove(g.mesh); });
    G.grenades = [];
    (G.fx || []).forEach(function (f) { if (f.mesh) scene.remove(f.mesh); });
    G.fx = [];
    var fb = $('flashBlind'); if (fb) { fb.style.opacity = 0; }
    G.flashT = 0;
  }
  function throwGrenade(owner, type, ox, oy, oz, dx, dy, dz, power) {
    var gd = GRENADES[type];
    if (!gd) return null;
    if (!nadeGeo) {
      nadeGeo = new THREE.SphereGeometry(0.085, 8, 6);
      nadeMats = {
        he: new THREE.MeshPhongMaterial({ color: 0x3d4a2a, shininess: 25 }),
        flash: new THREE.MeshPhongMaterial({ color: 0xb9c4cc, shininess: 70 })
      };
    }
    var mesh = new THREE.Mesh(nadeGeo, nadeMats[type] || nadeMats.he);
    mesh.position.set(ox, oy, oz);
    scene.add(mesh);
    var spd = power || gd.throwV;
    var n = { type: type, owner: owner, pos: new THREE.Vector3(ox, oy, oz), vel: new THREE.Vector3(dx * spd, dy * spd + 2.2, dz * spd), fuse: gd.fuse, mesh: mesh, spin: rand(2, 7), bounces: 0 };
    G.grenades.push(n);
    if (window.Sfx) { Sfx.init(); Sfx.grenadeThrow(); }
    return n;
  }
  function updateGrenades(dt) {
    for (var i = G.grenades.length - 1; i >= 0; i--) {
      var g = G.grenades[i], gd = GRENADES[g.type];
      g.fuse -= dt;
      g.vel.y -= 16 * dt;
      // حركة محور-محور مع ارتداد
      var nx = g.pos.x + g.vel.x * dt;
      if (world.solidAt(nx, g.pos.y, g.pos.z, 0.07)) { g.vel.x *= -gd.bounce; } else g.pos.x = nx;
      var nz = g.pos.z + g.vel.z * dt;
      if (world.solidAt(g.pos.x, g.pos.y, nz, 0.07)) { g.vel.z *= -gd.bounce; } else g.pos.z = nz;
      var ny = g.pos.y + g.vel.y * dt;
      if (world.solidAt(g.pos.x, ny, g.pos.z, 0.07) || ny < 0.085) {
        if (ny < 0.085) { ny = 0.085; }
        if (Math.abs(g.vel.y) > 1.2 && g.bounces < 5) { if (window.Sfx && distXZ(g.pos.x, g.pos.z, G.player.pos.x, G.player.pos.z) < 18) Sfx.grenadeBounce(); g.bounces++; }
        g.vel.y = Math.abs(g.vel.y) * gd.bounce;
        g.vel.x *= 0.72; g.vel.z *= 0.72;
        if (g.vel.y < 0.6) g.vel.y = 0;
      } else g.pos.y = ny;
      // حدود الخريطة
      g.pos.x = clamp(g.pos.x, -23.5, 23.5); g.pos.z = clamp(g.pos.z, -17.5, 17.5);
      if (g.mesh) {
        g.mesh.position.copy(g.pos);
        g.mesh.rotation.x += g.spin * dt; g.mesh.rotation.z += g.spin * 0.7 * dt;
      }
      if (g.fuse <= 0) {
        if (g.mesh) scene.remove(g.mesh);
        G.grenades.splice(i, 1);
        if (g.type === 'he') explodeHE(g.pos.x, g.pos.y, g.pos.z, g.owner);
        else explodeFlash(g.pos.x, g.pos.y, g.pos.z, g.owner);
      }
    }
  }
  function addFx(mesh, dur) { G.fx.push({ mesh: mesh, t: dur, dur: dur }); }
  function updateFx(dt) {
    for (var i = G.fx.length - 1; i >= 0; i--) {
      var f = G.fx[i]; f.t -= dt;
      var k = clamp(f.t / f.dur, 0, 1);
      if (f.mesh) {
        if (f.kind === 'sphere') { var s = 1 + (1 - k) * 2.4; f.mesh.scale.setScalar(s); f.mesh.material.opacity = k * 0.8; }
      }
      if (f.t <= 0) { if (f.mesh) scene.remove(f.mesh); if (f.light) scene.remove(f.light); G.fx.splice(i, 1); }
    }
  }
  function explodeAt(x, y, z, radius, dmg, owner, kind) {
    // كرة نارية + ضوء
    var mat = new THREE.MeshBasicMaterial({ color: kind === 'bomb' ? 0xffb24a : 0xff8a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 10), mat);
    mesh.position.set(x, Math.max(0.4, y), z);
    scene.add(mesh);
    G.fx.push({ mesh: mesh, t: 0.45, dur: 0.45, kind: 'sphere' });
    var pl = new THREE.PointLight(0xffa040, 4.5, radius * 3.2, 2);
    pl.position.set(x, Math.max(0.6, y + 0.2), z);
    scene.add(pl);
    G.fx.push({ mesh: null, light: pl, t: 0.4, dur: 0.4 });
    if (window.Sfx) { Sfx.explosion(); }
    var pd = distXZ(x, z, G.player.pos.x, G.player.pos.z);
    if (pd < radius * 2.2) addShake(clamp(1 - pd / (radius * 2.2), 0.15, 1), 0.45);
    // ضرر
    G.fighters.forEach(function (f) {
      if (!f.alive) return;
      var dx = f.pos.x - x, dz = f.pos.z - z, dy = (f.pos.y + 0.9) - y;
      var d = Math.sqrt(dx * dx + dz * dz + dy * dy * 0.6);
      if (d > radius) return;
      if (!world.losClear(x, y + 0.15, z, f.pos.x, f.pos.y + 1.1, f.pos.z)) return;
      var dm = Math.max(4, Math.round(dmg * Math.pow(1 - d / radius, 1.2)));
      if (kind === 'bomb') return; // القنبلة تُعالج بالانفجار الرئيسي
      damageFighter(f, dm, (owner && owner.team !== f.team) ? owner : null, false, 'he');
    });
  }
  function explodeHE(x, y, z, owner) {
    G._inBoom = true;
    explodeAt(x, y, z, GRENADES.he.radius, GRENADES.he.dmg, owner, 'he');
    // إذا مات خصم من القنبلة، نحسب القتلة لصاحبها
    G._inBoom = false;
    checkRoundEndAfterBoom();
  }
  function explodeFlash(x, y, z, owner) {
    if (window.Sfx) { Sfx.flashRing(); }
    var gd = GRENADES.flash;
    // وميض أبيض بصري
    var mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), mat);
    mesh.position.set(x, Math.max(0.4, y), z); scene.add(mesh);
    G.fx.push({ mesh: mesh, t: 0.25, dur: 0.25, kind: 'sphere' });
    var pl = new THREE.PointLight(0xffffff, 5, 16, 2); pl.position.set(x, Math.max(0.5, y + 0.2), z); scene.add(pl);
    G.fx.push({ mesh: null, light: pl, t: 0.25, dur: 0.25 });
    G.fighters.forEach(function (f) {
      if (!f.alive) return;
      var dx = f.pos.x - x, dz = f.pos.z - z, dy = (f.pos.y + 1.4) - y;
      var d = Math.sqrt(dx * dx + dz * dz + dy * dy);
      if (d > gd.radius) return;
      if (!world.losClear(x, y + 0.2, z, f.pos.x, f.pos.y + 1.4, f.pos.z)) return;
      var facing = 1;
      if (f.isPlayer) {
        var fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
        var dl = Math.sqrt(dx * dx + dz * dz) || 1;
        // اتجاه القنبلة من نظر اللاعب
        facing = (fx * (-dx / dl) + fz * (-dz / dl));
      }
      var strength = clamp(1 - d / gd.radius, 0, 1);
      if (f.isPlayer) {
        if (facing > 0.25 || d < 3.2) {
          var blind = clamp((0.5 + 2.8 * strength) * (facing > 0.5 ? 1 : 0.55), 0.4, 3.4);
          f.blindT = Math.max(f.blindT, blind);
          G.flashT = Math.max(G.flashT, Math.min(1, blind / 2.2));
          G.flashTmax = Math.max(G.flashTmax || 0.2, blind);
        }
      } else {
        var facingBot = 1;
        f.blindT = Math.max(f.blindT, clamp(0.6 + 2.0 * strength, 0.5, 2.6));
        f.target = null;
      }
    });
  }
  function checkRoundEndAfterBoom() {
    if (G.phase !== 'live') return;
    var aliveA = 0, aliveB = 0;
    G.fighters.forEach(function (f) { if (f.alive) { if (f.team === 0) aliveA++; else aliveB++; } });
    if (aliveA === 0 || aliveB === 0) {
      var winner = -1;
      if (aliveB === 0 && aliveA > 0) winner = 0;
      else if (aliveA === 0 && aliveB > 0) winner = 1;
      else {
        var hpA = 0, hpB = 0;
        G.fighters.forEach(function (f) { if (f.team === 0) hpA += f.hp; else hpB += f.hp; });
        winner = hpA > hpB ? 0 : (hpB > hpA ? 1 : -1);
      }
      if (G.mode === 'bomb' && G.bomb && G.bomb.state === 'planted') {
        var defTeam = 1 - G.attackerTeam;
        var defAlive = G.fighters.some(function (f) { return f.alive && f.team === defTeam; });
        var atkAlive = G.fighters.some(function (f) { return f.alive && f.team === G.attackerTeam; });
        if (!defAlive) { endRound(G.attackerTeam, 'elim'); return; }
        if (atkAlive) return; // المدافعون لسا حيين — لازم يفكّوا
        return;
      }
      endRound(winner);
    }
  }
  function addShake(mag, dur) { G.shakeMag = Math.max(G.shakeMag, mag); G.shakeT = Math.max(G.shakeT, dur); }

  // ---------- أزرار الإجراء (زرع / فك) ----------
  function showActBtn(kind, label, sub) {
    var el = $('actBtn');
    el.classList.add('show');
    el.classList.toggle('defuse', kind === 'defuse');
    $('actTxt').textContent = label;
    $('actSub').textContent = sub || 'استمر بالضغط';
  }
  function hideActBtn() {
    var el = $('actBtn');
    if (el) el.classList.remove('show');
    $('actFill').style.width = '0%';
    actShownKey = '';
  }
  function updateHudAll() {
    updateBombHud();
    updateNadeHud();
  }
  function updateNadeHud() {
    var p = G.player; if (!p) return;
    var he = $('heBtn'), fl = $('flashBtn');
    if (he) { he.querySelector('b').textContent = arNum(p.nades.he); he.classList.toggle('empty', p.nades.he <= 0); }
    if (fl) { fl.querySelector('b').textContent = arNum(p.nades.flash); fl.classList.toggle('empty', p.nades.flash <= 0); }
  }

  function hideRoundBanner() { $('roundBanner').style.opacity = 0; }
  function showRoundBanner(title, sub, cls) {
    var el = $('roundBanner');
    $('rbTitle').textContent = title; $('rbSub').textContent = sub || '';
    el.className = cls || ''; el.style.opacity = 1;
  }

  function endRound(winner, reason) {
    if (G.phase !== 'live') return;
    G.phase = 'roundEnd';
    G.roundEndT = 3.4;
    G.lastWinner = winner;
    G.act.kind = null; G.act.t = 0;
    hideActBtn();
    // مكافآت الاقتصاد
    if (G.economy) G.fighters.forEach(function (f) { f.money = Math.min(99999, (f.money || 0) + (winner >= 0 && f.team === winner ? REWARD_WIN : REWARD_LOSS)); });
    if (winner >= 0) {
      G.scores[winner]++;
      if (window.Sfx) (winner === 0 ? Sfx.roundWin : Sfx.roundLose)();
      var title = winner === 0 ? 'الجولة لك!' : 'خسرت الجولة';
      var sub = arNum(G.scores[0]) + ' — ' + arNum(G.scores[1]);
      if (reason === 'explode') { title = winner === 0 ? 'القنبلة انفجرت — الجولة لك!' : 'القنبلة انفجرت'; }
      else if (reason === 'defuse') { title = winner === 0 ? 'فكّيت القنبلة — الجولة لك!' : 'انفكّت القنبلة'; }
      else if (reason === 'time') { title = winner === 0 ? 'انتهى الوقت — الجولة لك!' : 'انتهى الوقت'; }
      showRoundBanner(title, sub, winner === 0 ? 'win' : 'lose');
    } else {
      showRoundBanner('تعادل', 'إعادة الجولة', '');
    }
    updateScoreHud();
    if (G.player.reloading > 0) G.player.reloading = 0;
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  }

  function nextAfterRound() {
    if (G.lastWinner >= 0 && G.scores[G.lastWinner] >= FIRST_TO) { endMatch(G.lastWinner); return; }
    if (G.lastWinner >= 0) G.round++;
    if (G.economy) startBuy(false); else { prepareRound(false); startRound(); }
  }

  function endMatch(winner) {
    G.phase = 'matchEnd';
    if (window.Sfx) { (winner === 0 ? Sfx.win : Sfx.lose)(); if (Sfx.ambientStop) Sfx.ambientStop(); }
    var p = G.player;
    clearGrenades(); clearBomb(); hideActBtn();
    $('buyPanel').classList.remove('show'); $('board').classList.remove('show');
    $('flashBlind').style.opacity = 0;
    $('hud').classList.add('hidden');
    $('result').classList.remove('hidden');
    var title = $('resTitle');
    title.textContent = winner === 0 ? 'فزت! 🏆' : 'خسرت';
    title.className = winner === 0 ? 'win' : 'lose';
    $('resScore').textContent = arNum(G.scores[0]) + ' — ' + arNum(G.scores[1]);
    var acc = p.shots > 0 ? Math.round(p.hits / p.shots * 100) : 0;
    $('resMeta').textContent = 'قتلات: ' + arNum(p.kills) + ' • رأس: ' + arNum(p.heads) + ' • موتات: ' + arNum(p.deaths) + ' • دقة: ' + arNum(acc) + '٪ • الوقت: ' + fmtTime(G.matchTime);
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  }

  function returnToLobby() {
    G.screen = 'lobby'; G.phase = 'idle';
    if (window.Sfx && Sfx.ambientStop) Sfx.ambientStop();
    clearGrenades(); clearBomb(); hideActBtn();
    $('buyPanel').classList.remove('show'); $('board').classList.remove('show');
    removeFighters();
    $('hud').classList.add('hidden'); $('result').classList.add('hidden'); $('pause').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    if (G.activeHero && G.assets[G.activeHero]) {
      var a = G.assets[G.activeHero]; a.wrap.visible = true; a.wrap.rotation.x = 0; a.wrap.position.set(HERO_SPOT.x, 0, HERO_SPOT.z);
    }
    setupLobbyCamera();
    if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
  }

  // =====================================================================
  //  التصادم والحركة
  // =====================================================================
  function moveBody(f, dx, dz) {
    var r = RADIUS * (f.isPlayer ? 1 : clamp(f.mods.hitScale, 0.8, 1));
    var h = BODY_H * (f.isPlayer ? 1 : clamp(f.mods.hitScale, 0.8, 1));
    var res = world.resolveMove(f.pos.x, f.pos.z, f.pos.y, r, h, dx, dz);
    f.pos.x = res[0]; f.pos.z = res[1];
  }
  function groundSnap(f) {
    var r = RADIUS * (f.isPlayer ? 1 : clamp(f.mods.hitScale, 0.8, 1));
    var g = world.groundAt(f.pos.x, f.pos.z, f.pos.y, r);
    return g;
  }

  // =====================================================================
  //  الإطلاق (hitscan)
  // =====================================================================
  function rayCylinder(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1, maxT) {
    var fx = ox - cx, fz = oz - cz;
    var a = dx * dx + dz * dz;
    if (a < 1e-9) return null;
    var b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
    var disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    disc = Math.sqrt(disc);
    var t1 = (-b - disc) / (2 * a), t2 = (-b + disc) / (2 * a);
    var cands = [t1, t2];
    for (var i = 0; i < 2; i++) {
      var t = cands[i];
      if (t > 0.05 && t < maxT) {
        var hy = oy + dy * t;
        if (hy >= y0 && hy <= y1) return { t: t, y: hy };
      }
    }
    return null;
  }

  function hitscan(ox, oy, oz, dx, dy, dz, range, shooterTeam, shooter) {
    var wall = world.raycast(ox, oy, oz, dx, dy, dz, range);
    var limit = wall ? wall.t : range;
    var best = null, bestT = limit;
    for (var i = 0; i < G.fighters.length; i++) {
      var f = G.fighters[i];
      if (!f.alive || f.team === shooterTeam || f === shooter) continue;
      var sc = f.isPlayer ? 1 : clamp(f.mods.hitScale, 0.8, 1);
      var r = 0.4 * sc, h = BODY_H * sc;
      var hit = rayCylinder(ox, oy, oz, dx, dy, dz, f.pos.x, f.pos.z, r, f.pos.y, f.pos.y + h, bestT);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        best = { fighter: f, t: hit.t, y: hit.y, head: hit.y > f.pos.y + h * 0.8 };
      }
    }
    return {
      fighter: best ? best.fighter : null, head: best ? best.head : false, t: bestT,
      point: new THREE.Vector3(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT),
      wall: !best && !!wall
    };
  }

  function falloffMul(w, dist) {
    if (!w.falloff) return 1;
    var a = w.falloff[0], b = w.falloff[1], m = w.falloff[2];
    if (dist <= a) return 1;
    if (dist >= b) return m;
    return lerp(1, m, (dist - a) / (b - a));
  }

  function muzzlePos() {
    var p = G.player;
    var fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    var right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    return new THREE.Vector3(p.pos.x + fwd.x * 0.55 + right.x * 0.16, p.pos.y + EYE - 0.1, p.pos.z + fwd.z * 0.55 + right.z * 0.16);
  }

  function spawnTracer(x0, y0, z0, x1, y1, z1, color, width) {
    var t = tracerPool[tracerI++ % tracerPool.length];
    if (!t) return;
    var pos = t.geometry.attributes.position;
    pos.setXYZ(0, x0, y0, z0); pos.setXYZ(1, x1, y1, z1);
    pos.needsUpdate = true;
    t.material.color.setHex(color || 0xffe08a);
    t.material.opacity = 0.9;
    t.visible = true;
    t.life = 0.07;
    if (t.geometry.computeBoundingSphere) t.geometry.computeBoundingSphere();
  }

  function playerFire() {
    var p = G.player;
    var w = WEAPONS[p.weapons[p.cur]];
    var am = p.ammo[w.id];
    if (w.melee) { meleeStrike(p); return; }
    if (am.mag <= 0) {
      if (am.reserve > 0) { startReload(); }
      else { if (window.Sfx) { Sfx.init(); Sfx.empty(); } p.fireCD = 0.3; }
      return;
    }
    am.mag--;
    p.shots++;
    p.fireCD = 60 / w.rpm;
    var spreadDeg = (w.spread * p.mods.spreadMul) * (1 - 0.72 * p.ads) + w.moveSpread * (p.moving ? 1 : 0) + (p.grounded ? 0 : 2.2) + p.bloom;
    if (w.scope && p.ads > 0.8) spreadDeg *= 0.15;
    var o = new THREE.Vector3(p.pos.x, p.pos.y + EYE, p.pos.z);
    var mz = muzzlePos();
    var baseDir = new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch));
    var right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    var up = new THREE.Vector3().crossVectors(right, baseDir).normalize();
    var anyHit = false, anyHead = false, dmgTotal = 0;
    var pellets = w.pellets || 1;
    for (var i = 0; i < pellets; i++) {
      var ang = Math.random() * Math.PI * 2;
      var rad = Math.pow(Math.random(), 0.7) * spreadDeg * Math.PI / 180;
      var dir = baseDir.clone()
        .addScaledVector(right, Math.tan(rad) * Math.cos(ang))
        .addScaledVector(up, Math.tan(rad) * Math.sin(ang)).normalize();
      var res = hitscan(o.x, o.y, o.z, dir.x, dir.y, dir.z, w.range, p.team, p);
      spawnTracer(mz.x, mz.y, mz.z, res.point.x, res.point.y, res.point.z, 0xffe08a);
      if (res.fighter) {
        var dmg = w.dmg * falloffMul(w, res.t) * (res.head ? w.headMul : 1);
        dmg = Math.max(1, Math.round(dmg));
        anyHit = true; anyHead = anyHead || res.head; dmgTotal += dmg;
        damageFighter(res.fighter, dmg, p, res.head, w.id);
      }
    }
    if (anyHit) {
      p.hits++;
      p.hitT = 0.14;
      var hm = $('hitmarker'); hm.style.opacity = 1; hm.className = anyHead ? 'hs' : '';
      if (window.Sfx) { Sfx.init(); (anyHead ? Sfx.headshot : Sfx.hit)(); }
    }
    // ارتداد وكيك
    var rb = 1 - p.mods.recoilMul;
    var kp = w.recoilPitch * rb * rand(0.85, 1.15) * (p.ads > 0.5 ? 0.7 : 1);
    var ky = w.recoilYaw * rb * rand(-1, 1);
    p.pitch = clamp(p.pitch + kp * Math.PI / 180, -1.5, 1.5);
    p.yaw += ky * Math.PI / 180;
    p.recoilP += kp * Math.PI / 180;
    p.bloom = Math.min(w.maxBloom, p.bloom + w.bloom);
    p.gunKick = Math.min(1.4, p.gunKick + 0.55 + w.kick * 4);
    p.gunRot = Math.min(1.2, p.gunRot + 0.5 + w.kick * 3);
    flashT = 0.055;
    if (flashMesh) {
      var meta = gunMeta[p.weapons[p.cur]];
      flashMesh.position.copy(meta.muzzle);
      flashMesh.position.add(gunGroups[p.weapons[p.cur]].position);
      flashMesh.rotation.z = Math.random() * 6.28;
      flashMesh.scale.setScalar(rand(0.8, 1.35));
      flashMesh.visible = true;
    }
    if (window.Sfx) { Sfx.init(); Sfx.shot(w.sfx, false); }
  }

  function meleeStrike(p) {
    var w = WEAPONS.knife;
    p.fireCD = 60 / w.rpm;
    p.gunKick = Math.min(1.3, p.gunKick + 0.9); p.gunRot = 1.0;
    if (window.Sfx) { Sfx.init(); Sfx.shot('knife', false); }
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    var best = null, bestD = 1e9;
    for (var i = 0; i < G.fighters.length; i++) {
      var f = G.fighters[i];
      if (!f.alive || f.team === p.team) continue;
      var dx = f.pos.x - p.pos.x, dz = f.pos.z - p.pos.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d > w.range + 0.35) continue;
      var dot = (dx * fx + dz * fz) / (d || 1);
      if (dot < 0.55) continue;
      if (!world.losClear(p.pos.x, p.pos.y + EYE, p.pos.z, f.pos.x, f.pos.y + 1.2, f.pos.z)) continue;
      if (d < bestD) { bestD = d; best = f; }
    }
    if (best) {
      var dmg = w.dmg;
      damageFighter(best, dmg, p, false, 'knife');
      p.hitT = 0.14; var hm = $('hitmarker'); hm.style.opacity = 1; hm.className = '';
      if (window.Sfx) Sfx.hit();
    }
  }

  function startReload() {
    var p = G.player;
    var w = WEAPONS[p.weapons[p.cur]];
    if (w.melee) return;
    var am = p.ammo[w.id];
    if (p.reloading > 0 || am.mag >= am.maxMag || am.reserve <= 0) return;
    p.reloadTotal = w.reload * p.mods.reloadMul;
    p.reloading = p.reloadTotal;
    p.adsHeld = false;
    if (window.Sfx) { Sfx.init(); Sfx.reloadIn(); }
  }
  function finishReload() {
    var p = G.player;
    var w = WEAPONS[p.weapons[p.cur]];
    var am = p.ammo[w.id];
    var need = am.maxMag - am.mag;
    var take = Math.min(need, am.reserve);
    am.mag += take; am.reserve -= take;
    if (window.Sfx) Sfx.reloadOut();
  }

  function swapWeapon(idxOrStep) {
    var p = G.player;
    if (p.swapT > 0 || p.reloading > 0) return;
    var n = p.weapons.length;
    var next = (idxOrStep === 'next') ? (p.cur + 1) % n : (idxOrStep - 1 + n) % n;
    if (next === p.cur) return;
    p.cur = next;
    p.swapTotal = 0.28 * p.mods.swapMul;
    p.swapT = p.swapTotal;
    p.reloading = 0; p.bloom = 0;
    setGunVisible(p.weapons[p.cur]);
    if (window.Sfx) Sfx.swap();
  }

  // ---------- الأذى ----------
  function damageFighter(f, dmg, attacker, head, weaponId) {
    if (!f.alive || G.phase !== 'live') return;
    var armored = false;
    if (f.armor > 0 && dmg > 0) {
      var absorbed = Math.min(f.armor, Math.round(dmg * 0.5));
      f.armor -= absorbed; dmg -= absorbed; armored = absorbed > 0;
      if (armored && dmg <= 0) dmg = 1;
    }
    if (f.isPlayer) {
      f.hp -= dmg;
      $('dmgFlash').style.opacity = Math.min(0.9, 0.35 + dmg / 70);
      f.hurtT = 0.25;
      if (window.Sfx) (armored ? Sfx.armorHit() : Sfx.hurt());
      updateHpHud();
      if (f.hp <= 0) { f.hp = 0; killFighter(f, attacker, head, weaponId); }
    } else {
      f.hp -= dmg;
      drawHpSprite(f);
      if (f.hp <= 0) { f.hp = 0; killFighter(f, attacker, head, weaponId); }
    }
  }

  function killFighter(victim, attacker, head, weaponId) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.deaths = (victim.deaths || 0) + 1;
    if (attacker) attacker.kills = (attacker.kills || 0) + 1;
    if (attacker && attacker.isPlayer) {
      attacker.heads += head ? 1 : 0;
      if (window.Sfx) Sfx.kill();
    }
    addFeed(attacker, victim, head, weaponId);
    if (attacker && G.economy) attacker.money = (attacker.money || 0) + REWARD_KILL;
    if (victim.isPlayer) {
      $('respawnMsg').style.display = 'block';
      $('respSub').textContent = 'تشاهد زميلك…';
      rigGroup.visible = false;
      $('scope').style.display = 'none';
      $('crosshair').style.display = 'none';
      $('flashBlind').style.opacity = 0; victim.blindT = 0; G.flashT = 0;
      hideActBtn();
      if (window.Sfx) Sfx.death();
    } else {
      victim.deadT = 0;
      if (victim.hpSprite) victim.hpSprite.visible = false;
      if (victim.gunGroup) victim.gunGroup.visible = false;
      // v0.5: أنيميشن الموت (AnimSys) أو وقوع برمجي
      if (victim.anim && victim.anim.has('death')) {
        try { victim.anim.set('death', 0, 0.016); victim.curAct = 'death'; victim.fellByAnim = true; }
        catch (e) { victim.fellByAnim = false; }
      } else if (victim.mixer && victim.animMap && victim.animMap.death) {
        try {
          if (victim.curAct && victim.actions[victim.curAct]) victim.actions[victim.curAct].fadeOut(0.1);
          var fa = victim.mixer.clipAction(victim.animMap.death);
          fa.reset(); fa.setLoop(THREE.LoopOnce); fa.clampWhenFinished = true; fa.fadeIn(0.08); fa.play();
          victim.actions.death = fa; victim.curAct = 'death'; victim.fellByAnim = true;
        } catch (e) { victim.fellByAnim = false; }
      }
    }
    // فحص نهاية الجولة
    if (G._inBoom) return;
    var aliveA = 0, aliveB = 0;
    G.fighters.forEach(function (f) { if (f.alive) { if (f.team === 0) aliveA++; else aliveB++; } });
    if (aliveA === 0 || aliveB === 0) {
      if (G.mode === 'bomb' && G.bomb && G.bomb.state === 'planted') {
        // القنبلة مزروعة: المدافعون لازم يفكّوا — إلا إذا ماتوا كلهم
        var defTeam = 1 - G.attackerTeam;
        var defAlive = false;
        G.fighters.forEach(function (f) { if (f.alive && f.team === defTeam) defAlive = true; });
        if (defAlive) return;
        endRound(G.attackerTeam, 'elim');
        return;
      }
      var winner = -1;
      if (aliveB === 0 && aliveA > 0) winner = 0;
      else if (aliveA === 0 && aliveB > 0) winner = 1;
      else {
        var hpA = 0, hpB = 0;
        G.fighters.forEach(function (f) { if (f.team === 0) hpA += f.hp; else hpB += f.hp; });
        winner = hpA > hpB ? 0 : (hpB > hpA ? 1 : -1);
      }
      endRound(winner);
    }
  }

  function addFeed(killer, victim, head, weaponId) {
    var feed = $('feed');
    var row = document.createElement('div');
    row.className = 'feedRow';
    var wn = weaponId && WEAPONS[weaponId] ? WEAPONS[weaponId].ar : 'سلاح';
    row.innerHTML = '<span class="' + (killer && killer.team === 0 ? 'ka' : 'kb') + '">' + (killer ? killer.def.ar : '—') + '</span>' +
      '<span class="x">🔫 ' + wn + '</span>' +
      '<span class="' + (victim.team === 0 ? 'ka' : 'kb') + '">' + victim.def.ar + (victim.isPlayer ? ' (أنت)' : '') + '</span>' +
      (head ? '<span class="hs">رأس</span>' : '');
    feed.appendChild(row);
    while (feed.children.length > 5) feed.removeChild(feed.firstChild);
    setTimeout(function () { if (row.parentNode) row.parentNode.removeChild(row); }, 5000);
  }

  // =====================================================================
  //  تحديث اللاعب
  // =====================================================================
  var input = {
    keys: {}, joyX: 0, joyY: 0, joyId: null, lookId: null, lookX: 0, lookY: 0,
    fireHeld: false, fireEdge: false, adsHeld: false, jumpEdge: false, jumpHeld: false, locked: false,
    actHeld: false, sprintHeld: false, crouchHeld: false, btnSprint: false, btnCrouch: false,
    testMoveX: 0, testMoveZ: 0, testSprint: false, testCrouch: false
  };

  function updatePlayer(dt) {
    var p = G.player;
    if (!p) return;
    // رجوع الوميض
    if (flashT > 0) { flashT -= dt; if (flashT <= 0 && flashMesh) flashMesh.visible = false; }
    if (p.hitT > 0) { p.hitT -= dt; if (p.hitT <= 0) $('hitmarker').style.opacity = 0; }
    if (p.blindT > 0) p.blindT = Math.max(0, p.blindT - dt);
    if (G.shakeT > 0) { G.shakeT -= dt; if (G.shakeT <= 0) G.shakeMag = 0; }

    if (!p.alive) { updateSpectate(dt); hideActBtn(); return; }

    // حركة: كيبورد + عصا
    var mx = 0, mz = 0;
    if (input.keys['KeyW'] || input.keys['ArrowUp']) mz += 1;
    if (input.keys['KeyS'] || input.keys['ArrowDown']) mz -= 1;
    if (input.keys['KeyD'] || input.keys['ArrowRight']) mx += 1;
    if (input.keys['KeyA'] || input.keys['ArrowLeft']) mx -= 1;
    mx += input.joyX; mz += -input.joyY;
    var ml = Math.sqrt(mx * mx + mz * mz);
    if (ml > 1) { mx /= ml; mz /= ml; ml = 1; }
    p.moving = ml > 0.12;

    // تصويب (ADS)
    p.adsHeld = input.adsHeld;
    var adsT = p.adsHeld && p.reloading <= 0 ? 1 : 0;
    p.ads = lerp(p.ads, adsT, 1 - Math.exp(-12 * dt));

    // v0.5: كونترولر اللاعب (CharCtl) — تسارع/تباطؤ/قفز/سبرنت/انحناء/درج ومنحدرات
    if (!p.ctl) p.ctl = CharCtl.create(world, { run: BASE_SPEED * p.mods.speed, sprint: 6.2 * p.mods.speed, walk: 2.2, crouchSpeed: 1.9 });
    var fwdX = -Math.sin(p.yaw), fwdZ = -Math.cos(p.yaw);
    var rgtX = Math.cos(p.yaw), rgtZ = -Math.sin(p.yaw);
    var wwx = fwdX * mz + rgtX * mx, wwz = fwdZ * mz + rgtZ * mx;
    var wmag = Math.min(1, ml);
    var tmx = input.testMoveX || 0, tmz = input.testMoveZ || 0;
    if (tmx || tmz) { wwx = fwdX * tmz + rgtX * tmx; wwz = fwdZ * tmz + rgtZ * tmx; wmag = Math.min(1, Math.sqrt(tmx * tmx + tmz * tmz)); }
    var sprintOn = input.sprintHeld || input.btnSprint || input.testSprint || input.keys['ShiftLeft'] || input.keys['ShiftRight'];
    var crouchOn = input.crouchHeld || input.btnCrouch || input.testCrouch || input.keys['KeyC'] || input.keys['ControlLeft'];
    var jEdge = input.jumpEdge; input.jumpEdge = false;
    var ctl = p.ctl, wasGrounded = ctl.grounded;
    ctl.cfg.run = BASE_SPEED * p.mods.speed; ctl.cfg.sprint = 6.2 * p.mods.speed; ctl.cfg.walk = 2.2;
    ctl.update(dt, { mx: wwx, mz: wwz, mag: wmag, sprint: sprintOn && p.ads < 0.5, crouch: crouchOn, jump: jEdge, jumpHeld: !!input.jumpHeld, jumpMul: p.mods.jumpMul, speedMul: (p.ads > 0.5 ? 0.62 : 1) });
    if (jEdge && ctl.vy > 5 && window.Sfx) Sfx.jump();
    p.pos.x = ctl.x; p.pos.y = ctl.y; p.pos.z = ctl.z;
    p.vx = ctl.vx; p.vz = ctl.vz; p.vy = ctl.vy;
    p.grounded = ctl.grounded; p.crouching = ctl.crouching;
    p.moveFrac = clamp(ctl.speed / Math.max(0.1, BASE_SPEED * p.mods.speed), 0, 1.25);
    if (!wasGrounded && ctl.grounded && ctl.landImpact > 0.35) {
      p.landDip = Math.min(0.24, 0.05 + ctl.landImpact * 0.02);
      if (window.Sfx) Sfx.land();
    }
    var speedNow = ctl.speed;
    if (p.grounded && p.moveFrac > 0.12) {
      p.bobT += dt * (4.4 + speedNow * 1.4);
      p.stepT += dt * speedNow;
      if (p.stepT > 2.2) { p.stepT = 0; if (window.Sfx) Sfx.step(); }
    }
    p.landDip = lerp(p.landDip || 0, 0, 1 - Math.exp(-9 * dt));
    if (p.viewY === undefined || Math.abs(p.viewY - p.pos.y) > 1.2) p.viewY = p.pos.y;
    p.viewY = lerp(p.viewY, p.pos.y, 1 - Math.exp(-(p.grounded ? 22 : 60) * dt));
    var tiltTarget = -mx * 0.024 * p.moveFrac * (p.grounded ? 1 : 0.4);
    p.tilt = lerp(p.tilt || 0, tiltTarget, 1 - Math.exp(-9 * dt));

    // أسلحة
    if (p.fireCD > 0) p.fireCD -= dt;
    if (p.swapT > 0) p.swapT -= dt;
    if (p.reloading > 0) {
      p.reloading -= dt;
      $('reloadFill').style.width = (100 * (1 - p.reloading / p.reloadTotal)) + '%';
      if (p.reloading <= 0) { p.reloading = 0; finishReload(); $('reloadFill').style.width = '0%'; }
    }
    p.bloom = Math.max(0, p.bloom - dt * (2.4 + p.bloom * 1.2));
    if (p.recoilP > 0) {
      var rec = Math.min(p.recoilP, dt * (p.recoilP * 7 + 0.25));
      p.pitch = clamp(p.pitch - rec, -1.5, 1.5);
      p.recoilP -= rec;
    }
    var w = WEAPONS[p.weapons[p.cur]];
    // v0.2: زرع/فك القنبلة (يعطّل الإطلاق وهو عم يزرع)
    var acting = updatePlayerAct(dt);
    var wantFire = (input.fireHeld || false) && !acting;
    if (input.fireEdge && !w.auto) { wantFire = true; }
    if (input.fireEdge && w.melee) wantFire = true;
    if (wantFire && !acting && p.fireCD <= 0 && p.reloading <= 0 && p.swapT <= 0) {
      if (w.auto) playerFire();
      else if (input.fireEdge) playerFire();
    }
    input.fireEdge = false;

    p.gunKick = lerp(p.gunKick, 0, 1 - Math.exp(-11 * dt));
    p.gunRot = lerp(p.gunRot, 0, 1 - Math.exp(-9 * dt));

    updateCameraFromPlayer(dt, 0, false);
    updateViewModel(dt);
    updateHpHud();
  }

  // v0.2: زرع/فك القنبلة للاعب
  var actShownKey = '';
  function updatePlayerAct(dt) {
    var p = G.player, b = G.bomb;
    var plantable = G.mode === 'bomb' && b && b.state === 'carried' && b.carrier === p && p.alive && p.grounded && !!world.siteAt(p.pos.x, p.pos.z);
    var defusable = G.mode === 'bomb' && b && b.state === 'planted' && p.alive && p.team !== G.attackerTeam && distXZ(p.pos.x, p.pos.z, b.pos.x, b.pos.z) < 3.2;
    var key = plantable ? 'plant' : (defusable ? 'defuse' : '');
    if (!key) {
      G.act.t = 0; G.act.kind = null; input.actHeld = false;
      if (actShownKey) { actShownKey = ''; hideActBtn(); }
      return false;
    }
    var need = key === 'plant' ? PLANT_TIME : DEFUSE_TIME;
    if (actShownKey !== key) {
      actShownKey = key;
      showActBtn(key, key === 'plant' ? 'زرع القنبلة' : 'فكّ القنبلة', key === 'plant' ? 'استمر بالضغط — ‎' + arNum(PLANT_TIME) + 'ث' : 'استمر بالضغط — ‎' + arNum(DEFUSE_TIME) + 'ث');
    }
    if (input.actHeld && p.reloading <= 0) {
      G.act.kind = key;
      G.act.t += dt;
      G.act.tick = (G.act.tick || 0) + dt;
      if (G.act.tick > 0.28) { G.act.tick = 0; if (window.Sfx) (key === 'plant' ? Sfx.plantTick() : Sfx.defuseTick()); }
      $('actFill').style.width = clamp(G.act.t / need * 100, 0, 100) + '%';
      if (G.act.t >= need) {
        G.act.t = 0; input.actHeld = false; G.act.kind = null; actShownKey = ''; hideActBtn();
        if (key === 'plant') finishPlant(p); else finishDefuse(p);
      }
      return true;
    } else {
      G.act.t = Math.max(0, G.act.t - dt * 2.5);
      $('actFill').style.width = clamp(G.act.t / need * 100, 0, 100) + '%';
      return false;
    }
  }

  function throwPlayerNade(type) {
    var p = G.player;
    if (!p || !p.alive || G.phase !== 'live' || !GRENADES[type]) return false;
    if (!p.nades[type] || p.nades[type] <= 0) { if (window.Sfx) Sfx.denied(); toast('ما عندك ' + GRENADES[type].ar); return false; }
    p.nades[type]--;
    var dir = new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)).normalize();
    var ox = p.pos.x + dir.x * 0.45, oy = p.pos.y + EYE - 0.05, oz = p.pos.z + dir.z * 0.45;
    throwGrenade(p, type, ox, oy, oz, dir.x, dir.y + 0.06, dir.z, GRENADES[type].throwV);
    p.gunKick = Math.min(1.4, p.gunKick + 0.5); p.gunRot = Math.min(1.2, p.gunRot + 0.4);
    updateNadeHud();
    return true;
  }

  function updateCameraFromPlayer(dt, pad, snap) {
    var p = G.player;
    var w = WEAPONS[p.weapons[p.cur]] || WEAPONS.pistol;
    var zoom = w.zoom || 1;
    var targetFov = FOV / lerp(1, zoom, p.ads);
    if (snap) camera.fov = targetFov; else camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-14 * dt));
    camera.updateProjectionMatrix();
    var mv = p.moveFrac === undefined ? (p.moving && p.grounded ? 1 : 0) : p.moveFrac;
    var bob = p.grounded ? Math.sin(p.bobT) * 0.026 * clamp(mv, 0, 1) : 0;
    var bobSide = p.grounded ? Math.cos(p.bobT * 0.5) * 0.014 * clamp(mv, 0, 1) : 0;
    var baseY = (p.viewY !== undefined ? p.viewY : p.pos.y) + (p.crouching ? 1.12 : EYE) - (p.landDip || 0) + bob;
    camera.position.set(p.pos.x, baseY, p.pos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(p.pitch, p.yaw, p.tilt || 0);
    if (G.shakeT > 0 && G.shakeMag > 0) {
      var sh = G.shakeMag;
      camera.position.x += (Math.random() - 0.5) * 0.10 * sh;
      camera.position.y += (Math.random() - 0.5) * 0.10 * sh;
      camera.rotation.z += (Math.random() - 0.5) * 0.045 * sh;
    }
    // سكوب
    var scoped = !!(w.scope && p.ads > 0.8);
    if (scoped !== p.scoped) {
      p.scoped = scoped;
      $('scope').style.display = scoped ? 'block' : 'none';
      $('crosshair').style.display = scoped ? 'none' : 'block';
      if (rigGroup) rigGroup.visible = !scoped;
    }
    if (p.scoped) $('scope').className = '';
  }

  function updateViewModel(dt) {
    var p = G.player;
    var wid = p.weapons[p.cur];
    var g = gunGroups[wid], meta = gunMeta[wid];
    if (!g || !meta) return;
    p.swapVisT = (p.swapVisT || 0);
    // bob
    var bobS = p.moving && p.grounded ? 1 : 0;
    var bx = Math.sin(p.bobT * 0.5) * 0.012 * bobS;
    var by = Math.abs(Math.cos(p.bobT * 0.5)) * 0.012 * bobS;
    var ads = p.ads;
    var tx = lerp(meta.base[0], 0.0, ads * 0.85) + bx;
    var ty = lerp(meta.base[1], -0.13, ads * 0.85) - by;
    var tz = meta.base[2] + 0.08 * ads + p.gunKick * 0.07;
    var rx = p.gunRot * 0.08;
    var rz = 0;
    // تعبئة
    if (p.reloading > 0) {
      var k = 1 - p.reloading / p.reloadTotal;
      var dip = Math.sin(Math.PI * clamp(k, 0, 1));
      ty -= dip * 0.2; rx -= dip * 0.5; rz += dip * 0.35; tz -= dip * 0.05;
    }
    if (p.swapT > 0) {
      var ks = 1 - p.swapT / p.swapTotal;
      var sd = Math.sin(Math.PI * clamp(ks, 0, 1));
      ty -= sd * 0.24;
    }
    g.position.set(tx, ty, tz);
    g.rotation.set(rx, 0, rz);
    // كيك الفوهة يتبع
    if (flashMesh && flashMesh.visible) {
      flashMesh.position.set(g.position.x + meta.muzzle.x, g.position.y + meta.muzzle.y, g.position.z + meta.muzzle.z);
    }
    // مؤشر النشر على الكروسهير
    var w = WEAPONS[wid];
    var spreadDeg = (w.spread * p.mods.spreadMul) * (1 - 0.72 * p.ads) + w.moveSpread * (p.moving ? 1 : 0) + p.bloom + (p.grounded ? 0 : 2.2);
    var gap = clamp(4 + spreadDeg * 3.4 + p.gunKick * 4, 4, 34);
    $('crosshair').style.setProperty('--gap', gap.toFixed(1) + 'px');
  }

  function updateSpectate(dt) {
    // تابع زميل حي
    var mate = null;
    for (var i = 0; i < G.fighters.length; i++) {
      var f = G.fighters[i];
      if (f.team === 0 && f.alive && !f.isPlayer) { mate = f; break; }
    }
    if (mate) {
      var fwdx = Math.sin(mate.yaw), fwdz = Math.cos(mate.yaw);
      var cx = mate.pos.x - fwdx * 3.6, cz = mate.pos.z - fwdz * 3.6;
      var cy = mate.pos.y + 2.15;
      camera.position.lerp(new THREE.Vector3(cx, cy, cz), 1 - Math.exp(-6 * dt));
      camera.lookAt(mate.pos.x + fwdx * 3, mate.pos.y + 1.3, mate.pos.z + fwdz * 3);
      $('respSub').textContent = 'تشاهد ' + mate.def.ar + '…';
    } else {
      camera.rotation.y += dt * 0.25;
      $('respSub').textContent = 'نهاية الجولة…';
    }
  }

  var lastHpHtml = '';
  function updateHpHud() {
    var p = G.player;
    var v = Math.max(0, Math.round(p.hp));
    var key = v + '|' + p.def.ar + '|' + Math.round(p.armor);
    if (key === lastHpHtml) return;
    lastHpHtml = key;
    $('hpLabel').textContent = p.def.ar + ' • ' + arNum(v) + (p.armor > 0 ? ' • درع ' + arNum(Math.round(p.armor)) : '');
    $('hpFill').style.width = clamp(v / p.maxHp * 100, 0, 100) + '%';
    $('hpBar').classList.toggle('low', v < 35);
  }

  function updateWeaponHud() {
    var p = G.player;
    if (!p) return;
    var w = WEAPONS[p.weapons[p.cur]];
    $('wName').textContent = w.ar + ' — ' + w.code;
    if (w.melee) { $('ammoCur').textContent = '∞'; $('ammoRes').textContent = ''; }
    else { var am = p.ammo[w.id]; $('ammoCur').textContent = arNum(am.mag); $('ammoRes').textContent = '/' + arNum(am.reserve); }
    $('ammoCur').style.color = (!w.melee && p.ammo[w.id].mag <= Math.max(1, Math.ceil(w.mag * 0.2))) ? '#ff6a5a' : '';
  }

  function updateScoreHud() {
    $('scoreA').textContent = arNum(G.scores[0]);
    $('scoreB').textContent = arNum(G.scores[1]);
    $('roundLbl').textContent = 'الجولة ' + arNum(G.round) + ' • أول فريق لـ' + arNum(FIRST_TO);
  }

  // v0.2: جدول اللاعبين (Tab / زر)
  function toggleBoard(force) {
    if (G.screen !== 'match') return;
    G.boardOpen = (force !== undefined) ? !!force : !G.boardOpen;
    var el = $('board');
    el.classList.toggle('show', G.boardOpen);
    if (!G.boardOpen) return;
    var rows = '';
    [0, 1].forEach(function (tm) {
      G.fighters.filter(function (f) { return f.team === tm; }).forEach(function (f) {
        rows += '<tr class="t' + tm + '"><td>' + f.def.ar + (f.isPlayer ? ' (أنت)' : '') + '</td><td>' + arNum(f.kills || 0) + '</td><td>' + arNum(f.deaths || 0) + '</td><td>' + arNum(Math.round(f.money || 0)) + '$</td><td>' + (f.alive ? 'حي' : 'ميت') + '</td></tr>';
      });
    });
    $('boardTbl').innerHTML = '<tr><th>اللاعب</th><th>قتل</th><th>موت</th><th>مصاري</th><th>الحالة</th></tr>' + rows;
  }

  // =====================================================================
  //  البوتات
  // =====================================================================
  function botEye(b) { return { x: b.pos.x, y: b.pos.y + 1.5 * b.scale, z: b.pos.z }; }

  function pickBotTarget(b) {
    var eye = botEye(b);
    var best = null, bestD = 1e9;
    for (var i = 0; i < G.fighters.length; i++) {
      var f = G.fighters[i];
      if (!f.alive || f.team === b.team) continue;
      var d = distXZ(b.pos.x, b.pos.z, f.pos.x, f.pos.z);
      if (d > 55) continue;
      if (!world.losClear(eye.x, eye.y, eye.z, f.pos.x, f.pos.y + 1.15 * (f.isPlayer ? 1 : f.scale), f.pos.z)) continue;
      var sc = d * (f.isPlayer ? 0.92 : 1.0);
      if (sc < bestD) { bestD = sc; best = f; }
    }
    return best;
  }

  function botFire(b, target) {
    var w = WEAPONS[b.weaponId];
    var D = DIFFS[G.difficulty] || DIFFS.medium;
    if (b.mag <= 0) { if (b.reserve > 0) { b.reloadTotal = w.reload * D.reloadMul; b.reloadT = w.reload * D.reloadMul; } else { b.mag = w.mag; b.reserve = Math.round((w.reserve || 0) * 0.5); } return; }
    b.mag--;
    b.fireCD = 60 / w.rpm * (w.auto ? 1 : 1.25) * (2 - D.burstMul);
    b.attackT = 0.22;
    if (b.flashMesh) { b.flashMesh.visible = true; b.flashMesh.rotation.z = Math.random() * 6.28; b.flashT = 0.05; }
    var eye = botEye(b);
    var ty = target.pos.y + 1.1 * (target.isPlayer ? 1 : target.scale);
    var dx = target.pos.x - eye.x, dy = ty - eye.y, dz = target.pos.z - eye.z;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= len; dy /= len; dz /= len;
    var blindMul = b.blindT > 0 ? 3.2 : 1;
    var errRad = (0.055 + len * 0.0013 + (b.moving ? 0.02 : 0)) * (w.id === 'sniper' ? 0.6 : 1) * (b.mods.spreadMul || 1) * D.err * blindMul;
    var pellets = w.pellets || 1;
    for (var i = 0; i < pellets; i++) {
      var ex = (Math.random() - 0.5) * 2 * errRad, ey = (Math.random() - 0.5) * 2 * errRad * 0.7, ez = (Math.random() - 0.5) * 2 * errRad;
      var ddx = dx + ex, ddy = dy + ey, ddz = dz + ez;
      var l2 = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz); ddx /= l2; ddy /= l2; ddz /= l2;
      var res = hitscan(eye.x, eye.y, eye.z, ddx, ddy, ddz, w.range, b.team, b);
      spawnTracer(eye.x + ddx * 0.5, eye.y - 0.15, eye.z + ddz * 0.5, res.point.x, res.point.y, res.point.z, b.team === 0 ? 0x8fd0ff : 0xff8a7f);
      if (res.fighter) {
        var dmg = Math.max(1, Math.round(w.dmg * falloffMul(w, res.t) * (res.head ? w.headMul : 1) * D.dmg));
        damageFighter(res.fighter, dmg, b, res.head, w.id);
      }
    }
    var dp = distXZ(eye.x, eye.z, G.player.pos.x, G.player.pos.z);
    if (window.Sfx && dp < 26) Sfx.shot(w.sfx, true);
  }

  // بوت يرمي قنبلة يدوية على هدفه
  function botThrowNade(b, target, type) {
    if (!b.nades[type] || b.nades[type] <= 0) return false;
    b.nades[type]--;
    var eye = botEye(b);
    var dx = target.pos.x - b.pos.x, dz = target.pos.z - b.pos.z;
    var d = Math.sqrt(dx * dx + dz * dz) || 1;
    dx /= d; dz /= d;
    // قوس: سرعة ثابتة + زاوية حسب المسافة
    var gd = GRENADES[type];
    var speed = clamp(4 + d * 0.55, 6.5, 14);
    var ox = b.pos.x + dx * 0.4, oy = b.pos.y + 1.45, oz = b.pos.z + dz * 0.4;
    throwGrenade(b, type, ox, oy, oz, dx, 0.35 + d * 0.02, dz, speed);
    b.attackT = 0.3;
    return true;
  }

  function updateBot(b, dt) {
    var wrap = b.wrap;
    var D = DIFFS[G.difficulty] || DIFFS.medium;
    if (!b.alive) {
      b.deadT += dt;
      if (wrap && !b.fellByAnim) {
        var k = clamp(b.deadT * 2.6, 0, 1);
        wrap.rotation.x = -k * 1.42;
        wrap.position.set(b.pos.x, b.pos.y + 0.05 * k, b.pos.z);
      }
      if (b.anim && b.fellByAnim) b.anim.updateOnly(dt);
      else if (b.mixer && b.fellByAnim) { b.mixer.update(dt); }
      return;
    }
    if (b.blindT > 0) b.blindT = Math.max(0, b.blindT - dt);
    if (b.reloadT > 0) {
      b.reloadT -= dt;
      if (b.reloadT <= 0) { var need = WEAPONS[b.weaponId].mag - b.mag; var take = Math.min(need, b.reserve); b.mag += take; b.reserve -= take; }
    }
    if (b.fireCD > 0) b.fireCD -= dt;
    if (b.burstPause > 0) b.burstPause -= dt;
    if (b.attackT > 0) b.attackT -= dt;
    if (b.reactT > 0) b.reactT -= dt;
    if (b.flashMesh && b.attackT <= 0) { if (b.flashT > 0) { b.flashT -= dt; if (b.flashT <= 0) b.flashMesh.visible = false; } else b.flashMesh.visible = false; }
    if (b.nadeCD > 0) b.nadeCD -= dt;

    // تفكير
    b.thinkT -= dt;
    if (b.thinkT <= 0) {
      b.thinkT = (0.22 + Math.random() * 0.12) / D.think;
      var prev = b.target;
      b.target = (b.blindT > 0.6) ? null : pickBotTarget(b);
      if (b.target && !prev) b.reactT = rand(D.reactMin, D.reactMax);
    }

    var w = WEAPONS[b.weaponId];
    var wantDist = w.id === 'shotgun' ? 4 : (w.id === 'smg' ? 7 : (w.id === 'sniper' ? 20 : (w.id === 'pistol' ? 8 : 12)));
    var mvx = 0, mvz = 0, moving = false;
    var t = b.target;
    var bomb = G.bomb;
    var isAttacker = b.team === G.attackerTeam;
    var objective = null; // {x,z,kind}

    // ---------- v0.2: مهمة القنبلة ----------
    if (G.mode === 'bomb' && bomb) {
      if (bomb.state === 'carried' && bomb.carrier === b) {
        if (!b.bombSite) b.bombSite = Math.random() < 0.5 ? 'A' : 'B';
        var site = world.sites[b.bombSite];
        var sdx = site.x - b.pos.x, sdz = site.z - b.pos.z;
        var sd = Math.sqrt(sdx * sdx + sdz * sdz);
        if (sd <= site.r * 0.72) {
          // زرع: قف وازرع (إلا إذا في عدو قريب جداً)
          var danger = t && distXZ(b.pos.x, b.pos.z, t.pos.x, t.pos.z) < 3.5;
          if (!danger) {
            b.plantT += dt;
            b.yaw += clamp(angDiff(Math.atan2(sdx || 0.001, sdz || 0.001), b.yaw), -5 * dt, 5 * dt);
            if (b.plantT > 0.6 && Math.floor(b.plantT * 3) !== Math.floor((b.plantT - dt) * 3)) { if (window.Sfx) Sfx.plantTick(); }
            if (b.plantT >= PLANT_TIME) { b.plantT = 0; finishPlant(b); }
            objective = { hold: true };
          } else b.plantT = 0;
        } else if (!t) {
          objective = { x: site.x, z: site.z, kind: 'plant' };
        } else if (sd > 7) {
          objective = { x: site.x, z: site.z, kind: 'plant' };
        }
      } else if (bomb.state === 'dropped' && isAttacker) {
        objective = { x: bomb.pos.x, z: bomb.pos.z, kind: 'pickup' };
      } else if (bomb.state === 'planted' && !isAttacker) {
        // المدافعون: الأقرب يفكّ
        var nearestDef = null, nd = 1e9;
        G.fighters.forEach(function (f) {
          if (!f.alive || f.team === G.attackerTeam) return;
          var dd = distXZ(f.pos.x, f.pos.z, bomb.pos.x, bomb.pos.z);
          if (dd < nd) { nd = dd; nearestDef = f; }
        });
        if (nearestDef === b) {
          var bdx = bomb.pos.x - b.pos.x, bdz = bomb.pos.z - b.pos.z;
          var bd = Math.sqrt(bdx * bdx + bdz * bdz);
          if (bd < 1.9) {
            if (!t || distXZ(b.pos.x, b.pos.z, t.pos.x, t.pos.z) > 4.5) {
              b.defuseT += dt;
              if (Math.floor(b.defuseT * 3) !== Math.floor((b.defuseT - dt) * 3)) { if (window.Sfx) Sfx.defuseTick(); }
              if (b.defuseT >= DEFUSE_TIME) { b.defuseT = 0; finishDefuse(b); return; }
              objective = { hold: true };
            } else b.defuseT = 0;
          } else objective = { x: bomb.pos.x, z: bomb.pos.z, kind: 'defuse' };
        }
      }
    }

    // ---------- الهدف/التجوّل ----------
    if (t) {
      var dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z;
      var d = Math.sqrt(dx * dx + dz * dz) || 1;
      var nx = dx / d, nz = dz / d;
      var wantYaw = Math.atan2(dx, dz);
      var dyaw = angDiff(wantYaw, b.yaw);
      b.yaw += clamp(dyaw, -5.5 * dt, 5.5 * dt);
      b.strafeT -= dt;
      if (b.strafeT <= 0) { b.strafeT = rand(1.0, 2.2) / D.think; b.strafeDir = Math.random() < 0.5 ? 1 : -1; }
      if (objective && objective.hold) {
        // ثابت (زرع أو فك)
      } else if (objective && objective.x !== undefined) {
        var ox = objective.x - b.pos.x, oz = objective.z - b.pos.z;
        var od = Math.sqrt(ox * ox + oz * oz) || 1;
        mvx = ox / od; mvz = oz / od; moving = true;
        b.yaw += clamp(angDiff(Math.atan2(ox, oz), b.yaw), -4.5 * dt, 4.5 * dt);
        b.plantT = 0; b.defuseT = 0;
      } else {
        var adv = 0;
        if (d > wantDist + 2.5) adv = 1;
        else if (d < wantDist * 0.55) adv = -1;
        var strafe = 0.85;
        mvx = nx * adv + (-nz) * b.strafeDir * strafe;
        mvz = nz * adv + (nx) * b.strafeDir * strafe;
        var ml = Math.sqrt(mvx * mvx + mvz * mvz);
        if (ml > 0.05) { mvx /= ml; mvz /= ml; moving = true; }
      }
      // إطلاق
      if (b.reactT <= 0 && b.reloadT <= 0 && b.burstPause <= 0 && b.fireCD <= 0 && Math.abs(dyaw) < 0.35 && d < w.range) {
        if (b.mag <= 0) {
          if (b.reserve > 0) { b.reloadTotal = w.reload * D.reloadMul; b.reloadT = w.reload * D.reloadMul; }
          else { b.mag = w.mag; b.reserve = Math.round((w.reserve || 0) * 0.5); }
        } else {
          botFire(b, t);
          b.burstLeft--;
          if (b.burstLeft <= 0) {
            b.burstLeft = w.auto ? Math.max(2, Math.round((3 + Math.floor(Math.random() * 4)) * D.burstMul)) : 1;
            b.burstPause = rand(0.35, 0.95) / D.burstMul;
          }
        }
      }
      // قنبلة يدوية: على مسافة متوسطة كل فترة
      if (b.nades.he > 0 && b.nadeCD <= 0 && d > 7 && d < 20 && b.blindT <= 0 && Math.random() < 0.5) {
        if (botThrowNade(b, t, 'he')) b.nadeCD = rand(9, 16);
        else b.nadeCD = 6;
      }
    } else if (objective && objective.hold) {
      // يكمل الزرع/الفك بدون هدف
    } else if (objective && objective.x !== undefined) {
      var qx = objective.x - b.pos.x, qz = objective.z - b.pos.z;
      var qd = Math.sqrt(qx * qx + qz * qz);
      if (qd < 0.9 && objective.kind === 'pickup') {
        // التقاط ي处理的 updateBomb
        b.yaw += dt * 0.5;
      } else if (qd > 0.5) {
        mvx = qx / qd; mvz = qz / qd; moving = true;
        b.yaw += clamp(angDiff(Math.atan2(mvx, mvz), b.yaw), -4.8 * dt, 4.8 * dt);
      }
      if (b.reloadT <= 0 && b.mag < w.mag * 0.5 && b.reserve > 0) { b.reloadTotal = w.reload * D.reloadMul; b.reloadT = w.reload * D.reloadMul; }
      b.plantT = 0; b.defuseT = 0;
    } else {
      // تجوّل
      b.navT -= dt;
      if (b.navIdx < 0 || b.navT <= 0) {
        b.navIdx = Math.floor(Math.random() * world.nav.length);
        b.navT = rand(7, 13);
        b.stuckT = 0;
      }
      var np = world.nav[b.navIdx];
      var vx = np.x - b.pos.x, vz = np.z - b.pos.z;
      var vd = Math.sqrt(vx * vx + vz * vz);
      if (vd < 1.2) { b.navT = 0; } else {
        mvx = vx / vd; mvz = vz / vd; moving = true;
        var wy = Math.atan2(mvx, mvz);
        b.yaw += clamp(angDiff(wy, b.yaw), -4.5 * dt, 4.5 * dt);
      }
      b.stuckT += dt;
      if (b.stuckT > 0.9) {
        var moved = distXZ(b.pos.x, b.pos.z, b.lastX, b.lastZ);
        if (moved < 0.35) { b.navT = 0; b.stuckT = 0; b.strafeDir = -b.strafeDir; }
        else { b.lastX = b.pos.x; b.lastZ = b.pos.z; b.stuckT = 0; }
      }
      if (b.reloadT <= 0 && b.mag < w.mag * 0.4 && b.reserve > 0) { b.reloadTotal = w.reload * D.reloadMul; b.reloadT = w.reload * D.reloadMul; }
      b.plantT = 0; b.defuseT = 0;
    }
    // v0.5: كونترولر البوت (CharCtl) — نفس فيزيكيات اللاعب (تسارع/تبادل/درج/منحدرات/تصادم)
    var wantMove = moving && (!!mvx || !!mvz);
    b.moving = wantMove;
    if (!b.ctl) b.ctl = CharCtl.create(world, { run: 3.7 * b.def.speed, sprint: 5.0 * b.def.speed, walk: 1.9 * b.def.speed, crouchSpeed: 1.5 });
    b.ctl.cfg.run = 3.7 * b.def.speed * D.speed;
    b.ctl.cfg.sprint = 5.0 * b.def.speed * D.speed;
    b.ctl.cfg.walk = 1.9 * b.def.speed * D.speed;
    b.ctl.update(dt, { mx: wantMove ? mvx : 0, mz: wantMove ? mvz : 0, mag: wantMove ? 1 : 0, sprint: false, crouch: false });
    b.pos.x = b.ctl.x; b.pos.y = b.ctl.y; b.pos.z = b.ctl.z;
    b.vx = b.ctl.vx; b.vz = b.ctl.vz;
    b.moveFrac = clamp(b.ctl.speed / Math.max(0.1, 3.7 * b.def.speed * D.speed), 0, 1.1);

    // ---------- تحديث الموديل (LOD للبعيد) ----------
    var pdx = b.pos.x - G.player.pos.x, pdz = b.pos.z - G.player.pos.z;
    var pd2 = pdx * pdx + pdz * pdz;
    if (wrap) {
      wrap.position.set(b.pos.x, b.pos.y, b.pos.z);
      wrap.rotation.y = (b.baseYaw || 0) + b.yaw;
      var far = pd2 > 26 * 26;
      var veryFar = pd2 > 40 * 40;
      if (b.anim) {
        // v0.5: اختيار حالة الأنيميشن حسب السرعة / الهواء / الإطلاق / الـstrafe
        var stName = 'idle';
        var bSpd = b.ctl ? b.ctl.speed : 0;
        if (b.attackT > 0) stName = 'shoot';
        else if (b.ctl && !b.ctl.grounded) stName = (b.ctl.vy > 0.4 ? 'jump' : 'fall');
        else if (bSpd > 0.22) {
          var fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
          var rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw);
          var fdot = b.vx * fx + b.vz * fz;
          var rdot = b.vx * rx + b.vz * rz;
          if (Math.abs(rdot) > Math.abs(fdot) * 1.15 && b.anim.has(rdot > 0 ? 'strafeR' : 'strafeL')) stName = rdot > 0 ? 'strafeR' : 'strafeL';
          else if (fdot < -0.2) stName = 'back';
          else if (bSpd > 4.7) stName = 'sprint';
          else if (bSpd > 2.5) stName = 'run';
          else stName = 'walk';
        }
        if (b.ctl && b.ctl.crouching) stName = (bSpd > 0.22 ? 'crouchWalk' : 'crouch');
        var lodDiv = veryFar ? 3 : (far ? 2 : 1);
        b.lod = (b.lod + 1) % lodDiv;
        if (b.lod === 0) b.anim.set(stName, bSpd, dt * lodDiv);
        else b.anim.updateOnly(dt);
        b.curAct = b.anim.current;
      } else if (b.mixer) {
        if (b.attackT > 0 && b.animMap.attack) setBotAction(b, 'attack');
        else if (b.moving) setBotAction(b, b.animMap.run ? 'run' : (b.animMap.walk ? 'walk' : 'idle'));
        else setBotAction(b, 'idle');
        b.mixer.update(dt);
      }
      // حركة برمجية إذا ما في كليب مشي
      if (!b.anim && !b.animMap.run && !b.animMap.walk && b.moving) {
        b.walkT = (b.walkT || 0) + dt * 11;
        wrap.position.y = b.pos.y + Math.abs(Math.sin(b.walkT)) * 0.06;
      }
      // السلاح باليد: كيك عند الإطلاق
      if (b.gunGroup) {
        var gz = b.gunGroup.userData.baseZ || 0.3;
        b.gunGroup.position.z = gz - (b.attackT > 0 ? b.attackT * 0.25 : 0);
        b.gunGroup.position.y = 1.12 + (b.moving ? Math.sin((b.walkT || performance.now() * 0.008) * 1.3) * 0.02 : 0);
      }
    }
    if (b.hpSprite) {
      b.hpSprite.visible = b.alive && pd2 < 34 * 34;
      b.hpSprite.position.set(b.pos.x, b.pos.y + 2.15 * b.scale, b.pos.z);
    }
  }

  // =====================================================================
  //  الحلقة الرئيسية
  // =====================================================================
  function updateMatch(dt) {
    if (G.paused) { renderer.render(scene, camera); return; }
    // v0.2: مرحلة الشراء
    if (G.phase === 'buy') {
      G.buyT -= dt;
      var secPrev = Math.ceil(G.buyT + dt), secCur = Math.ceil(G.buyT);
      if (secPrev !== secCur) { refreshShopUI(); if (G.buyT <= 3 && G.buyT > 0 && window.Sfx) Sfx.beep(false); }
      G.fighters.forEach(function (f) {
        if (!f.isPlayer && f.wrap) {
          f.wrap.position.set(f.pos.x, f.pos.y, f.pos.z);
          if (f.mixer) f.mixer.update(dt);
        }
      });
      if (G.player && G.player.alive) updateCameraFromPlayer(dt, 0, false);
      updateFx(dt);
      if (G.buyT <= 0) endBuy();
      renderer.render(scene, camera);
      return;
    }
    if (G.phase === 'countdown') {
      var prev = Math.ceil(G.cdT);
      G.cdT -= dt;
      var cur = Math.ceil(G.cdT);
      if (cur !== prev && cur > 0) { $('cdNum').textContent = arNum(cur); if (window.Sfx) Sfx.beep(false); }
      // خلّ اللاعب يمسك سلاحه ويشوف
      if (G.player.alive) { updateCameraFromPlayer(dt, 0, false); updateViewModel(dt); }
      G.fighters.forEach(function (f) { if (!f.isPlayer && f.wrap) { f.wrap.position.set(f.pos.x, f.pos.y, f.pos.z); if (f.mixer) f.mixer.update(dt); } });
      if (G.cdT <= 0) {
        G.phase = 'live';
        $('countdown').style.display = 'none';
        $('hintBar').style.display = 'none';
        if (window.Sfx) Sfx.roundStart();
      }
      renderer.render(scene, camera);
      return;
    }
    if (G.phase === 'live') {
      G.timeLeft -= dt; G.matchTime += dt;
      $('timer').textContent = fmtTime(G.timeLeft);
      if (G.timeLeft <= 0) {
        if (G.mode === 'bomb') {
          if (G.bomb && G.bomb.state === 'planted') { /* القنبلة الموقوتة تقرر */ }
          else endRound(1 - G.attackerTeam, 'time');
        } else {
          var aliveA = 0, aliveB = 0, hpA = 0, hpB = 0;
          G.fighters.forEach(function (f) { if (f.alive) { if (f.team === 0) aliveA++; else aliveB++; } if (f.team === 0) hpA += f.hp; else hpB += f.hp; });
          var winner = aliveA !== aliveB ? (aliveA > aliveB ? 0 : 1) : (hpA > hpB ? 0 : (hpB > hpA ? 1 : -1));
          endRound(winner, 'time');
        }
      }
      if (G.phase === 'live') {
        updatePlayer(dt);
        if (!G.botsFrozen) for (var i = 0; i < G.fighters.length; i++) if (!G.fighters[i].isPlayer) updateBot(G.fighters[i], dt);
        updateBomb(dt);
        updateGrenades(dt);
        updateFx(dt);
        updateWeaponHud();
        updateHudAll();
      }
    } else if (G.phase === 'roundEnd') {
      G.roundEndT -= dt;
      G.fighters.forEach(function (f) { if (!f.isPlayer) updateBot(f, dt * (f.alive ? 0.15 : 1)); });
      updatePlayer(dt);
      updateGrenades(dt); updateFx(dt);
      if (G.roundEndT <= 0) nextAfterRound();
    }
    // وماضات وترايسرز
    for (var i = 0; i < tracerPool.length; i++) {
      var t = tracerPool[i];
      if (t && t.visible) { t.life -= dt; t.material.opacity = Math.max(0, t.life / 0.07) * 0.9; if (t.life <= 0) t.visible = false; }
    }
    // وميض الضرر
    var df = $('dmgFlash');
    if (G.player && G.player.hurtT > 0) { G.player.hurtT -= dt; if (G.player.hurtT <= 0) df.style.opacity = 0; }
    // v0.2: وميض الفلاش
    if (G.player && G.player.blindT <= 0) G.flashT = Math.max(0, G.flashT - dt * 1.6);
    var fbel = $('flashBlind');
    if (fbel) {
      if (G.flashT > 0.02) { fbel.style.opacity = clamp(G.flashT, 0, 0.94); }
      else if (fbel.style.opacity !== '0') fbel.style.opacity = 0;
    }
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; }
    renderer.render(scene, camera);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    G.frameCount++;
    if (G.screen === 'lobby') {
      if (!G.paused) { updateLobby(dt); if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0; } }
      renderer.render(scene, camera);
    } else if (G.screen === 'match') {
      updateMatch(dt);
    }
  }
  var lastFrame = performance.now();

  // =====================================================================
  //  الإدخال
  // =====================================================================
  function bindInput() {
    var canvas = $('gl');
    window.addEventListener('resize', onResize);
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // ---- كيبورد ----
    window.addEventListener('keydown', function (e) {
      if (G.screen !== 'match') return;
      input.keys[e.code] = true;
      if (e.code === 'Space') { input.jumpEdge = true; input.jumpHeld = true; e.preventDefault(); }
      if (e.code === 'KeyR') startReload();
      if (e.code === 'Digit1') swapWeapon(1);
      if (e.code === 'Digit2') swapWeapon(2);
      if (e.code === 'Digit3') swapWeapon(3);
      if (e.code === 'KeyQ') swapWeapon('next');
      if (e.code === 'KeyG') { var pp = G.player; if (pp) throwPlayerNade(pp.nades.he > 0 ? 'he' : 'flash'); }
      if (e.code === 'KeyE') input.actHeld = true;
      if (e.code === 'KeyB') toggleBoard();
      if (e.code === 'Tab') { e.preventDefault(); toggleBoard(); }
      if (e.code === 'Escape' && G.phase !== 'matchEnd') togglePause(true);
    });
    window.addEventListener('keyup', function (e) { input.keys[e.code] = false; if (e.code === 'KeyE') input.actHeld = false; if (e.code === 'Space') input.jumpHeld = false; });

    // ---- ماوس (حاسوب) ----
    canvas.addEventListener('mousedown', function (e) {
      if (G.screen !== 'match' || (G.phase !== 'live' && G.phase !== 'countdown' && G.phase !== 'roundEnd')) return;
      if (window.Sfx) Sfx.init();
      if (!input.locked && !isTouch()) { canvas.requestPointerLock && canvas.requestPointerLock(); }
      if (e.button === 0) { input.fireHeld = true; input.fireEdge = true; }
      if (e.button === 2) input.adsHeld = true;
    });
    window.addEventListener('mouseup', function (e) {
      if (e.button === 0) input.fireHeld = false;
      if (e.button === 2) input.adsHeld = false;
    });
    document.addEventListener('pointerlockchange', function () {
      input.locked = (document.pointerLockElement === canvas);
    });
    window.addEventListener('mousemove', function (e) {
      if (G.screen !== 'match' || !input.locked || !G.player || !G.player.alive || G.paused) return;
      addLook(e.movementX * SENS, e.movementY * SENS);
    });
    canvas.addEventListener('wheel', function (e) {
      if (G.screen !== 'match' || G.paused) return;
      swapWeapon('next');
    }, { passive: true });

    // ---- لمس ----
    var joy = $('joy'), knob = $('joyKnob');
    function joyStart(e) {
      if (input.joyId !== null) return;
      input.joyId = e.pointerId;
      try { joy.setPointerCapture(e.pointerId); } catch (er) {}
      joyMove(e);
      e.preventDefault();
    }
    function joyMove(e) {
      if (input.joyId !== e.pointerId) return;
      var r = joy.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = (e.clientX - cx) / (r.width * 0.42), dy = (e.clientY - cy) / (r.height * 0.42);
      var l = Math.sqrt(dx * dx + dy * dy); if (l > 1) { dx /= l; dy /= l; }
      input.joyX = dx; input.joyY = dy;
      knob.style.transform = 'translate(' + (dx * 32) + 'px,' + (dy * 32) + 'px)';
      e.preventDefault();
    }
    function joyEnd(e) {
      if (input.joyId !== e.pointerId) return;
      input.joyId = null; input.joyX = 0; input.joyY = 0; knob.style.transform = '';
    }
    joy.addEventListener('pointerdown', joyStart);
    joy.addEventListener('pointermove', joyMove);
    joy.addEventListener('pointerup', joyEnd);
    joy.addEventListener('pointercancel', joyEnd);

    var lookZone = $('lookZone');
    lookZone.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && !input.locked) {
        if (G.screen === 'match' && G.phase !== 'matchEnd' && canvas.requestPointerLock) canvas.requestPointerLock();
        return;
      }
      if (input.lookId !== null) return;
      input.lookId = e.pointerId; input.lookX = e.clientX; input.lookY = e.clientY;
      try { lookZone.setPointerCapture(e.pointerId); } catch (er) {}
      if (window.Sfx) Sfx.init();
      e.preventDefault();
    });
    lookZone.addEventListener('pointermove', function (e) {
      if (input.lookId !== e.pointerId) return;
      var dx = e.clientX - input.lookX, dy = e.clientY - input.lookY;
      input.lookX = e.clientX; input.lookY = e.clientY;
      addLook(dx * 0.0042, dy * 0.0042);
      e.preventDefault();
    });
    function lookEnd(e) { if (input.lookId === e.pointerId) input.lookId = null; }
    lookZone.addEventListener('pointerup', lookEnd);
    lookZone.addEventListener('pointercancel', lookEnd);

    function holdBtn(el, down, up) {
      el.addEventListener('pointerdown', function (e) { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (er) {} down(e); });
      el.addEventListener('pointerup', function (e) { e.preventDefault(); if (up) up(e); });
      el.addEventListener('pointercancel', function (e) { if (up) up(e); });
    }
    holdBtn($('fireBtn'), function () { if (window.Sfx) Sfx.init(); input.fireHeld = true; input.fireEdge = true; $('fireBtn').classList.add('on'); }, function () { input.fireHeld = false; $('fireBtn').classList.remove('on'); });
    holdBtn($('adsBtn'), function () { input.adsHeld = true; }, function () { input.adsHeld = false; });
    holdBtn($('jumpBtn'), function () { input.jumpEdge = true; input.jumpHeld = true; }, function () { input.jumpHeld = false; });
    if ($('sprintBtn')) holdBtn($('sprintBtn'), function () { input.btnSprint = true; $('sprintBtn').classList.add('on'); }, function () { input.btnSprint = false; $('sprintBtn').classList.remove('on'); });
    if ($('crouchBtn')) holdBtn($('crouchBtn'), function () { input.btnCrouch = true; $('crouchBtn').classList.add('on'); }, function () { input.btnCrouch = false; $('crouchBtn').classList.remove('on'); });
    holdBtn($('reloadBtn'), function () { startReload(); });
    holdBtn($('swapBtn'), function () { swapWeapon('next'); });
    // v0.2
    holdBtn($('heBtn'), function () { throwPlayerNade('he'); });
    holdBtn($('flashBtn'), function () { throwPlayerNade('flash'); });
    holdBtn($('actBtn'), function () { input.actHeld = true; }, function () { input.actHeld = false; });
    // السحب على زر الإطلاق = تصويب إضافي
    $('fireBtn').addEventListener('pointermove', function (e) {
      if (e.pointerType === 'mouse' && e.buttons === 0) return;
      if (e.movementX || e.movementY) addLook((e.movementX || 0) * 0.004, (e.movementY || 0) * 0.004);
    });

    // أزرار الواجهة
    $('pauseBtn').addEventListener('click', function () { togglePause(); });
    $('resumeBtn').addEventListener('click', function () { togglePause(false); });
    $('pauseLobbyBtn').addEventListener('click', function () { returnToLobby(); });
    $('againBtn').addEventListener('click', function () { if (G.player) G.player.kills = 0, G.player.deaths = 0, G.player.heads = 0, G.player.shots = 0, G.player.hits = 0; startMatch(); });
    $('lobbyBtn').addEventListener('click', function () { returnToLobby(); });
  }

  function isTouch() { return ('ontouchstart' in window) || navigator.maxTouchPoints > 0; }

  function addLook(dx, dy) {
    var p = G.player;
    if (!p || !p.alive || G.paused) return;
    var sens = 1 - 0.35 * p.ads;
    p.yaw -= dx * sens;
    p.pitch = clamp(p.pitch - dy * sens, -1.45, 1.45);
  }

  function togglePause(force) {
    if (G.screen !== 'match' || G.phase === 'matchEnd') return;
    G.paused = (force !== undefined) ? !!force : !G.paused;
    $('pause').classList.toggle('hidden', !G.paused);
    if (G.paused) { input.fireHeld = false; input.adsHeld = false; if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} } }
  }

  function onResize() {
    if (!renderer) return;
    var w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // =====================================================================
  //  التشغيل
  // =====================================================================
  function buildTracerPool() {
    for (var i = 0; i < 24; i++) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      var mat = new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, depthWrite: false });
      var line = new THREE.Line(geo, mat);
      line.frustumCulled = false; line.visible = false;
      scene.add(line);
      tracerPool.push(line);
    }
  }

  // v0.3: خريطة بيئة صناعية مولّدة (PMREM) — تعطي انعكاس ضو حقيقي على الأرض والمعدن
  function buildEnvMap() {
    try {
      var c = document.createElement('canvas'); c.width = 512; c.height = 256;
      var g = c.getContext('2d');
      var sky = g.createLinearGradient(0, 0, 0, 256);
      sky.addColorStop(0, '#16222f'); sky.addColorStop(0.42, '#0c1118'); sky.addColorStop(0.55, '#211710'); sky.addColorStop(1, '#05070a');
      g.fillStyle = sky; g.fillRect(0, 0, 512, 256);
      for (var i = 0; i < 10; i++) {
        var x = (i + 0.5) / 10 * 512;
        var gr = g.createRadialGradient(x, 132, 2, x, 132, 44);
        gr.addColorStop(0, 'rgba(255,216,158,1)'); gr.addColorStop(0.3, 'rgba(255,166,78,.62)'); gr.addColorStop(1, 'rgba(255,138,48,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, 132, 44, 0, 6.283); g.fill();
      }
      g.fillStyle = 'rgba(140,172,214,.75)';
      for (var k = 0; k < 6; k++) g.fillRect(26 + k * 82, 22, 44, 12);
      var tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.encoding = THREE.sRGBEncoding;
      var pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      var rt = pmrem.fromEquirectangular(tex);
      pmrem.dispose(); tex.dispose();
      scene.environment = rt.texture;
      G.envReady = true;
    } catch (e) {
      G.envReady = false;
      G.errors.push('env: ' + (e && e.message || e));
    }
  }

  function init() {
    var canvas = $('gl');
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.1));
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c1118);
    scene.fog = new THREE.Fog(0x0c1118, 28, 88);
    camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.04, 240);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
    buildEnvMap();
    world = buildWarehouse(scene);
    buildViewModels();
    buildTracerPool();
    bindInput();
    onResize();
    applyQuality();
    // كاميرا الردهة مبدئياً
    camera.position.set(0, 1.4, 6);
    loadAllAssets();
    requestAnimationFrame(frame);
  }

  // ---------- API للاختبار ----------
  window.__game = {
    get loaded() { return G.loaded; },
    get loadMs() { return G.loadMs; },
    get errors() { return G.errors; },
    get roster() { return ROSTER.map(function (d) { var a = G.assets[d.id] || {}; return { id: d.id, ar: d.ar, en: d.en, ok: !!a.ok, err: a.err || null, thumb: a.thumb || null, weapon: d.weapon, speed: d.speed, hp: d.hp, model: d.model, coverage: a.coverage || 0, retargeted: a.retargeted || 0 }; }); },
    get lineup() { return JSON.parse(JSON.stringify(G.lineup)); },
    get anims() {
      var out = {};
      ROSTER.forEach(function (d) {
        var a = G.assets[d.id];
        if (!a || !a.ok) { out[d.id] = null; return; }
        var m = a.map || {};
        var has = {}; ['idle', 'walk', 'run', 'sprint', 'jump', 'fall', 'land', 'crouch', 'crouchWalk', 'shoot', 'aim', 'reload', 'death', 'hit', 'melee', 'strafeL', 'strafeR', 'back'].forEach(function (k) { has[k] = !!m[k]; });
        out[d.id] = { clips: (a.clips || []).length, idle: !!m.idle, walk: !!m.walk, run: !!m.run, attack: !!m.attack, fall: !!m.fall, death: !!m.death, shoot: !!m.shoot, states: has, names: (a.clips || []).map(function (c) { return c.name; }) };
      });
      return out;
    },
    api: {
      preview: function (id) { preview(id); },
      select: function (id) { onCardClick(id); },
      shuffle: function () { shuffleLineup(true); preview(G.lineup[0][0]); },
      start: function () { startMatch(); },
      look: function (yaw, pitch) { if (G.player) { G.player.yaw = yaw; G.player.pitch = pitch || 0; if (G.player.alive) updateCameraFromPlayer(0, 0, true); } },
      teleport: function (x, z, yaw) { if (G.player) { G.player.pos.set(x, 0, z); if (G.player.ctl) G.player.ctl.teleport(x, 0, z); if (yaw !== undefined) G.player.yaw = yaw; if (G.player.alive) updateCameraFromPlayer(0, 0, true); } },
      setMove: function (x, z, sprint, crouch) { input.testMoveX = x || 0; input.testMoveZ = z || 0; if (sprint !== undefined) input.testSprint = !!sprint; if (crouch !== undefined) input.testCrouch = !!crouch; },
      stopMove: function () { input.testMoveX = 0; input.testMoveZ = 0; input.testSprint = false; input.testCrouch = false; },
      jumpHold: function (v) { input.jumpHeld = !!v; },
      heal: function () { if (G.player) { G.player.hp = G.player.maxHp; } },
      freezeBots: function (v) { G.botsFrozen = !!v; },
      setTimeLeft: function (t) { G.timeLeft = t; },
      charState: function () {
        var p = G.player; if (!p || !p.ctl) return null;
        var c = p.ctl;
        return { x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2), vx: +c.vx.toFixed(2), vz: +c.vz.toFixed(2), vy: +c.vy.toFixed(2), speed: +c.speed.toFixed(2), grounded: c.grounded, crouching: c.crouching, airTime: +c.airTime.toFixed(2), hitWall: c.hitWall, groundY: +c.groundY.toFixed(2) };
      },
      botsState: function () {
        return G.fighters.filter(function (f) { return !f.isPlayer; }).map(function (f) {
          return { id: f.id, ar: f.def.ar, anim: f.anim ? f.anim.current : (f.curAct || null), speed: f.ctl ? +f.ctl.speed.toFixed(2) : 0, x: +f.pos.x.toFixed(2), y: +f.pos.y.toFixed(2), z: +f.pos.z.toFixed(2), grounded: f.ctl ? f.ctl.grounded : true, alive: f.alive, hasAnim: !!f.anim, states: f.anim ? Object.keys(f.anim.actions) : [] };
        });
      },
      setBotPos: function (i, x, z) { var b = G.fighters.filter(function (f) { return !f.isPlayer; })[i]; if (b) { b.pos.set(x, 0, z); if (b.ctl) b.ctl.teleport(x, 0, z); } },
      worldInfo: function () { return { ramps: world.ramps ? world.ramps.length : 0, testArea: world.testArea || null }; },
      killTeam: function (team) { G.fighters.forEach(function (f) { if (f.team === team && f.alive) { f.hp = 1; damageFighter(f, 5, G.player, false, 'rifle'); } }); },
      hurtPlayer: function (n) { if (G.player && G.player.alive) damageFighter(G.player, n, null, false, 'rifle'); },
      hurtBot: function (i, n) { var b = G.fighters.filter(function (f) { return !f.isPlayer; })[i]; if (b) damageFighter(b, n, G.player, false, 'rifle'); },
      fire: function () { input.fireEdge = true; input.fireHeld = true; },
      stopFire: function () { input.fireHeld = false; },
      reload: function () { startReload(); },
      swap: function (i) { swapWeapon(i === undefined ? 'next' : i); },
      setAds: function (v) { input.adsHeld = !!v; },
      jump: function () { input.jumpEdge = true; },
      resume: function () { togglePause(false); },
      lobby: function () { returnToLobby(); },
      // ---- v0.2 ----
      setMode: function (m) { G.mode = m === 'elim' ? 'elim' : 'bomb'; refreshOptions(); },
      setDifficulty: function (d) { if (DIFFS[d]) G.difficulty = d; refreshOptions(); },
      setEconomy: function (v) { G.economy = !!v; refreshOptions(); },
      setQuality: function (q) { if (q === 'low' || q === 'med' || q === 'high') { G.quality = q; applyQuality(); refreshOptions(); } },
      addMoney: function (n) { if (G.player) { G.player.money += n; refreshShopUI(); } },
      buy: function (id) { return buyItem(id); },
      ready: function () { if (G.phase === 'buy') endBuy(); },
      giveNade: function (type, n) { if (G.player) { G.player.nades[type] = (G.player.nades[type] || 0) + (n === undefined ? 1 : n); updateNadeHud(); } },
      throwNade: function (type) { return throwPlayerNade(type); },
      setAct: function (v) { input.actHeld = !!v; },
      setBombTimer: function (t) { if (G.bomb && G.bomb.state === 'planted') G.bomb.timer = t; },
      debugPlant: function (byTeam) {
        if (G.mode !== 'bomb' || !G.bomb) return false;
        var f = G.bomb.carrier;
        if (!f) { f = G.fighters.filter(function (x) { return x.alive && x.team === G.attackerTeam; })[0]; if (f) { G.bomb.carrier = f; G.bomb.state = 'carried'; f.hasBomb = true; } }
        if (!f) return false;
        var s = world.sites.A;
        f.pos.x = s.x; f.pos.z = s.z;
        finishPlant(f);
        return G.bomb.state === 'planted';
      },
      debugDefuse: function () {
        if (G.bomb && G.bomb.state === 'planted') { finishDefuse(null); return true; }
        return false;
      },
      graphics: function () {
        return {
          quality: G.quality, shadows: !!(renderer && renderer.shadowMap.enabled), shadowType: renderer ? renderer.shadowMap.type : 0,
          pixelRatio: renderer ? renderer.getPixelRatio() : 0, toneMapping: renderer ? renderer.toneMapping : 0,
          lights: world && world.pointLights ? world.pointLights.filter(function (l) { return l.visible; }).length : 0,
          env: !!G.envReady, glow: world && world.glowSprites ? world.glowSprites.filter(function (s) { return s.visible; }).length : 0,
          contactShadows: world && world.contactCount || 0,
          weaponGlb: Object.keys(weaponModels).filter(function (k) { return weaponModels[k] && weaponModels[k].ok; }).length,
          calls: renderer ? renderer.info.render.calls : 0, tris: renderer ? renderer.info.render.triangles : 0,
          geometries: renderer ? renderer.info.memory.geometries : 0, textures: renderer ? renderer.info.memory.textures : 0
        };
      },
      sfx: function () { return window.Sfx ? Object.keys(window.Sfx) : []; },
      weapons: function () {
        var out = {};
        (window.WEAPON_ORDER || []).forEach(function (id) {
          var wm = weaponModels[id];
          out[id] = { glb: !!(wm && wm.ok), len: wm && wm.len || 0, viewSource: gunMeta[id] && gunMeta[id].source || 'proc', muzzle: gunMeta[id] && gunMeta[id].muzzle ? [+gunMeta[id].muzzle.x.toFixed(2), +gunMeta[id].muzzle.y.toFixed(2), +gunMeta[id].muzzle.z.toFixed(2)] : null };
        });
        return out;
      },
      props: function () { return { ids: propState.ids, loaded: propState.loaded, placed: propState.placed, failed: propState.failed }; },
      physics: function () {
        var p = G.player;
        if (!p) return null;
        return { vx: +(p.vx || 0).toFixed(2), vz: +(p.vz || 0).toFixed(2), tilt: +(p.tilt || 0).toFixed(3), landDip: +(p.landDip || 0).toFixed(3), viewY: +(p.viewY || 0).toFixed(2), moveFrac: +(p.moveFrac || 0).toFixed(2) };
      },
      state: function () {
        var p = G.player;
        var b = G.bomb;
        return {
          screen: G.screen, phase: G.phase, paused: G.paused, scores: G.scores.slice(), round: G.round, timeLeft: +G.timeLeft.toFixed(1),
          mode: G.mode, economy: G.economy, difficulty: G.difficulty, attackerTeam: G.attackerTeam, buyT: +G.buyT.toFixed(1),
          player: p ? { x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(2), z: +p.pos.z.toFixed(2), crouching: !!p.crouching, speed: +(p.ctl ? p.ctl.speed : 0).toFixed(2), hitWall: !!(p.ctl && p.ctl.hitWall), hp: Math.round(p.hp), armor: Math.round(p.armor), alive: p.alive, yaw: +p.yaw.toFixed(2), pitch: +p.pitch.toFixed(2), weapon: p.weapons[p.cur], primary: p.weapons[0], mag: WEAPONS[p.weapons[p.cur]].melee ? -1 : p.ammo[p.weapons[p.cur]].mag, maxMag: WEAPONS[p.weapons[p.cur]].mag, reserve: WEAPONS[p.weapons[p.cur]].melee ? -1 : p.ammo[p.weapons[p.cur]].reserve, reloading: +p.reloading.toFixed(2), ads: +p.ads.toFixed(2), grounded: p.grounded, kills: p.kills, shots: p.shots, hits: p.hits, fov: +camera.fov.toFixed(1), money: Math.round(p.money), nades: { he: p.nades.he, flash: p.nades.flash }, blindT: +(p.blindT || 0).toFixed(2), hasBomb: !!p.hasBomb } : null,
          fighters: G.fighters.map(function (f) { return { id: f.id, team: f.team, isPlayer: !!f.isPlayer, ar: f.def.ar, x: +f.pos.x.toFixed(2), z: +f.pos.z.toFixed(2), hp: Math.round(f.hp), alive: f.alive, weapon: f.isPlayer ? f.weapons[f.cur] : f.weaponId, kills: f.kills || 0, moving: !!f.moving, anim: f.curAct || null, hasBomb: !!f.hasBomb, armor: Math.round(f.armor || 0), money: Math.round(f.money || 0) }; }),
          bomb: b ? { state: b.state, x: +b.pos.x.toFixed(2), z: +b.pos.z.toFixed(2), timer: +b.timer.toFixed(1), site: b.site, carrier: b.carrier ? (b.carrier.isPlayer ? 'player' : b.carrier.id) : null } : null,
          grenades: G.grenades.map(function (g) { return { type: g.type, x: +g.pos.x.toFixed(1), y: +g.pos.y.toFixed(1), z: +g.pos.z.toFixed(1), fuse: +g.fuse.toFixed(2) }; }),
          act: { kind: G.act.kind, t: +G.act.t.toFixed(2) },
          flashT: +G.flashT.toFixed(2),
          frame: G.frameCount
        };
      }
    }
  };

  window.addEventListener('error', function (e) { G.errors.push('window: ' + e.message); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
