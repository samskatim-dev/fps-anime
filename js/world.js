// خريطة المستودع الصناعي + التصادم (صناديق AABB)
(function () {
  'use strict';

  function canvasTex(w, h, draw, rx, ry) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (rx) t.repeat.set(rx, ry || rx);
    return t;
  }

  function makeTextures() {
    var T = {};
    T.floor = canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = '#4a4f57'; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 900; i++) {
        g.fillStyle = 'rgba(' + (30 + Math.random() * 60 | 0) + ',' + (34 + Math.random() * 60 | 0) + ',' + (40 + Math.random() * 60 | 0) + ',.16)';
        g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 2 + Math.random() * 5);
      }
      g.strokeStyle = 'rgba(20,22,26,.55)'; g.lineWidth = 2;
      g.strokeRect(1, 1, w - 2, h - 2);
      g.strokeStyle = 'rgba(255,210,40,.28)'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w * 0.35, h / 2); g.stroke();
    }, 12, 9);
    T.wall = canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = '#5b6572'; g.fillRect(0, 0, w, h);
      for (var y = 0; y < h; y += 32) {
        g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, y, w, 3);
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(0, y + 3, w, 2);
      }
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, h - 46, w, 46);
    }, 8, 2);
    T.container = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      for (var x = 0; x < w; x += 8) {
        g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 3, h);
        g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x + 3, 0, 2, h);
      }
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
    }, 2, 1);
    T.crate = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#9a6b3a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#6b4723'; g.lineWidth = 5;
      for (var y = 0; y <= h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.strokeRect(4, 4, w - 8, h - 8);
      g.beginPath(); g.moveTo(4, 4); g.lineTo(w - 4, h - 4); g.moveTo(w - 4, 4); g.lineTo(4, h - 4); g.stroke();
    }, 1, 1);
    T.rack = canvasTex(64, 64, function (g, w, h) {
      g.fillStyle = '#39424d'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,180,40,.55)'; g.fillRect(0, 0, w, 8);
    }, 1, 1);
    return T;
  }

  window.buildWarehouse = function (scene) {
    var T = makeTextures();
    var colliders = [];
    var mats = {};
    mat('concrete', '#5a6068', 'lambert');
    mat('wallMat', '#ffffff', 'lambert', T.wall);
    mat('floorMat', '#ffffff', 'lambert', T.floor);
    mat('steel', '#3c444e', 'phong', null, 0.25);
    mat('wood', '#ffffff', 'lambert', T.crate);
    mat('dark', '#20252c', 'lambert');
    mat('rack', '#ffffff', 'lambert', T.rack);
    mat('hazard', '#d7a41d', 'lambert');
    mat('barrelBlue', '#2f5f8f', 'phong', null, 0.3);
    mat('barrelRed', '#9c3a2c', 'phong', null, 0.3);
    mat('barrelYellow', '#c79a1e', 'phong', null, 0.3);
    mat('lamp', '#ffe0a0', 'basic');
    mat('sky', '#cfe6ff', 'basic');
    mat('glass', '#7fb6e0', 'basic');

    function mat(name, color, kind, map, shin) {
      var m;
      if (kind === 'basic') m = new THREE.MeshBasicMaterial({ color: color });
      else if (kind === 'phong') m = new THREE.MeshPhongMaterial({ color: color, map: map || null, shininess: shin ? shin * 100 : 20, specular: 0x333333 });
      else m = new THREE.MeshLambertMaterial({ color: color, map: map || null });
      m.name = name; mats[name] = m; return m;
    }
    function cMat(hex) {
      var k = 'c_' + hex;
      if (!mats[k]) { mats[k] = new THREE.MeshPhongMaterial({ color: hex, map: T.container, shininess: 22, specular: 0x222222 }); mats[k].name = k; }
      return mats[k];
    }

    function addBox(cx, y0, cz, w, h, d, material, opts) {
      opts = opts || {};
      var geo = new THREE.BoxGeometry(w, h, d);
      var mesh = new THREE.Mesh(geo, typeof material === 'string' ? mats[material] : material);
      mesh.position.set(cx, y0 + h / 2, cz);
      if (opts.ry) mesh.rotation.y = opts.ry;
      if (opts.noShadow !== true) { mesh.castShadow = false; mesh.receiveShadow = false; }
      scene.add(mesh);
      if (opts.collide !== false) {
        colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minY: y0, maxY: y0 + h, minZ: cz - d / 2, maxZ: cz + d / 2, tall: (y0 + h) > 1.45, mesh: mesh });
      }
      return mesh;
    }
    function addCyl(cx, y0, cz, r, h, material, seg) {
      var mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 10), typeof material === 'string' ? mats[material] : material);
      mesh.position.set(cx, y0 + h / 2, cz);
      scene.add(mesh);
      colliders.push({ minX: cx - r * 0.86, maxX: cx + r * 0.86, minY: y0, maxY: y0 + h, minZ: cz - r * 0.86, maxZ: cz + r * 0.86, tall: (y0 + h) > 1.45, mesh: mesh });
      return mesh;
    }

    // ---------- الأرضية والسقف ----------
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(48, 36), mats.floorMat);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 0); scene.add(floor);

    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(48, 36), mats.dark);
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 8, 0); scene.add(ceil);

    // جوائز السقف (جمالية)
    for (var bx = -20; bx <= 20; bx += 8) {
      var beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.35, 36), mats.steel);
      beam.position.set(bx, 7.35, 0); scene.add(beam);
    }
    for (var bz = -15; bz <= 15; bz += 10) {
      var beam2 = new THREE.Mesh(new THREE.BoxGeometry(48, 0.14, 0.3), mats.steel);
      beam2.position.set(0, 7.0, bz); scene.add(beam2);
    }
    // مناور ضوء (لافتات سقف)
    [[-10, -8], [10, -8], [-10, 8], [10, 8], [0, 0]].forEach(function (p) {
      var sky = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 2.6), mats.sky);
      sky.rotation.x = Math.PI / 2; sky.position.set(p[0], 7.9, p[1]); scene.add(sky);
    });

    // ---------- الجدران ----------
    addBox(0, 0, -18, 48.8, 8, 0.8, 'wallMat');
    addBox(0, 0, 18, 48.8, 8, 0.8, 'wallMat');
    addBox(-24, 0, 0, 0.8, 8, 36.8, 'wallMat');
    addBox(24, 0, 0, 0.8, 8, 36.8, 'wallMat');

    // خطوط أمان على الجدران (جمالية)
    [[0, 2.2, -17.58, 48, 0.35, 0.04], [0, 2.2, 17.58, 48, 0.35, 0.04]].forEach(function (b) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(b[3], b[4], b[5]), mats.hazard);
      m.position.set(b[0], b[1], b[2]); scene.add(m);
    });

    // ---------- حاويات الشحن ----------
    addBox(-5, 0, -1.75, 6, 2.6, 2.5, cMat(0x2e5c86));        // A
    addBox(-5, 2.6, -1.85, 5, 2.6, 2.3, cMat(0x8c3d2f));      // A فوق
    addBox(5, 0, 2.25, 6, 2.6, 2.5, cMat(0xa8631f));          // B
    addBox(0, 0, -8.25, 2.4, 2.6, 5.5, cMat(0x2f6b4c));       // C
    addBox(-15.75, 0, 6.5, 2.5, 2.6, 7, cMat(0x35657a));      // D
    addBox(15.75, 0, -6.5, 2.5, 2.6, 7, cMat(0x4b5563));      // E
    addBox(13, 0, 10.25, 4, 2.6, 2.5, cMat(0x9a7a1c));        // F
    addBox(-13, 0, -10.75, 4, 2.6, 2.5, cMat(0x8c3d2f));      // G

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
      // أرفف بصرية
      var along = w < d ? 'z' : 'x';
      for (var lvl = 0; lvl < 3; lvl++) {
        var board = new THREE.Mesh(new THREE.BoxGeometry(along === 'z' ? w + 0.12 : w - 0.04, 0.08, along === 'z' ? d - 0.04 : d + 0.12), mats.steel);
        board.position.set(x, 0.45 + lvl * 1.35, z); scene.add(board);
        for (var k = 0; k < 3; k++) {
          if (Math.random() < 0.55) continue;
          var bw = 0.5 + Math.random() * 0.4, bd = 0.5 + Math.random() * 0.4, bh = 0.4 + Math.random() * 0.6;
          var boxm = new THREE.Mesh(new THREE.BoxGeometry(along === 'z' ? Math.min(w * 0.8, bw) : bw, bh, along === 'z' ? bd : Math.min(d * 0.8, bd)), mats.wood);
          var off = (k - 1) * (along === 'z' ? d * 0.28 : w * 0.28);
          boxm.position.set(x + (along === 'x' ? off : 0), 0.5 + lvl * 1.35 + bh / 2, z + (along === 'z' ? off : 0));
          scene.add(boxm);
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
      addBox(fx, 0, fz - 1.15, 1.2, 2.7, 0.22, 'steel');     // العمود الأمامي
      addBox(fx, 0.12, fz - 1.6, 1.1, 0.1, 0.9, 'steel');    // الشوكة
      addBox(fx, 1.9, fz + 0.15, 1.05, 0.12, 1.1, 'dark');   // السقف
    })();

    // ---------- براميل ----------
    [['barrelBlue', -1.6, 3.4], ['barrelRed', 8.6, -1.2], ['barrelYellow', -11.5, -4.2], ['barrelBlue', 12.2, -8.2],
     ['barrelRed', -6.3, 11.2], ['barrelYellow', 17.4, 11.9], ['barrelBlue', -18.4, -3.4], ['barrelRed', 18.0, -1.0]].forEach(function (b) {
      addCyl(b[1], 0, b[2], 0.33, 1.05, b[0], 10);
    });

    // ---------- حواجز خرسانية ----------
    function barrier(x, z, alongZ) {
      addBox(x, 0, z, alongZ ? 0.5 : 2.4, 1.0, alongZ ? 2.4 : 0.5, 'concrete');
      var stripe = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.52 : 2.42, 0.16, alongZ ? 2.42 : 0.52), mats.hazard);
      stripe.position.set(x, 0.86, z); scene.add(stripe);
    }
    barrier(-4.5, 9.5, false); barrier(4.5, -9.8, false); barrier(-15, 0.8, true); barrier(16.5, 1.2, true);
    barrier(-8, 13.5, false); barrier(8.5, 13.5, false); barrier(-8.5, -13.5, false); barrier(8.5, -13.5, false);

    // ---------- الإضاءة ----------
    var hemi = new THREE.HemisphereLight(0xcfe2ff, 0x2b3038, 0.95); scene.add(hemi);
    var sun = new THREE.DirectionalLight(0xfff1dc, 0.85); sun.position.set(14, 24, 10); scene.add(sun);
    var lamps = [[-12, -8], [12, -8], [-12, 8], [12, 8], [0, 0]];
    lamps.forEach(function (p, i) {
      var pl = new THREE.PointLight(0xffc27a, 0.75, 26, 2); pl.position.set(p[0], 5.6, p[1]); scene.add(pl);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), mats.lamp); bulb.position.set(p[0], 6.3, p[1]); scene.add(bulb);
      var cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 4), mats.dark); cord.position.set(p[0], 7.15, p[1]); scene.add(cord);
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
      { x: 19, z: 9.5 }, { x: -20.5, z: -14 }, { x: 20.5, z: 15 }, { x: -4, z: -5.2 }, { x: 4.2, z: -3.2 }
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
        if (b.maxY <= y + STEP + 0.001) continue;   // صناديق منخفضة: نطلع فوقها
        if (b.minY >= y + h) continue;               // فوق الرأس
        if (overlapsXZ(nx, z, r, b)) nx = dx > 0 ? Math.min(nx, b.minX - r - 0.001) : Math.max(nx, b.maxX + r + 0.001);
      }
      var nz = z + dz;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (b.maxY <= y + STEP + 0.001) continue;
        if (b.minY >= y + h) continue;
        if (overlapsXZ(nx, nz, r, b)) nz = dz > 0 ? Math.min(nz, b.minZ - r - 0.001) : Math.max(nz, b.maxZ + r + 0.001);
      }
      // حدود الخريطة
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
    // شعاع ضد كل صناديق الخريطة — يرجّع أقرب مسافة t أو -1
    function raycast(ox, oy, oz, dx, dy, dz, maxT) {
      var best = maxT, hit = false, hitBox = null;
      for (var i = 0; i < colliders.length; i++) {
        var b = colliders[i];
        var tmin = 0, tmax = best, t1, t2, tmp, ok = true;
        // x
        if (Math.abs(dx) < 1e-9) { if (ox < b.minX || ox > b.maxX) ok = false; }
        else { t1 = (b.minX - ox) / dx; t2 = (b.maxX - ox) / dx; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        // y
        if (ok) {
          if (Math.abs(dy) < 1e-9) { if (oy < b.minY || oy > b.maxY) ok = false; }
          else { t1 = (b.minY - oy) / dy; t2 = (b.maxY - oy) / dy; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        }
        // z
        if (ok) {
          if (Math.abs(dz) < 1e-9) { if (oz < b.minZ || oz > b.maxZ) ok = false; }
          else { t1 = (b.minZ - oz) / dz; t2 = (b.maxZ - oz) / dz; if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); if (tmin > tmax) ok = false; }
        }
        if (ok && tmin < best) { best = tmin; hit = true; hitBox = b; }
      }
      return hit ? { t: best, box: hitBox } : null;
    }
    // خط نظر بين نقطتين (يعبر إذا ما في صندوق طويل بينهم)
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

    return {
      colliders: colliders, spawns: spawns, nav: nav, bounds: { minX: -24, maxX: 24, minZ: -18, maxZ: 18 },
      resolveMove: resolveMove, groundAt: groundAt, raycast: raycast, losClear: losClear, STEP: STEP,
      sun: sun, hemi: hemi
    };
  };
})();
