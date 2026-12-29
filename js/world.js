// خريطة المستودع الصناعي + التصادم (صناديق AABB) — v0.2: PBR + ظلال + موقعا قنبلة A/B + جودة قابلة للتغيير
(function () {
  'use strict';

  function canvasTex(w, h, draw, rx, ry) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (rx) t.repeat.set(rx, ry || rx);
    return t;
  }

  function makeTextures() {
    var T = {};
    T.floor = canvasTex(512, 512, function (g, w, h) {
      g.fillStyle = '#474c54'; g.fillRect(0, 0, w, h);
      // بقع وبلوكات خرسانة
      for (var i = 0; i < 1400; i++) {
        g.fillStyle = 'rgba(' + (24 + Math.random() * 70 | 0) + ',' + (28 + Math.random() * 70 | 0) + ',' + (34 + Math.random() * 70 | 0) + ',.14)';
        g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 7, 2 + Math.random() * 7);
      }
      // شقوق
      g.strokeStyle = 'rgba(12,14,18,.35)'; g.lineWidth = 1.4;
      for (var c = 0; c < 10; c++) {
        g.beginPath();
        var x = Math.random() * w, y = Math.random() * h;
        g.moveTo(x, y);
        for (var k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 90; y += (Math.random() - 0.5) * 90; g.lineTo(x, y); }
        g.stroke();
      }
      // فواصل بلاط
      g.strokeStyle = 'rgba(16,18,22,.6)'; g.lineWidth = 3;
      for (var p = 0; p <= 2; p++) {
        g.beginPath(); g.moveTo(0, p * h / 2); g.lineTo(w, p * h / 2); g.stroke();
        g.beginPath(); g.moveTo(p * w / 2, 0); g.lineTo(p * w / 2, h); g.stroke();
      }
      // خط أصفر متقطع
      g.strokeStyle = 'rgba(255,205,45,.42)'; g.lineWidth = 9;
      g.setLineDash([34, 30]);
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w * 0.62, h / 2); g.stroke();
      g.setLineDash([]);
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(4, 4, w - 8, 3);
    }, 12, 9);
    T.wall = canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = '#5a6674'; g.fillRect(0, 0, w, h);
      for (var y = 0; y < h; y += 32) {
        g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(0, y, w, 4);
        g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, y + 4, w, 3);
      }
      // ألواح معدنية عمودية
      for (var x = 0; x < w; x += 64) {
        g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(x, 0, 3, h);
        g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x + 3, 0, 2, h);
      }
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, h - 46, w, 46);
    }, 8, 2);
    T.container = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      for (var x = 0; x < w; x += 8) {
        g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x, 0, 3, h);
        g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(x + 3, 0, 2, h);
      }
      g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
    }, 2, 1);
    T.crate = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#9a6b3a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#6b4723'; g.lineWidth = 5;
      for (var y = 0; y <= h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.strokeRect(4, 4, w - 8, h - 8);
      g.beginPath(); g.moveTo(4, 4); g.lineTo(w - 4, h - 4); g.moveTo(w - 4, 4); g.lineTo(4, h - 4); g.stroke();
      g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, 0, w, 4);
    }, 1, 1);
    T.rack = canvasTex(64, 64, function (g, w, h) {
      g.fillStyle = '#39424d'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,180,40,.6)'; g.fillRect(0, 0, w, 8);
      g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, h / 2, w, 2);
    }, 1, 1);
    T.site = function (letter) {
      return canvasTex(256, 256, function (g, w, h) {
        g.clearRect(0, 0, w, h);
        g.fillStyle = 'rgba(255,190,30,.13)'; g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,200,40,.85)'; g.lineWidth = 12;
        g.strokeRect(10, 10, w - 20, h - 20);
        g.strokeStyle = 'rgba(255,200,40,.4)'; g.lineWidth = 5;
        g.setLineDash([18, 14]); g.strokeRect(30, 30, w - 60, h - 60); g.setLineDash([]);
        g.font = '900 150px Cairo, Tahoma, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = 'rgba(255,205,45,.92)'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 8;
        g.strokeText(letter, w / 2, h / 2 + 4); g.fillText(letter, w / 2, h / 2 + 4);
      });
    };
    return T;
  }

  window.buildWarehouse = function (scene) {
    var T = makeTextures();
    var colliders = [];
    var mats = {};
    var pointLights = [];
    var createdMats = [];

    function mat(name, color, kind, map, opts) {
      opts = opts || {};
      var m;
      if (kind === 'basic') m = new THREE.MeshBasicMaterial({ color: color });
      else if (kind === 'pbr') {
        m = new THREE.MeshStandardMaterial({ color: color, map: map || null, roughness: opts.rough === undefined ? 0.8 : opts.rough, metalness: opts.metal === undefined ? 0.05 : opts.metal });
      } else if (kind === 'phong') m = new THREE.MeshPhongMaterial({ color: color, map: map || null, shininess: opts.shin || 20, specular: 0x333333 });
      else m = new THREE.MeshLambertMaterial({ color: color, map: map || null });
      m.name = name; mats[name] = m; createdMats.push(m); return m;
    }
    mat('concrete', '#7b818a', 'pbr', null, { rough: 0.92, metal: 0.02 });
    mat('wallMat', '#ffffff', 'pbr', T.wall, { rough: 0.82, metal: 0.08 });
    mat('floorMat', '#ffffff', 'pbr', T.floor, { rough: 0.88, metal: 0.05 });
    mat('steel', '#5a6470', 'pbr', null, { rough: 0.45, metal: 0.55 });
    mat('wood', '#ffffff', 'pbr', T.crate, { rough: 0.85, metal: 0.02 });
    mat('dark', '#20252c', 'pbr', null, { rough: 0.9, metal: 0.1 });
    mat('rack', '#ffffff', 'pbr', T.rack, { rough: 0.55, metal: 0.4 });
    mat('hazard', '#e0aa22', 'pbr', null, { rough: 0.6, metal: 0.2 });
    mat('barrelBlue', '#2f6ea8', 'pbr', null, { rough: 0.4, metal: 0.45 });
    mat('barrelRed', '#b8422f', 'pbr', null, { rough: 0.4, metal: 0.45 });
    mat('barrelYellow', '#d7a51e', 'pbr', null, { rough: 0.4, metal: 0.45 });
    mat('lamp', '#ffe0a0', 'basic');
    mat('sky', '#d3e8ff', 'basic');
    mat('glass', '#7fb6e0', 'basic');
    mat('beacon', '#ff9d2e', 'basic');
    mat('siteGlow', '#ffd257', 'basic');

    function cMat(hex) {
      var k = 'c_' + hex;
      if (!mats[k]) { mats[k] = new THREE.MeshStandardMaterial({ color: hex, map: T.container, roughness: 0.55, metalness: 0.35 }); mats[k].name = k; createdMats.push(mats[k]); }
      return mats[k];
    }

    function freeze(mesh) {
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
    }

    function addBox(cx, y0, cz, w, h, d, material, opts) {
      opts = opts || {};
      var geo = new THREE.BoxGeometry(w, h, d);
      var mesh = new THREE.Mesh(geo, typeof material === 'string' ? mats[material] : material);
      mesh.position.set(cx, y0 + h / 2, cz);
      if (opts.ry) mesh.rotation.y = opts.ry;
      mesh.castShadow = opts.cast !== false;
      mesh.receiveShadow = opts.receive !== false;
      scene.add(mesh);
      freeze(mesh);
      if (opts.collide !== false) {
        colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minY: y0, maxY: y0 + h, minZ: cz - d / 2, maxZ: cz + d / 2, tall: (y0 + h) > 1.45, mesh: mesh });
      }
      return mesh;
    }
    function addCyl(cx, y0, cz, r, h, material, seg) {
      var mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 10), typeof material === 'string' ? mats[material] : material);
      mesh.position.set(cx, y0 + h / 2, cz);
      mesh.castShadow = true; mesh.receiveShadow = true;
      scene.add(mesh); freeze(mesh);
      colliders.push({ minX: cx - r * 0.86, maxX: cx + r * 0.86, minY: y0, maxY: y0 + h, minZ: cz - r * 0.86, maxZ: cz + r * 0.86, tall: (y0 + h) > 1.45, mesh: mesh });
      return mesh;
    }
    function decor(mesh, cast) {
      mesh.castShadow = !!cast; mesh.receiveShadow = false;
      scene.add(mesh); freeze(mesh); return mesh;
    }

    // ---------- الأرضية والسقف ----------
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 36), mats.floorMat);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 0);
    floor.receiveShadow = true; scene.add(floor); freeze(floor);

    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(48, 36), mats.dark);
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 8, 0); scene.add(ceil); freeze(ceil);

    // جوائز السقف (جمالية)
    for (var bx = -20; bx <= 20; bx += 8) {
      var beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.35, 36), mats.steel);
      beam.position.set(bx, 7.35, 0); decor(beam, false);
    }
    for (var bz = -15; bz <= 15; bz += 10) {
      var beam2 = new THREE.Mesh(new THREE.BoxGeometry(48, 0.14, 0.3), mats.steel);
      beam2.position.set(0, 7.0, bz); decor(beam2, false);
    }
    // مناور ضوء (لافتات سقف)
    [[-10, -8], [10, -8], [-10, 8], [10, 8], [0, 0]].forEach(function (p) {
      var sky = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 2.6), mats.sky);
      sky.rotation.x = Math.PI / 2; sky.position.set(p[0], 7.75, p[1]); decor(sky, false);
    });

    // ---------- الجدران ----------
    addBox(0, 0, -18, 48.8, 8, 0.8, 'wallMat', { cast: false });
    addBox(0, 0, 18, 48.8, 8, 0.8, 'wallMat', { cast: false });
    addBox(-24, 0, 0, 0.8, 8, 36.8, 'wallMat', { cast: false });
    addBox(24, 0, 0, 0.8, 8, 36.8, 'wallMat', { cast: false });

    // خطوط أمان على الجدران (جمالية)
    [[0, 2.2, -17.58, 48, 0.35, 0.04], [0, 2.2, 17.58, 48, 0.35, 0.04]].forEach(function (b) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(b[3], b[4], b[5]), mats.hazard);
      m.position.set(b[0], b[1], b[2]); decor(m, false);
    });

    // ---------- حاويات الشحن ----------
    addBox(-5, 0, -1.75, 6, 2.6, 2.5, cMat(0x2f6a9c));        // A
    addBox(-5, 2.6, -1.85, 5, 2.6, 2.3, cMat(0xa04a38));      // A فوق
    addBox(5, 0, 2.25, 6, 2.6, 2.5, cMat(0xc07424));          // B
    addBox(0, 0, -8.25, 2.4, 2.6, 5.5, cMat(0x377a57));       // C
    addBox(-15.75, 0, 6.5, 2.5, 2.6, 7, cMat(0x3d728a));      // D
    addBox(15.75, 0, -6.5, 2.5, 2.6, 7, cMat(0x56616f));      // E
    addBox(13, 0, 10.25, 4, 2.6, 2.5, cMat(0xb08a22));        // F
    addBox(-13, 0, -10.75, 4, 2.6, 2.5, cMat(0xa04a38));      // G

    // ---------- صناديق خشب ----------
    function crate(x, z, y0, s) {
      s = s || 1.2;
      addBox(x, y0 || 0, z, s, s, s, 'wood');
    }
    crate(2.6, -4.6); crate(-3.6, 4.6); crate(-3.6, 4.6, 1.2); crate(9, -5.0); crate(9.5, -6.2);
    crate(7.6, -4.4); crate(-9.2, 8.2); crate(-9.2, 8.2, 1.2); crate(-10.4, 8.2);
    crate(17.5, 14.5); crate(17.5, 13.2); crate(-17.5, -15); crate(17.8, 15.8, 1.2);
    crate(-19, 13.5); crate(12.5, -12.5); crate(12.5, -12.5, 1.2);

    // ---------- رفوف صناعية ----------
    function rack(x, z, w, d, h) {
      h = h || 4.2;
      addBox(x, 0, z, w, h, d, 'rack');
      var along = w < d ? 'z' : 'x';
      for (var lvl = 0; lvl < 3; lvl++) {
        var board = new THREE.Mesh(new THREE.BoxGeometry(along === 'z' ? w + 0.12 : w - 0.04, 0.08, along === 'z' ? d - 0.04 : d + 0.12), mats.steel);
        board.position.set(x, 0.45 + lvl * 1.35, z); decor(board, true);
        for (var k = 0; k < 3; k++) {
          if (Math.random() < 0.55) continue;
          var bw = 0.5 + Math.random() * 0.4, bd = 0.5 + Math.random() * 0.4, bh = 0.4 + Math.random() * 0.6;
          var boxm = new THREE.Mesh(new THREE.BoxGeometry(along === 'z' ? Math.min(w * 0.8, bw) : bw, bh, along === 'z' ? bd : Math.min(d * 0.8, bd)), mats.wood);
          var off = (k - 1) * (along === 'z' ? d * 0.28 : w * 0.28);
          boxm.position.set(x + (along === 'x' ? off : 0), 0.5 + lvl * 1.35 + bh / 2, z + (along === 'z' ? off : 0));
          decor(boxm, true);
        }
      }
    }
    rack(-21.8, -6, 1.0, 7); rack(-21.8, 9, 1.0, 5); rack(21.8, 2, 1.0, 8); rack(21.8, -12, 1.0, 4);
    rack(9, -16.2, 6, 1.0); rack(-10, 16.2, 6, 1.0);

    // ---------- أعمدة ----------
    [[-10, -7], [10, -7], [-10, 7], [10, 7], [-16, -2], [16, 3]].forEach(function (p) {
      addBox(p[0], 0, p[1], 0.55, 8, 0.55, 'steel');
    });

    // ---------- رافعة شوكية ----------
    (function () {
      var fx = 4.2, fz = 7.2;
      addBox(fx, 0, fz, 1.3, 1.1, 2.0, 'hazard');
      addBox(fx, 1.1, fz + 0.3, 1.15, 1.1, 1.0, 'dark');
      addBox(fx, 0, fz - 1.15, 1.2, 2.7, 0.22, 'steel');
      addBox(fx, 0.12, fz - 1.6, 1.1, 0.1, 0.9, 'steel');
      addBox(fx, 1.9, fz + 0.15, 1.05, 0.12, 1.1, 'dark');
    })();

    // ---------- براميل ----------
    [['barrelBlue', -1.6, 3.4], ['barrelRed', 8.6, -1.2], ['barrelYellow', -11.5, -4.2], ['barrelBlue', 12.2, -8.2],
     ['barrelRed', -6.3, 11.2], ['barrelYellow', 17.4, 11.9], ['barrelBlue', -18.4, -3.4], ['barrelRed', 18.0, -1.0]].forEach(function (b) {
      addCyl(b[1], 0, b[2], 0.33, 1.05, b[0], 12);
    });

    // ---------- حواجز خرسانية ----------
    function barrier(x, z, alongZ) {
      addBox(x, 0, z, alongZ ? 0.5 : 2.4, 1.0, alongZ ? 2.4 : 0.5, 'concrete');
      var stripe = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.52 : 2.42, 0.16, alongZ ? 2.42 : 0.52), mats.hazard);
      stripe.position.set(x, 0.86, z); decor(stripe, false);
    }
    barrier(-4.5, 9.5, false); barrier(4.5, -9.8, false); barrier(-15, 0.8, true); barrier(16.5, 1.2, true);
    barrier(-8, 13.5, false); barrier(8.5, 13.5, false); barrier(-8.5, -13.5, false); barrier(8.5, -13.5, false);

    // ---------- موقعا القنبلة A / B ----------
    var sites = {
      A: { id: 'A', x: -14.5, z: 12.2, r: 3.1 },
      B: { id: 'B', x: 15.2, z: 5.4, r: 3.1 }
    };
    // أرضية الموقع + حرف
    Object.keys(sites).forEach(function (k) {
      var s = sites[k];
      var tex = T.site(k);
      var m = new THREE.Mesh(new THREE.PlaneGeometry(s.r * 2, s.r * 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(s.x, 0.02, s.z);
      scene.add(m); freeze(m);
      // أعمدة زوايا + منارة
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
        var post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), mats.steel);
        post.position.set(s.x + c[0] * (s.r - 0.2), 0.45, s.z + c[1] * (s.r - 0.2));
        post.castShadow = true; scene.add(post); freeze(post);
        var beacon = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.17), mats.beacon);
        beacon.position.set(s.x + c[0] * (s.r - 0.2), 0.96, s.z + c[1] * (s.r - 0.2));
        scene.add(beacon); freeze(beacon);
      });
      // غطاء داخل الموقع
      var cover = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 0.6), mats.wood);
      cover.position.set(s.x + (k === 'A' ? 1.7 : -1.8), 0.575, s.z + (k === 'A' ? -1.6 : 1.5));
      cover.rotation.y = k === 'A' ? 0.4 : -0.5;
      cover.castShadow = true; cover.receiveShadow = true; scene.add(cover); cover.updateMatrix(); cover.matrixAutoUpdate = false;
      colliders.push({ minX: cover.position.x - 0.95, maxX: cover.position.x + 0.95, minY: 0, maxY: 1.15, minZ: cover.position.z - 0.8, maxZ: cover.position.z + 0.8, tall: false, mesh: cover });
    });

    // ---------- الإضاءة ----------
    var hemi = new THREE.HemisphereLight(0xd6e8ff, 0x33383f, 0.82); scene.add(hemi);
    var sun = new THREE.DirectionalLight(0xfff0d8, 0.85);
    sun.position.set(14, 24, 10);
    sun.castShadow = false;
    sun.shadow.mapSize.width = 1024; sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.left = -26; sun.shadow.camera.right = 26;
    sun.shadow.camera.top = 22; sun.shadow.camera.bottom = -22;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 70;
    sun.shadow.bias = -0.0012;
    scene.add(sun);
    scene.add(sun.target);
    var lamps = [[-12, -8], [12, -8], [-12, 8], [12, 8], [0, 0]];
    lamps.forEach(function (p) {
      var pl = new THREE.PointLight(0xffc27a, 0.75, 26, 2); pl.position.set(p[0], 5.6, p[1]); scene.add(pl); pointLights.push(pl);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), mats.lamp); bulb.position.set(p[0], 6.3, p[1]); decor(bulb, false);
      var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 4), mats.dark); cord.position.set(p[0], 7.15, p[1]); decor(cord, false);
    });

    // ---------- نقاط التوزّع ----------
    var spawns = {
      0: [{ x: -6, z: 14, yaw: 0 }, { x: 0, z: 15.2, yaw: 0 }, { x: 6, z: 14, yaw: 0 }],
      1: [{ x: -6, z: -14, yaw: Math.PI }, { x: 0, z: -15.2, yaw: Math.PI }, { x: 6, z: -14, yaw: Math.PI }]
    };

    // نقاط تجوّل للبوتات (أرض مفتوحة)
    var nav = [
      { x: -12, z: 12 }, { x: 0, z: 9.5 }, { x: 12, z: 12.5 }, { x: -12, z: -12.5 }, { x: 0, z: -13.2 },
      { x: 10.2, z: -11.4 }, { x: -12.5, z: 0.5 }, { x: 0.2, z: 0.2 }, { x: 12, z: 0.8 }, { x: -12, z: 4.5 },
      { x: 11.8, z: 5.2 }, { x: -6.5, z: -7.2 }, { x: 6.5, z: -7.5 }, { x: -20.5, z: 11.6 }, { x: 19.5, z: -14 },
      { x: 0.2, z: 6.4 }, { x: 10.2, z: 5.4 }, { x: -10.2, z: -13.2 }, { x: -6.2, z: 12.2 }, { x: 6.4, z: 12.4 },
      { x: 19, z: 9.5 }, { x: -20.5, z: -14 }, { x: 20.5, z: 15 }, { x: -4, z: -5.2 }, { x: 4.2, z: -3.2 },
      { x: -14.5, z: 12.2 }, { x: 15.2, z: 5.4 }, { x: -14.5, z: 14.2 }, { x: 15.2, z: 7.6 }
    ];

    // ---------- دوال التصادم ----------
    var STEP = 0.45;
    function overlapsXZ(x, z, r, b) {
      return x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ;
    }
    function resolveMove(x, z, y, r, h, dx, dz) {
      var nx = x + dx, i, b;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (b.maxY <= y + STEP + 0.001) continue;
        if (b.minY >= y + h) continue;
        if (overlapsXZ(nx, z, r, b)) nx = dx > 0 ? Math.min(nx, b.minX - r - 0.001) : Math.max(nx, b.maxX + r + 0.001);
      }
      var nz = z + dz;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (b.maxY <= y + STEP + 0.001) continue;
        if (b.minY >= y + h) continue;
        if (overlapsXZ(nx, nz, r, b)) nz = dz > 0 ? Math.min(nz, b.minZ - r - 0.001) : Math.max(nz, b.maxZ + r + 0.001);
      }
      nx = Math.max(-23.2, Math.min(23.2, nx));
      nz = Math.max(-17.2, Math.min(17.2, nz));
      return [nx, nz];
    }
    function groundAt(x, z, y, r) {
      var g = 0, i, b;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (b.maxY > y + STEP + 0.06) continue;
        if (overlapsXZ(x, z, r * 0.62, b)) { if (b.maxY > g) g = b.maxY; }
      }
      return g;
    }
    // هل نقطة داخل صندوق صلب؟
    function solidAt(x, y, z, pad) {
      pad = pad || 0;
      for (var i = 0; i < colliders.length; i++) {
        var b = colliders[i];
        if (x > b.minX - pad && x < b.maxX + pad && y > b.minY && y < b.maxY + pad && z > b.minZ - pad && z < b.maxZ + pad) return b;
      }
      return null;
    }
    function raycast(ox, oy, oz, dx, dy, dz, maxT) {
      var best = maxT, hit = false, hitBox = null;
      for (var i = 0; i < colliders.length; i++) {
        var b = colliders[i];
        var tmin = 0, tmax = best, t1, t2, tmp, ok = true;
        if (Math.abs(dx) < 1e-9) { if (ox < b.minX || ox > b.maxX) ok = false; }
        else { t1 = (b.minX - ox) / dx; t2 = (b.maxX - ox) / dx; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        if (ok) {
          if (Math.abs(dy) < 1e-9) { if (oy < b.minY || oy > b.maxY) ok = false; }
          else { t1 = (b.minY - oy) / dy; t2 = (b.maxY - oy) / dy; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        }
        if (ok) {
          if (Math.abs(dz) < 1e-9) { if (oz < b.minZ || oz > b.maxZ) ok = false; }
          else { t1 = (b.minZ - oz) / dz; t2 = (b.maxZ - oz) / dz; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        }
        if (ok && tmin < best) { best = tmin; hit = true; hitBox = b; }
      }
      return hit ? { t: best, box: hitBox } : null;
    }
    function losClear(ax, ay, az, bx, by, bz) {
      var dx = bx - ax, dy = by - ay, dz = bz - az;
      var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 0.001) return true;
      dx /= len; dy /= len; dz /= len;
      for (var i = 0; i < colliders.length; i++) {
        var b = colliders[i];
        if (!b.tall) continue;
        var tmin = 0, tmax = len - 0.05, t1, t2, tmp, ok = true;
        if (Math.abs(dx) < 1e-9) { if (ax < b.minX || ax > b.maxX) ok = false; }
        else { t1 = (b.minX - ax) / dx; t2 = (b.maxX - ax) / dx; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        if (ok) {
          if (Math.abs(dy) < 1e-9) { if (ay < b.minY || ay > b.maxY) ok = false; }
          else { t1 = (b.minY - ay) / dy; t2 = (b.maxY - ay) / dy; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        }
        if (ok) {
          if (Math.abs(dz) < 1e-9) { if (az < b.minZ || az > b.maxZ) ok = false; }
          else { t1 = (b.minZ - az) / dz; t2 = (b.maxZ - az) / dz; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        }
        if (ok) return false;
      }
      return true;
    }

    // جودة الإضاءة/الظلال
    function setQuality(q) {
      if (q === 'high') {
        sun.intensity = 1.0; hemi.intensity = 0.72;
        pointLights.forEach(function (l) { l.visible = true; l.intensity = 0.8; });
      } else if (q === 'low') {
        sun.intensity = 0.7; hemi.intensity = 0.95;
        pointLights.forEach(function (l, i) { l.visible = i < 2; l.intensity = 0.6; });
      } else {
        sun.intensity = 0.85; hemi.intensity = 0.82;
        pointLights.forEach(function (l, i) { l.visible = i < 3; l.intensity = 0.7; });
      }
    }
    function setShadows(on) {
      sun.castShadow = !!on;
      createdMats.forEach(function (m) { m.needsUpdate = true; });
    }

    return {
      colliders: colliders, spawns: spawns, nav: nav, bounds: { minX: -24, maxX: 24, minZ: -18, maxZ: 18 },
      resolveMove: resolveMove, groundAt: groundAt, raycast: raycast, losClear: losClear, solidAt: solidAt, STEP: STEP,
      sun: sun, hemi: hemi, sites: sites, pointLights: pointLights, setQuality: setQuality, setShadows: setShadows,
      siteAt: function (x, z) {
        for (var k in sites) { var s = sites[k]; if ((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z) <= s.r * s.r) return s; }
        return null;
      }
    };
  };
})();
