// ستريك سوريا — v0.5: نظام الأنيميشن الهيكلي
// ١) مطابقة عظام عامة (slot mapping) لأي هيكل بشري بأي تسمية.
// ٢) إعادة استهداف (retarget) لمكتبة حركات حقيقية (KayKit / Quaternius) على هيكل الشخصية و"خبزها" كـAnimationClips.
// ٣) كونترولر أنيميشن بانتقالات crossfade + مزامنة سرعة القدم مع سرعة الحركة (بلا انزلاق).
(function () {
  'use strict';
  var THREE = null;
  function T() { return THREE || (THREE = window.THREE); }

  // ---------- خريطة العظام ----------
  var SLOT_KW = [
    ['upperchest', 'chest'], ['lowerarm', 'lowerArm'], ['forearm', 'lowerArm'], ['lowerleg', 'lowerLeg'],
    ['upperarm', 'upperArm'], ['upperleg', 'upperLeg'], ['shoulder', 'shoulder'], ['clavicle', 'shoulder'],
    ['abdomen', 'spine'], ['pelvis', 'hips'], ['spine', 'spine'], ['waist', 'spine'], ['chest', 'chest'],
    ['torso', 'chest'], ['thigh', 'upperLeg'], ['calf', 'lowerLeg'], ['shin', 'lowerLeg'], ['knee', 'lowerLeg'],
    ['ankle', 'foot'], ['foot', 'foot'], ['hand', 'hand'], ['wrist', 'hand'], ['elbow', 'lowerArm'],
    ['uparm', 'upperArm'], ['lowarm', 'lowerArm'], ['arm', 'upperArm'], ['leg', 'upperLeg'],
    ['neck', 'neck'], ['head', 'head'], ['hips', 'hips'], ['hip', 'hips']
  ];
  var SKIP_RE = /ik|pole|control|target|handslot|toe|roll|twist|weapon|prop|heel|end|nub|top|hair|skirt|cloth|breast|tail|ear|jaw|eye|mouth|finger|thumb|index|middle|ring|pinky|little/i;
  var SKIP_ANIME_LEAD = /newbone/i;

  function slotOf(name) {
    var raw = String(name || '');
    if (!raw) return null;
    if (SKIP_ANIME_LEAD.test(raw)) return null;
    var n = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!n || SKIP_RE.test(n)) return null;
    var best = null, bestLen = 0, bestIdx = 0;
    for (var i = 0; i < SLOT_KW.length; i++) {
      var kw = SLOT_KW[i][0], idx = n.indexOf(kw);
      if (idx >= 0 && kw.length > bestLen) { best = SLOT_KW[i][1]; bestLen = kw.length; bestIdx = idx; }
    }
    if (!best) return null;
    var pre = n.slice(0, bestIdx), suf = n.slice(bestIdx + bestLen);
    var side = '';
    if (pre === 'left' || pre === 'l' || suf === 'l' || suf === 'left') side = 'L';
    else if (pre === 'right' || pre === 'r' || suf === 'r' || suf === 'right') side = 'R';
    else if (/left/.test(pre)) side = 'L';
    else if (/right/.test(pre)) side = 'R';
    if (best === 'hips' || best === 'spine' || best === 'chest' || best === 'neck' || best === 'head') return best;
    return side ? best + side : null;
  }

  function collectBones(root) {
    var list = [];
    root.traverse(function (o) { if (o.isBone) list.push(o); });
    if (!list.length) root.traverse(function (o) { if (o.name && o.children && o.children.length && o.type !== 'Scene') list.push(o); });
    return list;
  }

  // slot -> bone (أول تطابق لكل slot) + سلسلة العمود الفقري: أول عظمة spine وأعلى واحدة chest
  function mapBones(root) {
    var bones = collectBones(root), map = {}, spineChain = [];
    for (var i = 0; i < bones.length; i++) {
      var s = slotOf(bones[i].name);
      if (!s) continue;
      if (s === 'spine' || s === 'chest') { spineChain.push([bones[i], s]); continue; }
      if (!map[s]) map[s] = bones[i];
    }
    var hasChest = false;
    for (var k = 0; k < spineChain.length; k++) if (spineChain[k][1] === 'chest') hasChest = true;
    if (spineChain.length) {
      map.spine = spineChain[0][0];
      if (hasChest) {
        for (var k2 = 0; k2 < spineChain.length; k2++) if (spineChain[k2][1] === 'chest') map.chest = spineChain[k2][0];
      } else if (spineChain.length > 1) {
        map.chest = spineChain[spineChain.length - 1][0];
      }
    }
    return { map: map, bones: bones };
  }
  function mapScore(map) {
    var need = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'upperArmR', 'lowerArmL', 'lowerArmR', 'upperLegL', 'upperLegR', 'lowerLegL', 'lowerLegR', 'footL', 'footR'];
    var c = 0; for (var i = 0; i < need.length; i++) if (map[need[i]]) c++;
    return c;
  }

  // ---------- world quats helpers ----------
  var _m = null, _q = null;
  function worldQuat(obj, out) {
    if (!_m) { _m = new (T().Matrix4)(); _q = new (T().Quaternion)(); }
    obj.updateWorldMatrix(true, false);
    _m.extractRotation(obj.matrixWorld);
    out.setFromRotationMatrix(_m);
    return out;
  }

  // ---------- محاذاة وضعية الراحة (rest alignment) ----------
  // بعض الهياكل T-pose وبعضها A-pose؛ ندوّر عظام الهدف ليطابق اتجاه عظام المتبرع بالراحة
  // قبل تطبيق فروقات الحركة، وإلا بتطلع الأذرع مرفوعة/مقلوبة.
  var ALIGN_CHAIN = [
    ['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['neck', 'head'],
    ['shoulderL', 'upperArmL'], ['shoulderR', 'upperArmR'],
    ['upperArmL', 'lowerArmL'], ['upperArmR', 'lowerArmR'],
    ['lowerArmL', 'handL'], ['lowerArmR', 'handR'],
    ['upperLegL', 'lowerLegL'], ['upperLegR', 'lowerLegR'],
    ['lowerLegL', 'footL'], ['lowerLegR', 'footR']
  ];
  var ALIGN_PARENT = { head: 'neck', handL: 'lowerArmL', handR: 'lowerArmR', footL: 'lowerLegL', footR: 'lowerLegR' };
  function computeAlign(tm, dm, tPos, dPos) {
    var TH = T(), align = {}, rots = {};
    var _v1 = new TH.Vector3(), _v2 = new TH.Vector3();
    for (var i = 0; i < ALIGN_CHAIN.length; i++) {
      var a = ALIGN_CHAIN[i][0], c = ALIGN_CHAIN[i][1];
      if (!tm[a] || !tm[c] || !dm[a] || !dm[c]) continue;
      _v1.copy(tPos[tm[c].uuid]).sub(tPos[tm[a].uuid]);
      _v2.copy(dPos[dm[c].uuid]).sub(dPos[dm[a].uuid]);
      if (_v1.lengthSq() < 1e-10 || _v2.lengthSq() < 1e-10) continue;
      _v1.normalize(); _v2.normalize();
      var rq = new TH.Quaternion().setFromUnitVectors(_v1, _v2);
      rots[a] = rq;
      align[a] = rq.clone().multiply(tm[a].getWorldQuaternion(new TH.Quaternion()));
    }
    for (var slot in tm) {
      if (align[slot]) continue;
      var p = ALIGN_PARENT[slot];
      if (p && rots[p]) align[slot] = rots[p].clone().multiply(tm[slot].getWorldQuaternion(new TH.Quaternion()));
    }
    return align;
  }

  // إعادة استهداف clip من المتبرع (donorRoot + clip) على هيكل الهدف (targetRoot). النتيجة: AnimationClip جديد على عظام الهدف.
  function bakeClip(name, clip, donorRoot, donorInfo, targetRoot, targetInfo, opts) {
    var TH = T();
    opts = opts || {};
    var dm = donorInfo.map, tm = targetInfo.map;
    var slots = [];
    for (var s in tm) if (dm[s]) slots.push(s);
    if (!tm.hips || !dm.hips || slots.length < 8) return null;
    var targetAll = [], donorAll = [];
    targetRoot.traverse(function (o) { targetAll.push(o); });
    donorRoot.traverse(function (o) { donorAll.push(o); });
    // رجّع وضعية الراحة للهيكلين قبل كل خبز (الـmixer بيعدّل العظام)
    function restoreRest(info, list) {
      if (!info.__rest) info.__rest = list.map(function (o) { return { o: o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }; });
      else info.__rest.forEach(function (r) { r.o.position.copy(r.p); r.o.quaternion.copy(r.q); r.o.scale.copy(r.s); });
    }
    restoreRest(donorInfo, donorAll);
    restoreRest(targetInfo, targetAll);

    // rest poses (على الـ root بدون أي تحويل إضافي — لازم root عند الهوية)
    donorRoot.updateMatrixWorld(true);
    targetRoot.updateMatrixWorld(true);
    var dRest = {}, tRest = {}, tRestLocalQ = {}, tRestLocalP = {}, tParent = {};
    var i, b;
    for (i = 0; i < donorAll.length; i++) {
      b = donorAll[i];
      dRest[b.uuid] = worldQuat(b, new TH.Quaternion());
    }
    for (i = 0; i < targetAll.length; i++) {
      b = targetAll[i];
      tRest[b.uuid] = worldQuat(b, new TH.Quaternion());
      tRestLocalQ[b.uuid] = b.quaternion.clone();
      tRestLocalP[b.uuid] = b.position.clone();
      tParent[b.uuid] = b.parent;
    }
    var hipsT = tm.hips, hipsD = dm.hips;
    targetRoot.updateMatrixWorld(true);
    var hipsD_restW = new TH.Vector3(); hipsD.getWorldPosition(hipsD_restW);
    var hipsT_restW = new TH.Vector3(); hipsT.getWorldPosition(hipsT_restW);
    var hipsT_parent = hipsT.parent;
    var tPos = {}, dPos = {};
    for (i = 0; i < targetAll.length; i++) { var _v = new TH.Vector3(); targetAll[i].getWorldPosition(_v); tPos[targetAll[i].uuid] = _v; }
    for (i = 0; i < donorAll.length; i++) { var _v2 = new TH.Vector3(); donorAll[i].getWorldPosition(_v2); dPos[donorAll[i].uuid] = _v2; }
    var baseAlign = computeAlign(tm, dm, tPos, dPos);
    // نسبة القياس من فرق ارتفاع الورك
    function wp(o, cache) { var v = new TH.Vector3(); o.getWorldPosition(v); return v; }
    var ratio = wp(hipsT).y / Math.max(0.001, wp(hipsD).y);
    if (opts.ratio) ratio = opts.ratio;

    var dur = clip.duration || 1;
    var fps = opts.fps || 30;
    var N = Math.max(2, Math.min(90, Math.ceil(dur * fps) + 1));
    var times = new Float32Array(N);
    var trackQ = {}; // uuid -> Float32Array(N*4)
    for (i = 0; i < N; i++) times[i] = (i / (N - 1)) * dur;
    var hipsPos = new Float32Array(N * 3);

    var mixer = new TH.AnimationMixer(donorRoot);
    var action = mixer.clipAction(clip);
    action.reset(); action.play();

    var forward = null;
    // اسم المحور الأمامي: نجيب من حركة القدمين لاحقاً
    var footSamplesL = [], footSamplesR = [];
    var prevL = null, prevR = null;
    var footBones = [tm.footL, tm.footR];

    var tmpWorld = {}, tmpLocal = {}, tmpDelta = {}, parentWorld = {};
    for (var f = 0; f < N; f++) {
      mixer.setTime(times[f]);
      donorRoot.updateMatrixWorld(true);
      // delta لكل slot
      var slot, don, tgt;
      for (i = 0; i < slots.length; i++) {
        slot = slots[i]; don = dm[slot];
        var dq = worldQuat(don, new TH.Quaternion());
        dq.multiply(dRest[don.uuid].clone().invert()); // delta = D(t) * D_rest^-1
        tmpDelta[slot] = dq;
      }
      // traversal على الهدف (parent قبل الابن — traverse مضمون pre-order)
      for (i = 0; i < targetAll.length; i++) {
        b = targetAll[i];
        if (b === targetRoot) { parentWorld[b.uuid] = new TH.Quaternion(); continue; }
        var pw = parentWorld[b.parent ? b.parent.uuid : 'root'] || new TH.Quaternion();
        var slotOfBone = null;
        for (var k = 0; k < slots.length; k++) if (tm[slots[k]] === b) { slotOfBone = slots[k]; break; }
        var wq;
        if (slotOfBone) wq = tmpDelta[slotOfBone].clone().multiply(baseAlign[slotOfBone] || tRest[b.uuid]);
        else wq = pw.clone().multiply(tRestLocalQ[b.uuid]);
        parentWorld[b.uuid] = wq;
        if (slotOfBone) {
          var lq = pw.clone().invert().multiply(wq);
          if (!trackQ[b.uuid]) trackQ[b.uuid] = new Float32Array(N * 4);
          trackQ[b.uuid][f * 4] = lq.x; trackQ[b.uuid][f * 4 + 1] = lq.y; trackQ[b.uuid][f * 4 + 2] = lq.z; trackQ[b.uuid][f * 4 + 3] = lq.w;
        }
      }
      // hips translation — عالمياً (المتبرع والهدف محاورهم مختلفة)، ثم تحويل لمحاور الأب عند الهدف
      var hwp = new TH.Vector3(); hipsD.getWorldPosition(hwp);
      var hDeltaW = hwp.sub(hipsD_restW).multiplyScalar(ratio).add(hipsT_restW);
      var hLocal = hipsT_parent ? hipsT_parent.worldToLocal(hDeltaW) : hDeltaW;
      hipsPos[f * 3] = hLocal.x;
      hipsPos[f * 3 + 1] = hLocal.y;
      hipsPos[f * 3 + 2] = hLocal.z;

      // تتبّع القدمين (على المتبرع — نسبيّ للورك) لقياس سرعة الكليب
      var hl = new TH.Vector3(), hr = new TH.Vector3(), hpv = new TH.Vector3(), hfl = new TH.Vector3(), hfr = new TH.Vector3();
      hipsD.getWorldPosition(hpv);
      if (dm.footL) { dm.footL.getWorldPosition(hfl); footSamplesL.push([hfl.x - hpv.x, hfl.y - hpv.y, hfl.z - hpv.z]); }
      if (dm.footR) { dm.footR.getWorldPosition(hfr); footSamplesR.push([hfr.x - hpv.x, hfr.y - hpv.y, hfr.z - hpv.z]); }
    }
    // قياس سرعة الكليب: سرعة القدم الثابتة (median) × نسبة الحجم
    var nominal = 0;
    try {
      function stanceSpeed(samples) {
        if (samples.length !== N || N < 3) return 0;
        var ys = samples.map(function (s) { return s[1]; });
        var mn = Math.min.apply(null, ys), mx = Math.max.apply(null, ys);
        var th = mn + (mx - mn) * 0.35;
        var sp = [];
        for (var j = 1; j < N; j++) {
          if (samples[j][1] > th || samples[j - 1][1] > th) continue;
          var dt = (times[j] - times[j - 1]) || 0.033;
          sp.push(Math.hypot(samples[j][0] - samples[j - 1][0], samples[j][2] - samples[j - 1][2]) / dt);
        }
        if (!sp.length) return 0;
        sp.sort(function (a, b) { return a - b; });
        return sp[Math.floor(sp.length * 0.5)];
      }
      var sL = stanceSpeed(footSamplesL), sR = stanceSpeed(footSamplesR);
      nominal = Math.max(sL, sR) * ratio;
    } catch (e) { nominal = 0; }

    var tracks = [];
    for (var uid in trackQ) {
      tracks.push(new TH.QuaternionKeyframeTrack(uid + '.quaternion', times, trackQ[uid]));
    }
    tracks.push(new TH.VectorKeyframeTrack(hipsT.uuid + '.position', times, hipsPos));
    var out = new TH.AnimationClip(name, dur, tracks);
    out.nominalSpeed = nominal;
    out.fromDonor = clip.name || '';
    out.__retargeted = true;
    return out;
  }

  // ---------- خريطة كليبات الموديل نفسه (v0.5: UAL / Quaternius / Mixamo) ----------
  function ownClipMap(clips) {
    function find(re, skip) {
      for (var i = 0; i < clips.length; i++) {
        var n = clips[i].name || '';
        if (skip && skip.test(n)) continue;
        if (re.test(n)) return clips[i];
      }
      return null;
    }
    var m = {
      idle: find(/^idle$/i) || find(/idle/i, /crouch|duck|gun|aim|walk|run|talk/i) || find(/idle|stand/i) || clips[0] || null,
      walk: find(/walk/i, /crouch|duck|back/i) || find(/walk/i),
      run: find(/run|jog/i, /crouch/i) || find(/jog|run/i),
      sprint: find(/sprint/i, /crouch/i),
      jump: find(/jump_?start|^jump$/i) || find(/jump/i, /land|loop|fall|air/i),
      fall: find(/jump_?loop|^fall$|fall|air/i),
      land: find(/land/i),
      crouch: find(/crouch_?idle|duck_?idle/i) || find(/^(crouch|duck)$/i) || find(/duck|crouch/i, /walk|move|fwd|back/i),
      crouchWalk: find(/crouch.*(fwd|walk|move)|(walk|move).*crouch/i) || find(/crouch/i, /idle/i),
      shoot: find(/^shoot$|shoot|fire_|rifle|gun/i) || find(/attack|swing|slash|punch/i),
      aim: find(/aim|idle_gun/i),
      reload: find(/reload/i),
      death: find(/^death$|death|die|lose/i) || find(/fall/i),
      hit: find(/^hit/i) || find(/hitreact|hurt/i),
      melee: find(/swing|slash|stab|punch|kick/i),
      strafeL: find(/strafe_?l|strafe_?left/i),
      strafeR: find(/strafe_?r|strafe_?right/i),
      back: find(/backward|walk_?back/i)
    };
    m.attack = m.shoot;
    if (!m.walk && m.run) m.walk = m.run;
    if (!m.run && m.walk) m.run = m.walk;
    if (!m.fall && m.jump) m.fall = m.jump;
    return m;
  }

  // ---------- الكونترولر ----------
  // clips: {idle, walk, run, sprint, jump, fall, land, crouch, crouchWalk, aim, shoot, reload, death, hit, melee, strafeL, strafeR, back}
  function createChar(root, clips) {
    var TH = T();
    var mixer = new TH.AnimationMixer(root);
    var actions = {}, cur = null, curName = '', lockT = 0, lockName = '';
    var speeds = { walk: 1.6, run: 4.0, sprint: 5.6, crouchWalk: 1.4, strafeL: 2.4, strafeR: 2.4, back: 1.6 };
    for (var k in clips) {
      if (!clips[k]) continue;
      var a = mixer.clipAction(clips[k]);
      a.enabled = true;
      a.setEffectiveWeight(1);
      actions[k] = a;
      if (clips[k].nominalSpeed && clips[k].nominalSpeed > 0.15) speeds[k] = clips[k].nominalSpeed;
    }
    var ONCE = { shoot: 0.22, reload: 0.5, hit: 0.25, land: 0.2, melee: 0.3, death: 1.0 };

    function play(name, fade, restart) {
      var a = actions[name];
      if (!a) return false;
      if (curName === name && !restart) return true;
      if (cur) cur.fadeOut(fade);
      a.reset();
      if (ONCE[name] !== undefined) { a.setLoop(TH.LoopOnce, 1); a.clampWhenFinished = true; }
      else { a.setLoop(TH.LoopRepeat, Infinity); a.clampWhenFinished = false; }
      a.fadeIn(fade).play();
      cur = a; curName = name;
      return true;
    }

    var api = {
      mixer: mixer, actions: actions, clips: clips, speeds: speeds,
      get current() { return curName; },
      has: function (n) { return !!actions[n]; },
      // state: {state:'idle'|'walk'|'run'|'sprint'|'jump'|'fall'|'land'|'crouch'|'crouchWalk'|'back'|'strafeL'|'strafeR'|'shoot'|'reload'|'hit'|'death'|'melee', speed, dt}
      set: function (state, speed, dt) {
        dt = dt || 0.016;
        lockT = Math.max(0, lockT - dt);
        if (lockName && lockT > 0) { mixer.update(dt); return; }
        if (state === 'shoot' || state === 'reload' || state === 'hit' || state === 'melee' || state === 'land' || state === 'death') {
          if (!actions[state]) state = state === 'shoot' ? 'idle' : (state === 'death' ? 'idle' : 'idle');
          if (actions[state] && curName !== state) {
            play(state, state === 'death' ? 0.12 : 0.08, true);
            lockName = state;
            lockT = (ONCE[state] || 0.2) * (state === 'death' ? 999 : 1);
            if (state === 'death') { mixer.update(dt); return; }
          }
        }
        var pick = state;
        if (!actions[pick]) {
          if (pick === 'sprint' && actions.run) pick = 'run';
          if (pick === 'walk' && actions.run) pick = 'run';
          if (pick === 'run' && actions.walk) pick = 'walk';
          if ((pick === 'crouch' || pick === 'crouchWalk') && !actions.crouch && !actions.crouchWalk) pick = speed > 0.3 ? 'walk' : 'idle';
          if (pick === 'strafeL' && actions.walk) pick = 'walk';
          if (pick === 'strafeR' && actions.walk) pick = 'walk';
          if (pick === 'back' && actions.walk) pick = 'walk';
        }
        if (!actions[pick]) pick = actions.idle ? 'idle' : Object.keys(actions)[0];
        if (!pick) { mixer.update(dt); return; }
        var fade = (pick === curName) ? 0 : (pick === 'jump' || pick === 'fall' || pick === 'land' ? 0.1 : 0.18);
        play(pick, fade, false);
        var a = actions[pick];
        if (a && (pick === 'walk' || pick === 'run' || pick === 'sprint' || pick === 'crouchWalk' || pick === 'strafeL' || pick === 'strafeR' || pick === 'back')) {
          var nom = speeds[pick] || 3;
          var ts = speed > 0.05 ? speed / nom : 1;
          a.setEffectiveTimeScale(Math.max(0.45, Math.min(1.75, ts)));
        } else if (a) a.setEffectiveTimeScale(1);
        mixer.update(dt);
      },
      updateOnly: function (dt) { mixer.update(dt); },
      reset: function () {
        try { mixer.stopAllAction(); } catch (e) {}
        cur = null; curName = ''; lockT = 0; lockName = '';
        for (var k in actions) { try { actions[k].stop(); actions[k].reset(); } catch (e) {} }
        if (actions.idle) play('idle', 0.01, true);
      }
    };
    if (actions.idle) { play('idle', 0.01, true); }
    return api;
  }

  window.AnimSys = {
    slotOf: slotOf, mapBones: mapBones, mapScore: mapScore, bakeClip: bakeClip, ownClipMap: ownClipMap, createChar: createChar,
    collectBones: collectBones
  };
})();
