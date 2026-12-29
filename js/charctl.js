// ستريك سوريا — v0.5: Character Controller (movement + collision + stairs/ramps)
// يعتمد على world.colliders (AABB) و world.ramps (اختياري) و world.bounds.
// الفكرة: تسريع/تباطؤ حقيقي، جاذبية، قفز بكويت/بفر، انحناء مع فحص السقف،
// صعود درج/منحدر فقط وهو واقف على الأرض (بلا تسلّق بالهواء)، بلا اختراق أو سقوط تحت الأرض.
(function () {
  'use strict';
  var DEFAULTS = {
    radius: 0.36, height: 1.8, crouchHeight: 1.15,
    step: 0.35, grav: 24, jumpV: 7.7, maxFall: 26,
    walk: 2.3, run: 4.4, sprint: 6.1, crouchSpeed: 2.0,
    accel: 42, decel: 46, airAccel: 11, airDrag: 1.6,
    snap: 0.30, coyote: 0.10, jumpBuffer: 0.12
  };

  function overlapsXZ(x, z, r, b) {
    return x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ;
  }
  function rampHeight(r, x, z) {
    if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) return -Infinity;
    var t = r.axis === 'x' ? (x - r.minX) / Math.max(1e-6, r.maxX - r.minX) : (z - r.minZ) / Math.max(1e-6, r.maxZ - r.minZ);
    if (t < 0) t = 0; if (t > 1) t = 1;
    return r.y0 + (r.y1 - r.y0) * t;
  }
  // أعلى سطح تحت القدمين (أرضية 0 + صناديق + منحدرات) بشرط ألا يتجاوز yTop
  function highestBelow(w, x, z, r, yTop) {
    var g = 0, i, b;
    var rr = r * 0.62;
    var cols = w.colliders || [];
    for (i = 0; i < cols.length; i++) {
      b = cols[i];
      if (b.maxY > yTop + 0.001) continue;
      if (b.maxY <= g) continue;
      if (overlapsXZ(x, z, rr, b)) g = b.maxY;
    }
    var ramps = w.ramps || [];
    for (i = 0; i < ramps.length; i++) {
      var h = rampHeight(ramps[i], x, z);
      if (h > -1e8 && h <= yTop + 0.001 && h > g) g = h;
    }
    return g;
  }
  // أي صندوق يلامس الجسم (فوق خط الأرضية) عند نقطة معينة؟
  function blockedAt(w, x, z, y, r, h) {
    var lo = y + 0.08, hi = y + h - 0.02, cols = w.colliders || [], i, b;
    for (i = 0; i < cols.length; i++) {
      b = cols[i];
      if (b.maxY <= lo || b.minY >= hi) continue;
      if (overlapsXZ(x, z, r, b)) return b;
    }
    return null;
  }
  // انزلاق على محورين (X ثم Z). stepAllow>0: الصناديق القابلة للصعود (≤ step) ما تسدّ الطريق (بس إذا في مساحة للرأس)
  function slide(w, x, z, y, r, h, dx, dz, stepAllow) {
    var lo = y + 0.08, hi = y + h - 0.02, cols = w.colliders || [], i, b;
    var nx = x + dx, nz = z + dz, hitX = false, hitZ = false;
    var canStep = stepAllow && stepAllow > 0;
    function blocks(bb, px, pz) {
      if (bb.maxY <= lo || bb.minY >= hi) return false;
      if (canStep && bb.maxY - y > 0.04 && bb.maxY - y <= stepAllow + 0.02) {
        // لازم يكون في مساحة للرأس فوق الصندوق
        if (!blockedAt(w, px, pz, bb.maxY + 0.01, r * 0.9, h)) return false;
      }
      return true;
    }
    for (i = 0; i < cols.length; i++) {
      b = cols[i];
      if (!blocks(b, nx, z)) continue;
      if (overlapsXZ(nx, z, r, b)) {
        nx = dx > 0 ? Math.min(nx, b.minX - r - 0.002) : Math.max(nx, b.maxX + r + 0.002);
        hitX = true;
      }
    }
    for (i = 0; i < cols.length; i++) {
      b = cols[i];
      if (!blocks(b, nx, nz)) continue;
      if (overlapsXZ(nx, nz, r, b)) {
        nz = dz > 0 ? Math.min(nz, b.minZ - r - 0.002) : Math.max(nz, b.maxZ + r + 0.002);
        hitZ = true;
      }
    }
    var bd = w.bounds;
    if (bd) {
      if (nx < bd.minX + r) { nx = bd.minX + r; hitX = true; }
      if (nx > bd.maxX - r) { nx = bd.maxX - r; hitX = true; }
      if (nz < bd.minZ + r) { nz = bd.minZ + r; hitZ = true; }
      if (nz > bd.maxZ - r) { nz = bd.maxZ - r; hitZ = true; }
    }
    return { x: nx, z: nz, hitX: hitX, hitZ: hitZ };
  }

  function create(world, opts) {
    var o = {};
    for (var k in DEFAULTS) o[k] = (opts && opts[k] !== undefined) ? opts[k] : DEFAULTS[k];
    var c = {
      world: world, cfg: o, radius: o.radius, height: o.height, crouching: false,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      grounded: true, groundY: 0, coyote: 0, jumpBuf: 0, jumpHeld: false,
      speed: 0, moveFrac: 0, yaw: 0, airTime: 0, landT: 0, landImpact: 0,
      hitWall: false, stepUpSmooth: 0
    };
    c.teleport = function (x, y, z) {
      c.x = x; c.y = y; c.z = z; c.vx = c.vy = c.vz = 0; c.grounded = true; c.airTime = 0;
      c.groundY = highestBelow(world, x, z, c.radius, y + 0.05);
      c.y = Math.max(c.y, c.groundY);
    };
    c.eyeHeight = function () { return c.crouching ? o.crouchHeight + 0.02 : o.height - 0.2; };
    c.heightNow = function () { return c.crouching ? o.crouchHeight : c.height; };

    // cmd: { mx, mz (اتجاه الإرادة في العالم، غير مطبيع), mag (0..1 قوة العصا/المشي), sprint, crouch, jump (edge), jumpHeld }
    c.update = function (dt, cmd) {
      if (dt > 0.05) dt = 0.05; // حماية من قفزات الإطارات
      cmd = cmd || {};
      var w = world, r = c.radius;
      // ---- انحناء ----
      var wantCrouch = !!cmd.crouch;
      if (wantCrouch && !c.crouching) { c.crouching = true; }
      else if (!wantCrouch && c.crouching) {
        // لا تقف إذا في سقف فوقك
        if (!blockedAt(w, c.x, c.z, c.y, r * 0.9, o.height)) c.crouching = false;
      } else if (c.crouching) {
        // إذا صار في سقف وضغط الوقوف: اضل منحني
        if (!blockedAt(w, c.x, c.z, c.y, r * 0.9, o.height) && !wantCrouch && cmd.forceStand) c.crouching = false;
      }
      var h = c.crouching ? o.crouchHeight : o.height;

      // ---- اتجاه الإرادة وسرعتها ----
      var mx = cmd.mx || 0, mz = cmd.mz || 0;
      var ml = Math.sqrt(mx * mx + mz * mz);
      var wish = 0;
      if (ml > 0.001) {
        if (ml < 0.001) wish = 0; else wish = (cmd.mag !== undefined ? cmd.mag : Math.min(1, ml));
        mx /= ml; mz /= ml;
      }
      var speedMul = cmd.speedMul || 1;
      var maxSp;
      if (c.crouching) maxSp = o.crouchSpeed;
      else if (wish < 0.55) maxSp = o.walk;
      else maxSp = cmd.sprint ? o.sprint : o.run;
      maxSp *= speedMul;
      var tvx = mx * maxSp * (wish > 0 ? 1 : 0), tvz = mz * maxSp * (wish > 0 ? 1 : 0);

      // ---- تسارع / تباطؤ ----
      var grounded = c.grounded;
      if (wish > 0.01) {
        var rate = grounded ? o.accel : o.airAccel;
        var dvx = tvx - c.vx, dvz = tvz - c.vz, dl = Math.sqrt(dvx * dvx + dvz * dvz), stepV = rate * dt;
        if (dl > stepV && dl > 0.0001) { dvx *= stepV / dl; dvz *= stepV / dl; }
        c.vx += dvx; c.vz += dvz;
      } else {
        var rate2 = grounded ? o.decel : o.airDrag;
        var sp0 = Math.sqrt(c.vx * c.vx + c.vz * c.vz);
        if (sp0 > 0.0001) {
          var ns = Math.max(0, sp0 - rate2 * dt);
          c.vx *= ns / sp0; c.vz *= ns / sp0;
        }
      }

      // ---- قفز (buffer + coyote) ----
      if (cmd.jump) c.jumpBuf = o.jumpBuffer; else c.jumpBuf = Math.max(0, c.jumpBuf - dt);
      c.coyote = c.grounded ? o.coyote : Math.max(0, c.coyote - dt);
      if (c.jumpBuf > 0 && c.coyote > 0) {
        c.vy = o.jumpV * (cmd.jumpMul || 1);
        c.grounded = false; c.coyote = 0; c.jumpBuf = 0; c.airTime = 0;
        if (c.crouching && !blockedAt(w, c.x, c.z, c.y, r * 0.9, o.height)) c.crouching = false;
      }
      c.jumpHeld = !!cmd.jumpHeld;

      // ---- حركة أفقية مع انزلاق + صعود درج (الصناديق ≤ step تُتخطّى وهو على الأرض فقط) ----
      var dx = c.vx * dt, dz = c.vz * dt;
      var res = slide(w, c.x, c.z, c.y, r, h, dx, dz, c.grounded ? o.step : 0);
      if (res.x !== c.x + dx) { if (res.hitX && dx !== 0) c.vx = 0; }
      if (res.z !== c.z + dz) { if (res.hitZ && dz !== 0) c.vz = 0; }
      c.x = res.x; c.z = res.z;
      c.hitWall = !!(res.hitX || res.hitZ);

      // ---- جاذبية / أرض / سقف ----
      var grav = o.grav;
      if (!c.grounded) {
        // قفزة متغيرة الارتفاع: إذا ترك زر القفز بدري وهو صاعد
        if (c.vy > 2.6 && !c.jumpHeld) grav *= 2.1;
        c.vy -= grav * dt;
        if (c.vy < -o.maxFall) c.vy = -o.maxFall;
        var ny = c.y + c.vy * dt;
        // سقف
        if (c.vy > 0) {
          var cols = w.colliders || [], i, b, top = c.y + h;
          for (i = 0; i < cols.length; i++) {
            b = cols[i];
            if (b.minY >= top - 0.01 && b.minY < ny + h && overlapsXZ(c.x, c.z, r * 0.9, b)) {
              ny = Math.min(ny, b.minY - h); c.vy = 0;
            }
          }
        }
        var g = highestBelow(w, c.x, c.z, r, Math.max(c.y, ny) + 0.001);
        if (ny <= g) {
          c.landImpact = Math.max(0, -c.vy / 9);
          c.y = g; c.vy = 0; c.grounded = true; c.airTime = 0; c.landT = 0.18;
          c.groundY = g;
        } else {
          c.y = ny; c.grounded = false; c.airTime += dt; c.groundY = g;
        }
      } else {
        // ملتصق بالأرض: اقبض على الدرج/المنحدر النازل، وافتح النزول إذا انتهت الحافة
        var g2 = highestBelow(w, c.x, c.z, r, c.y + Math.max(o.snap, o.step) + 0.001);
        if (g2 >= c.y - o.snap) {
          c.y = g2; c.vy = 0; c.groundY = g2; c.airTime = 0;
        } else {
          // حافة: ابدأ السقوط
          c.grounded = false; c.vy = 0; c.airTime = 0; c.groundY = g2;
        }
      }
      // حماية: لا تحت الأرض أبداً
      if (c.y < 0) { c.y = 0; c.vy = 0; c.grounded = true; }

      // ---- قياسات للأنيميشن ----
      c.speed = Math.sqrt(c.vx * c.vx + c.vz * c.vz);
      c.moveFrac = Math.min(1.4, c.speed / (o.run * speedMul));
      c.maxSpeed = maxSp;
      c.wish = wish;
      c.landT = Math.max(0, c.landT - dt);
      c.stepUpSmooth = Math.max(0, (c.stepUpSmooth || 0) * Math.exp(-14 * dt));
      return c;
    };
    return c;
  }

  function groundAt(world, x, z, y, radius) {
    return highestBelow(world, x, z, radius || 0.36, (y === undefined ? 1e9 : y + 0.06));
  }

  window.CharCtl = { create: create, groundAt: groundAt, highestBelow: highestBelow, slide: slide, blockedAt: blockedAt };
})();
