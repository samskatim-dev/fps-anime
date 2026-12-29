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

  var ROSTER = window.ROSTER, WEAPONS = window.WEAPONS;
  var BY_ID = {}; ROSTER.forEach(function (d) { BY_ID[d.id] = d; });

  // ---------- ثوابت ----------
  var EYE = 1.6, BODY_H = 1.8, RADIUS = 0.36, GRAV = 22, JUMP_V = 7.4;
  var BASE_SPEED = 4.5, SENS = 0.0023, FOV = 74, ROUND_TIME = 75, FIRST_TO = 5, COUNTDOWN = 3;
  var HERO_SPOT = { x: -0.6, z: 3.2 };

  var G = {
    screen: 'loading', phase: 'idle', paused: false, quality: 'med',
    roster: ROSTER, assets: {}, errors: [], loadProgress: 0, loaded: false, loadMs: 0,
    lineup: [[null, null, null], [null, null, null]],
    activeHero: null,
    fighters: [], player: null, scores: [0, 0], round: 1, timeLeft: ROUND_TIME, roundEndT: 0, cdT: 0,
    matchTime: 0, lastWinner: -1, fps: 0, frameCount: 0, renderCalls: 0
  };

  // ---------- three.js ----------
  var renderer, scene, camera, world, rigGroup;
  var gunGroups = {}, gunMeta = {};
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

  function mapClips(clips) {
    function find(re) { for (var i = 0; i < clips.length; i++) if (re.test(clips[i].name || '')) return clips[i]; return null; }
    return { idle: find(/idle/i) || clips[0] || null, run: find(/run/i) || find(/walk/i), attack: find(/attack|slash|sword|swing|punch|strike/i) };
  }

  function loadGLB(url) {
    return new Promise(function (resolve, reject) {
      gltfLoader.load(url, resolve, undefined, function (e) { reject(new Error('فشل تحميل ' + url)); });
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

    var list = ROSTER.slice(), done = 0, total = list.length;
    function next() {
      if (!list.length) {
        try { thumb.renderer.dispose(); if (thumb.renderer.forceContextLoss) thumb.renderer.forceContextLoss(); } catch (e) {}
        thumb.renderer = null;
        onAllLoaded(t0);
        return;
      }
      var def = list.shift();
      loadGLB(def.url).then(function (gltf) {
        var wrap = prepModel(gltf.scene, def);
        var clips = gltf.animations || [];
        var map = mapClips(clips);
        var mixer = new THREE.AnimationMixer(wrap);
        var actions = {};
        if (map.idle) { var a = mixer.clipAction(map.idle); a.play(); actions.idle = a; }
        var asset = { ok: true, wrap: wrap, baseYaw: wrap.rotation.y, mixer: mixer, actions: actions, map: map, clips: clips, thumb: null, err: null, inUse: false };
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

  function onAllLoaded(t0) {
    G.loadMs = Date.now() - t0;
    G.loaded = true;
    buildLobbyUI();
    G.screen = 'lobby';
    $('loading').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    G.lineup[0][0] = ROSTER.some(function (d) { return d.id === 'gojo' && G.assets[d.id] && G.assets[d.id].ok; }) ? 'gojo' : (ROSTER.filter(function (d) { return G.assets[d.id] && G.assets[d.id].ok; })[0] || ROSTER[0]).id;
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
      $('qualityBtn').addEventListener('click', function () { cycleQuality(); });
    }
  }

  function cycleQuality() {
    G.quality = G.quality === 'med' ? 'high' : (G.quality === 'high' ? 'low' : 'med');
    applyQuality();
  }
  function applyQuality() {
    var q = G.quality;
    $('qualityBtn').innerHTML = 'الرسوميات: <b>' + (q === 'low' ? 'منخفض' : (q === 'high' ? 'عالي' : 'متوسط')) + '</b>';
    if (!renderer) return;
    renderer.setPixelRatio(q === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : (q === 'low' ? 0.75 : Math.min(window.devicePixelRatio || 1, 1.25)));
    if (world && world.sun) {
      world.sun.castShadow = (q === 'high');
      renderer.shadowMap.enabled = (q === 'high');
    }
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
    G.gunGroups = gunGroups; G.gunMeta = gunMeta;
  }

  function setGunVisible(id) {
    Object.keys(gunGroups).forEach(function (k) { gunGroups[k].visible = (k === id); });
  }

  // =====================================================================
  //  اللاعب والبوتات
  // =====================================================================
  function modsFor(def) {
    var m = { speed: def.speed || 1, hp: def.hp || 100, hitScale: def.hitScale || 1, reloadMul: 1, spreadMul: 1, recoilMul: 1, reserveMul: 1, jumpMul: 1, swapMul: 1 };
    if (def.id === 'zoro') m.reloadMul = 0.75;
    if (def.id === 'gojo') m.spreadMul = 0.7;
    if (def.id === 'sukuna') m.reserveMul = 1.5;
    if (def.id === 'goku') m.jumpMul = 1.2;
    if (def.id === 'vegeta') m.recoilMul = 0.7;
    if (def.id === 'tanjiro') { m.reloadMul = 0.8; m.swapMul = 0.6; }
    if (def.id === 'sanji') m.speed = 1.18;
    if (def.id === 'rimuru') m.reloadMul = 0.85;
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
      weapons: weapons, cur: 0, ammo: makeAmmo(weapons, def.id === 'sukuna' ? 1.5 : 1),
      fireCD: 0, reloading: 0, reloadTotal: 1, bloom: 0, recoilP: 0, recoilY: 0,
      ads: 0, adsHeld: false, bobT: 0, stepT: 0, swapT: 0, swapTotal: 0.25,
      gunKick: 0, gunRot: 0, hitT: 0, hurtT: 0, kills: 0, deaths: 0, heads: 0, shots: 0, hits: 0,
      scoped: false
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
      weaponId: wid, ammo: makeAmmo([wid], def.id === 'sukuna' ? 1.5 : 1), mag: w.mag, reserve: Math.round((w.reserve || 0) * (def.id === 'sukuna' ? 1.5 : 1)),
      fireCD: rand(0.3, 0.8), reloadT: 0, reloadTotal: 1,
      target: null, thinkT: 0, navIdx: -1, navT: 0, stuckT: 0, lastX: 0, lastZ: 0,
      strafeDir: Math.random() < 0.5 ? 1 : -1, strafeT: rand(0.8, 2.0),
      reactT: rand(0.15, 0.45), burstLeft: 3, burstPause: 0, aimT: 0,
      kills: 0, deaths: 0, deadT: 0, visibleModel: false,
      wrap: a && a.ok ? a.wrap : null, mixer: a && a.ok ? a.mixer : null, actions: a && a.ok ? a.actions : {},
      animMap: a && a.ok ? a.map : {}, baseYaw: a && a.ok ? a.baseYaw : 0, curAct: null, attackT: 0,
      hpSprite: null, hpCtx: null, hpTex: null, scale: mods.hitScale
    };
    f.mag = f.ammo[wid].mag; f.reserve = f.ammo[wid].reserve;
    return f;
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
    if (f.curAct && f.actions[f.curAct]) f.actions[f.curAct].fadeOut(0.12);
    next.reset(); next.fadeIn(0.12); next.play();
    f.actions[key] = next; f.curAct = key;
  }

  // =====================================================================
  //  المباراة
  // =====================================================================
  function startMatch() {
    if (window.Sfx) Sfx.init();
    // نظّف أي شخصية معروضة بالردهة
    if (G.activeHero && G.assets[G.activeHero]) {
      G.assets[G.activeHero].wrap.visible = false; G.assets[G.activeHero].inUse = false;
    }
    G.screen = 'match';
    G.scores = [0, 0]; G.round = 1; G.matchTime = 0; G.lastWinner = -1;
    $('lobby').classList.add('hidden');
    $('result').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('hud').classList.remove('hidden');
    $('hintBar').style.display = '';
    // ابنِ المقاتلين
    removeFighters();
    G.player = createPlayer();
    G.fighters = [G.player];
    var spawnOrder = [[G.lineup[0][1], 0, 1], [G.lineup[0][2], 0, 2], [G.lineup[1][0], 1, 0], [G.lineup[1][1], 1, 1], [G.lineup[1][2], 1, 2]];
    spawnOrder.forEach(function (s) { var b = createBot(s[0], s[1], s[2]); makeHpSprite(b); G.fighters.push(b); });
    applyQuality();
    startRound();
  }

  function removeFighters() {
    G.fighters.forEach(function (f) {
      if (f.hpSprite) scene.remove(f.hpSprite);
      if (f.wrap) { f.wrap.visible = false; f.wrap.rotation.x = 0; f.wrap.rotation.z = 0; }
    });
    G.fighters = [];
  }

  function startRound() {
    G.timeLeft = ROUND_TIME;
    G.phase = 'countdown';
    G.cdT = COUNTDOWN;
    $('countdown').style.display = 'flex';
    $('cdNum').textContent = arNum(Math.ceil(G.cdT));
    $('cdTxt').textContent = G.round === 1 ? 'استعد!' : 'الجولة ' + arNum(G.round);
    $('roundBanner').style.opacity = 0;
    $('respawnMsg').style.display = 'none';
    $('hintBar').style.display = '';
    hideRoundBanner();
    G.fighters.forEach(function (f) {
      var sp = world.spawns[f.team][f.isPlayer ? 0 : (f.slot % 3)];
      f.pos.set(sp.x, 0, sp.z);
      if (f.isPlayer) {
        f.yaw = sp.yaw; f.pitch = 0; f.vy = 0; f.grounded = true;
        f.hp = f.maxHp; f.alive = true; f.cur = 0; f.reloading = 0; f.fireCD = 0; f.bloom = 0; f.recoilP = 0; f.recoilY = 0; f.ads = 0; f.swapT = 0; f.gunKick = 0;
        // ذخيرة جديدة
        f.weapons.forEach(function (wid) {
          var w = WEAPONS[wid];
          if (w.melee) return;
          f.ammo[wid].mag = w.mag; f.ammo[wid].reserve = Math.round(w.reserve * (f.def.id === 'sukuna' ? 1.5 : 1));
        });
        f.scoped = false;
        camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ';
        updateCameraFromPlayer(0, 0, true);
        rigGroup.visible = true;
        setGunVisible(f.weapons[f.cur]);
      } else {
        f.yaw = f.team === 0 ? Math.PI : 0;
        f.pos.y = 0; f.hp = f.maxHp; f.alive = true; f.deadT = 0; f.mag = f.ammo[f.weaponId].mag;
        f.reserve = Math.round((WEAPONS[f.weaponId].reserve || 0) * (f.def.id === 'sukuna' ? 1.5 : 1));
        f.reloadT = 0; f.fireCD = rand(0.3, 0.8); f.target = null; f.thinkT = rand(0, 0.2); f.reactT = rand(0.2, 0.5);
        f.burstLeft = 3; f.burstPause = 0; f.navIdx = -1; f.navT = 0; f.stuckT = 0; f.curAct = null; f.attackT = 0;
        if (f.wrap) {
          f.wrap.visible = true; f.wrap.rotation.x = 0; f.wrap.rotation.z = 0;
          f.wrap.position.set(f.pos.x, 0, f.pos.z);
          f.wrap.rotation.y = (f.baseYaw || 0) + f.yaw;
          f.wrap.traverse(function (o) { if (o.isMesh || o.isSkinnedMesh) { o.visible = true; } });
        }
        if (f.mixer) { f.mixer.stopAllAction(); f.mixer.update(0.01); }
        setBotAction(f, 'idle');
        f.hpSprite.visible = true;
        drawHpSprite(f);
        f.hpSprite.position.set(f.pos.x, 2.1, f.pos.z);
      }
    });
    $('scope').style.display = 'none'; $('crosshair').style.display = 'block';
    $('reloadFill').style.width = '0%';
    if (G.player) $('hitmarker').style.opacity = 0;
    updateScoreHud();
    updateWeaponHud();
    if (window.Sfx) Sfx.beep(false);
  }

  function hideRoundBanner() { $('roundBanner').style.opacity = 0; }
  function showRoundBanner(title, sub, cls) {
    var el = $('roundBanner');
    $('rbTitle').textContent = title; $('rbSub').textContent = sub || '';
    el.className = cls || ''; el.style.opacity = 1;
  }

  function endRound(winner) {
    if (G.phase !== 'live') return;
    G.phase = 'roundEnd';
    G.roundEndT = 3.2;
    G.lastWinner = winner;
    if (winner >= 0) {
      G.scores[winner]++;
      if (window.Sfx) (winner === 0 ? Sfx.roundWin : Sfx.roundLose)();
      showRoundBanner(winner === 0 ? 'الجولة لك!' : 'خسرت الجولة', arNum(G.scores[0]) + ' — ' + arNum(G.scores[1]), winner === 0 ? 'win' : 'lose');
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
    startRound();
  }

  function endMatch(winner) {
    G.phase = 'matchEnd';
    if (window.Sfx) (winner === 0 ? Sfx.win : Sfx.lose)();
    var p = G.player;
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
    if (f.isPlayer) {
      f.hp -= dmg;
      $('dmgFlash').style.opacity = Math.min(0.9, 0.35 + dmg / 70);
      f.hurtT = 0.25;
      if (window.Sfx) Sfx.hurt();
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
    if (victim.isPlayer) {
      $('respawnMsg').style.display = 'block';
      $('respSub').textContent = 'تشاهد زميلك…';
      rigGroup.visible = false;
      $('scope').style.display = 'none';
      $('crosshair').style.display = 'none';
      if (window.Sfx) Sfx.death();
    } else {
      victim.deadT = 0;
      if (victim.hpSprite) victim.hpSprite.visible = false;
    }
    // فحص نهاية الجولة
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
    fireHeld: false, fireEdge: false, adsHeld: false, jumpEdge: false, locked: false
  };

  function updatePlayer(dt) {
    var p = G.player;
    if (!p) return;
    // رجوع الوميض
    if (flashT > 0) { flashT -= dt; if (flashT <= 0 && flashMesh) flashMesh.visible = false; }
    if (p.hitT > 0) { p.hitT -= dt; if (p.hitT <= 0) $('hitmarker').style.opacity = 0; }

    if (!p.alive) { updateSpectate(dt); return; }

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

    var speed = BASE_SPEED * p.mods.speed * (p.ads > 0.5 ? 0.6 : 1);
    var fwdX = -Math.sin(p.yaw), fwdZ = -Math.cos(p.yaw);
    var rgtX = Math.cos(p.yaw), rgtZ = -Math.sin(p.yaw);
    if (p.moving) {
      var dx = (fwdX * mz + rgtX * mx) * speed * dt;
      var dz = (fwdZ * mz + rgtZ * mx) * speed * dt;
      moveBody(p, dx, dz);
      p.bobT += dt * (6 + speed * 0.9);
      p.stepT += dt * speed;
      if (p.stepT > 2.3 && p.grounded) { p.stepT = 0; if (window.Sfx) Sfx.step(); }
    }
    // أرض وجذب
    var g = groundSnap(p);
    if (p.grounded) {
      if (p.pos.y < g - 0.01 && g - p.pos.y <= world.STEP + 0.06) p.pos.y = g;
      else if (p.pos.y > g + 0.02) p.grounded = false;
      if (p.pos.y < g) p.pos.y = g;
    }
    if (input.jumpEdge && p.grounded) {
      p.vy = JUMP_V * p.mods.jumpMul; p.grounded = false;
      if (window.Sfx) Sfx.jump();
    }
    input.jumpEdge = false;
    if (!p.grounded) {
      p.vy -= GRAV * dt;
      p.pos.y += p.vy * dt;
      if (p.pos.y <= g) { if (p.vy < -4 && window.Sfx) Sfx.land(); p.pos.y = g; p.vy = 0; p.grounded = true; }
    }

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
    var wantFire = input.fireHeld || !!input.keys['Space'] && false;
    if (input.fireEdge && !w.auto) { wantFire = true; }
    if (input.fireEdge && w.melee) wantFire = true;
    if (wantFire && p.fireCD <= 0 && p.reloading <= 0 && p.swapT <= 0) {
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

  function updateCameraFromPlayer(dt, pad, snap) {
    var p = G.player;
    var w = WEAPONS[p.weapons[p.cur]] || WEAPONS.pistol;
    var zoom = w.zoom || 1;
    var targetFov = FOV / lerp(1, zoom, p.ads);
    if (snap) camera.fov = targetFov; else camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-14 * dt));
    camera.updateProjectionMatrix();
    var bob = p.moving && p.grounded ? Math.sin(p.bobT) * 0.022 : 0;
    camera.position.set(p.pos.x, p.pos.y + EYE + bob, p.pos.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(p.pitch, p.yaw, 0);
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
    var key = v + '|' + p.def.ar;
    if (key === lastHpHtml) return;
    lastHpHtml = key;
    $('hpLabel').textContent = p.def.ar + ' • ' + arNum(v);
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

  var BOT_DMG = 0.62;
  function botFire(b, target) {
    var w = WEAPONS[b.weaponId];
    if (b.mag <= 0) { if (b.reserve > 0) { b.reloadTotal = w.reload; b.reloadT = w.reload; } else { b.mag = w.mag; b.reserve = Math.round((w.reserve || 0) * 0.5); } return; }
    b.mag--;
    b.fireCD = 60 / w.rpm * (w.auto ? 1 : 1.25);
    b.attackT = 0.22;
    var eye = botEye(b);
    var ty = target.pos.y + 1.1 * (target.isPlayer ? 1 : target.scale);
    var dx = target.pos.x - eye.x, dy = ty - eye.y, dz = target.pos.z - eye.z;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= len; dy /= len; dz /= len;
    var errRad = (0.055 + len * 0.0013 + (b.moving ? 0.02 : 0)) * (w.id === 'sniper' ? 0.6 : 1) * (b.def.id === 'gojo' ? 0.85 : 1);
    var pellets = w.pellets || 1;
    for (var i = 0; i < pellets; i++) {
      var ex = (Math.random() - 0.5) * 2 * errRad, ey = (Math.random() - 0.5) * 2 * errRad * 0.7, ez = (Math.random() - 0.5) * 2 * errRad;
      var ddx = dx + ex, ddy = dy + ey, ddz = dz + ez;
      var l2 = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz); ddx /= l2; ddy /= l2; ddz /= l2;
      var res = hitscan(eye.x, eye.y, eye.z, ddx, ddy, ddz, w.range, b.team, b);
      spawnTracer(eye.x + ddx * 0.5, eye.y - 0.15, eye.z + ddz * 0.5, res.point.x, res.point.y, res.point.z, b.team === 0 ? 0x8fd0ff : 0xff8a7f);
      if (res.fighter) {
        var dmg = Math.max(1, Math.round(w.dmg * falloffMul(w, res.t) * (res.head ? w.headMul : 1) * BOT_DMG));
        damageFighter(res.fighter, dmg, b, res.head, w.id);
      }
    }
    var dp = distXZ(eye.x, eye.z, G.player.pos.x, G.player.pos.z);
    if (window.Sfx && dp < 26) Sfx.shot(w.sfx, true);
  }

  function updateBot(b, dt) {
    var wrap = b.wrap;
    if (!b.alive) {
      b.deadT += dt;
      if (wrap) {
        var k = clamp(b.deadT * 2.6, 0, 1);
        wrap.rotation.x = -k * 1.42;
        wrap.position.set(b.pos.x, b.pos.y + 0.05 * k, b.pos.z);
      }
      return;
    }
    if (b.reloadT > 0) {
      b.reloadT -= dt;
      if (b.reloadT <= 0) { var need = WEAPONS[b.weaponId].mag - b.mag; var take = Math.min(need, b.reserve); b.mag += take; b.reserve -= take; }
    }
    if (b.fireCD > 0) b.fireCD -= dt;
    if (b.burstPause > 0) b.burstPause -= dt;
    if (b.attackT > 0) b.attackT -= dt;
    if (b.reactT > 0) b.reactT -= dt;

    // تفكير
    b.thinkT -= dt;
    if (b.thinkT <= 0) {
      b.thinkT = 0.22 + Math.random() * 0.12;
      var prev = b.target;
      b.target = pickBotTarget(b);
      if (b.target && !prev) b.reactT = rand(0.18, 0.5);
    }

    var w = WEAPONS[b.weaponId];
    var wantDist = w.id === 'shotgun' ? 4 : (w.id === 'smg' ? 7 : (w.id === 'sniper' ? 20 : (w.id === 'pistol' ? 8 : 12)));
    var mvx = 0, mvz = 0, moving = false;
    var t = b.target;

    if (t) {
      var dx = t.pos.x - b.pos.x, dz = t.pos.z - b.pos.z;
      var d = Math.sqrt(dx * dx + dz * dz) || 1;
      var nx = dx / d, nz = dz / d;
      // استدارة
      var wantYaw = Math.atan2(dx, dz); // اصطلاح البوت: forward = (sin, cos)
      var dyaw = angDiff(wantYaw, b.yaw);
      b.yaw += clamp(dyaw, -5.5 * dt, 5.5 * dt);
      // حركة تكتيكية
      b.strafeT -= dt;
      if (b.strafeT <= 0) { b.strafeT = rand(1.0, 2.2); b.strafeDir = Math.random() < 0.5 ? 1 : -1; }
      var adv = 0;
      if (d > wantDist + 2.5) adv = 1;
      else if (d < wantDist * 0.55) adv = -1;
      var strafe = 0.85;
      mvx = nx * adv + (-nz) * b.strafeDir * strafe;
      mvz = nz * adv + (nx) * b.strafeDir * strafe;
      var ml = Math.sqrt(mvx * mvx + mvz * mvz);
      if (ml > 0.05) { mvx /= ml; mvz /= ml; moving = true; }
      // إطلاق
      if (b.reactT <= 0 && b.reloadT <= 0 && b.burstPause <= 0 && b.fireCD <= 0 && Math.abs(dyaw) < 0.35 && d < w.range) {
        if (b.mag <= 0) {
          if (b.reserve > 0) { b.reloadTotal = w.reload; b.reloadT = w.reload; }
          else { b.mag = w.mag; b.reserve = Math.round((w.reserve || 0) * 0.5); }
        } else {
          botFire(b, t);
          b.burstLeft--;
          if (b.burstLeft <= 0) { b.burstLeft = w.auto ? (3 + Math.floor(Math.random() * 4)) : 1; b.burstPause = rand(0.35, 0.95); }
        }
      }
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
      // إذا انحشر
      b.stuckT += dt;
      if (b.stuckT > 0.9) {
        var moved = distXZ(b.pos.x, b.pos.z, b.lastX, b.lastZ);
        if (moved < 0.35) { b.navT = 0; b.stuckT = 0; b.strafeDir = -b.strafeDir; }
        else { b.lastX = b.pos.x; b.lastZ = b.pos.z; b.stuckT = 0; }
      }
      // تعبئة وهو هادي
      if (b.reloadT <= 0 && b.mag < w.mag * 0.4 && b.reserve > 0) { b.reloadTotal = w.reload; b.reloadT = w.reload; }
    }
    b.moving = moving && !!mvx || !!mvz;
    if (mvx || mvz) {
      var sp = 3.7 * b.def.speed * (b.reloadT > 0 ? 0.8 : 1);
      moveBody(b, mvx * sp * dt, mvz * sp * dt);
      b.pos.y = groundSnap(b);
    }

    // تحديث الموديل
    if (wrap) {
      wrap.position.set(b.pos.x, b.pos.y, b.pos.z);
      wrap.rotation.y = (b.baseYaw || 0) + b.yaw;  // forward=(sin yaw, cos yaw) = اتجاه +z للموديل
      if (b.mixer) {
        if (b.attackT > 0 && b.animMap.attack) setBotAction(b, 'attack');
        else if (b.moving) setBotAction(b, b.animMap.run ? 'run' : 'idle');
        else setBotAction(b, 'idle');
        b.mixer.update(dt);
      }
      // حركة برمجية إذا ما في كليب مشي
      if (!b.animMap.run && b.moving) {
        b.walkT = (b.walkT || 0) + dt * 11;
        wrap.position.y = b.pos.y + Math.abs(Math.sin(b.walkT)) * 0.06;
      } else if (!b.animMap.run) {
        wrap.position.y = b.pos.y + Math.sin((performance.now() + b.slot * 500) * 0.0022) * 0.012;
      }
    }
    if (b.hpSprite) b.hpSprite.position.set(b.pos.x, b.pos.y + 2.15 * b.scale, b.pos.z);
  }

  // =====================================================================
  //  الحلقة الرئيسية
  // =====================================================================
  function updateMatch(dt) {
    if (G.paused) { renderer.render(scene, camera); return; }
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
        var aliveA = 0, aliveB = 0, hpA = 0, hpB = 0;
        G.fighters.forEach(function (f) { if (f.alive) { if (f.team === 0) aliveA++; else aliveB++; } if (f.team === 0) hpA += f.hp; else hpB += f.hp; });
        var winner = aliveA !== aliveB ? (aliveA > aliveB ? 0 : 1) : (hpA > hpB ? 0 : (hpB > hpA ? 1 : -1));
        endRound(winner);
      } else if (G.phase === 'live') {
        updatePlayer(dt);
        for (var i = 0; i < G.fighters.length; i++) if (!G.fighters[i].isPlayer) updateBot(G.fighters[i], dt);
        updateWeaponHud();
      }
    } else if (G.phase === 'roundEnd') {
      G.roundEndT -= dt;
      G.fighters.forEach(function (f) { if (!f.isPlayer) updateBot(f, dt * (f.alive ? 0.15 : 1)); });
      updatePlayer(dt);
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
      if (e.code === 'Space') { input.jumpEdge = true; e.preventDefault(); }
      if (e.code === 'KeyR') startReload();
      if (e.code === 'Digit1') swapWeapon(1);
      if (e.code === 'Digit2') swapWeapon(2);
      if (e.code === 'Digit3') swapWeapon(3);
      if (e.code === 'KeyQ' || e.code === 'KeyE') swapWeapon('next');
      if (e.code === 'Escape' && G.phase !== 'matchEnd') togglePause(true);
    });
    window.addEventListener('keyup', function (e) { input.keys[e.code] = false; });

    // ---- ماوس (حاسوب) ----
    canvas.addEventListener('mousedown', function (e) {
      if (G.screen !== 'match' || G.phase === 'matchEnd') return;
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
    holdBtn($('jumpBtn'), function () { input.jumpEdge = true; });
    holdBtn($('reloadBtn'), function () { startReload(); });
    holdBtn($('swapBtn'), function () { swapWeapon('next'); });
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

  function init() {
    var canvas = $('gl');
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141c28);
    scene.fog = new THREE.Fog(0x141c28, 34, 92);
    camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.04, 240);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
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
    get roster() { return ROSTER.map(function (d) { var a = G.assets[d.id] || {}; return { id: d.id, ar: d.ar, en: d.en, ok: !!a.ok, err: a.err || null, thumb: a.thumb || null, weapon: d.weapon, speed: d.speed, hp: d.hp }; }); },
    get lineup() { return JSON.parse(JSON.stringify(G.lineup)); },
    api: {
      preview: function (id) { preview(id); },
      select: function (id) { onCardClick(id); },
      shuffle: function () { shuffleLineup(true); preview(G.lineup[0][0]); },
      start: function () { startMatch(); },
      look: function (yaw, pitch) { if (G.player) { G.player.yaw = yaw; G.player.pitch = pitch || 0; if (G.player.alive) updateCameraFromPlayer(0, 0, true); } },
      teleport: function (x, z, yaw) { if (G.player) { G.player.pos.set(x, 0, z); if (yaw !== undefined) G.player.yaw = yaw; } },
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
      state: function () {
        var p = G.player;
        return {
          screen: G.screen, phase: G.phase, paused: G.paused, scores: G.scores.slice(), round: G.round, timeLeft: +G.timeLeft.toFixed(1),
          player: p ? { x: +p.pos.x.toFixed(2), y: +p.pos.y.toFixed(2), z: +p.pos.z.toFixed(2), hp: Math.round(p.hp), alive: p.alive, yaw: +p.yaw.toFixed(2), pitch: +p.pitch.toFixed(2), weapon: p.weapons[p.cur], mag: WEAPONS[p.weapons[p.cur]].melee ? -1 : p.ammo[p.weapons[p.cur]].mag, reserve: WEAPONS[p.weapons[p.cur]].melee ? -1 : p.ammo[p.weapons[p.cur]].reserve, reloading: +p.reloading.toFixed(2), ads: +p.ads.toFixed(2), grounded: p.grounded, kills: p.kills, shots: p.shots, hits: p.hits, fov: +camera.fov.toFixed(1) } : null,
          fighters: G.fighters.map(function (f) { return { id: f.id, team: f.team, isPlayer: !!f.isPlayer, ar: f.def.ar, x: +f.pos.x.toFixed(2), z: +f.pos.z.toFixed(2), hp: Math.round(f.hp), alive: f.alive, weapon: f.isPlayer ? f.weapons[f.cur] : f.weaponId, kills: f.kills || 0, moving: !!f.moving }; }),
          frame: G.frameCount
        };
      }
    }
  };

  window.addEventListener('error', function (e) { G.errors.push('window: ' + e.message); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
