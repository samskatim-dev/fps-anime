// أصوات WebAudio (كلها مولّدة — بلا ملفات صوت) — v0.2: طبقات أغنى + محيط + قنابل + قنبلة موقوتة
(function () {
  'use strict';
  var ctx = null, master = null, muted = false, noiseBuf = null;
  var amb = null, ambOn = false;

  function ensure() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.45;
      master.connect(ctx.destination);
      var len = Math.floor(ctx.sampleRate * 1.2);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ctx = null; return false; }
    return true;
  }

  function resume() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
  }

  function tone(o) {
    if (!ctx || muted) return;
    try {
      var t0 = ctx.currentTime + (o.delay || 0);
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f0, t0);
      if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(o.vol || 0.2, t0 + (o.attack || 0.008));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
      osc.connect(g); g.connect(master);
      osc.start(t0); osc.stop(t0 + o.dur + 0.03);
    } catch (e) {}
  }

  function noise(o) {
    if (!ctx || muted || !noiseBuf) return;
    try {
      var t0 = ctx.currentTime + (o.delay || 0);
      var src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = o.dur > 1.0;
      var f = ctx.createBiquadFilter();
      f.type = o.filter || 'bandpass';
      f.frequency.setValueAtTime(o.freq || 1400, t0);
      if (o.freq1) f.frequency.exponentialRampToValueAtTime(o.freq1, t0 + o.dur);
      f.Q.value = o.q || 0.9;
      var g = ctx.createGain();
      g.gain.setValueAtTime(o.vol || 0.25, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t0); src.stop(t0 + o.dur + 0.02);
    } catch (e) {}
  }

  // صوت بعيد: نفس الصوت بفلتر أخفض
  function shotTail(v, kind) {
    // صدى قصير
    noise({ dur: 0.32, freq: kind === 'sniper' ? 700 : 520, freq1: 140, filter: 'lowpass', vol: v * 0.32, q: 0.4, delay: 0.045 });
    noise({ dur: 0.5, freq: 300, freq1: 90, filter: 'lowpass', vol: v * 0.16, q: 0.3, delay: 0.11 });
  }

  var Sfx = {
    init: resume,
    isMuted: function () { return muted; },
    setMuted: function (m) { muted = !!m; if (master) master.gain.value = muted ? 0 : 0.45; },

    // ---------- محيط المستودع ----------
    ambientStart: function () {
      resume();
      if (!ctx || amb || ambOn) return;
      try {
        ambOn = true;
        var g = ctx.createGain(); g.gain.value = 0.0001; g.connect(master);
        g.gain.linearRampToValueAtTime(muted ? 0 : 0.55, ctx.currentTime + 1.2);
        var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180; f.Q.value = 0.4;
        var ng = ctx.createGain(); ng.gain.value = 0.085;
        src.connect(f); f.connect(ng); ng.connect(g); src.start();
        var o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 54;
        var g1 = ctx.createGain(); g1.gain.value = 0.028;
        o1.connect(g1); g1.connect(g); o1.start();
        var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 81;
        var g2 = ctx.createGain(); g2.gain.value = 0.012;
        o2.connect(g2); g2.connect(g); o2.start();
        // لفة بطيئة (تنفّس)
        var lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
        var lg = ctx.createGain(); lg.gain.value = 0.02;
        lfo.connect(lg); lg.connect(ng.gain); lfo.start();
        amb = { g: g, src: src, o1: o1, o2: o2, lfo: lfo };
      } catch (e) { amb = null; ambOn = false; }
    },
    ambientStop: function () {
      ambOn = false;
      if (!ctx || !amb) return;
      try {
        var a = amb; amb = null;
        a.g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
        setTimeout(function () { try { a.src.stop(); a.o1.stop(); a.o2.stop(); a.lfo.stop(); } catch (e) {} }, 600);
      } catch (e) { amb = null; }
    },

    ui: function () { resume(); tone({ f0: 620, f1: 880, dur: 0.07, type: 'triangle', vol: 0.16 }); },
    select: function () { resume(); tone({ f0: 500, f1: 740, dur: 0.09, type: 'triangle', vol: 0.18 }); },
    beep: function (hi) { resume(); tone({ f0: hi ? 880 : 520, dur: 0.12, type: 'square', vol: 0.12 }); },
    buy: function () {
      resume();
      tone({ f0: 880, dur: 0.06, type: 'square', vol: 0.13 });
      tone({ f0: 1320, dur: 0.09, type: 'triangle', vol: 0.15, delay: 0.055 });
      noise({ dur: 0.05, freq: 3200, filter: 'highpass', vol: 0.08, delay: 0.02 });
    },
    denied: function () { resume(); tone({ f0: 220, f1: 160, dur: 0.14, type: 'square', vol: 0.14 }); },
    roundStart: function () {
      resume();
      tone({ f0: 392, dur: 0.12, type: 'square', vol: 0.14 });
      tone({ f0: 784, dur: 0.2, type: 'triangle', vol: 0.18, delay: 0.12 });
      noise({ dur: 0.18, freq: 500, freq1: 2200, filter: 'bandpass', vol: 0.08, delay: 0.05 });
    },
    // أصوات الأسلحة — far: صوت خفيف لطلق البوتات البعيدة
    shot: function (kind, far) {
      resume();
      var v = far ? 0.09 : 0.26;
      if (kind === 'sniper') {
        noise({ dur: 0.22, freq: 2200, freq1: 180, filter: 'bandpass', vol: v * 1.15, q: 0.5 });
        tone({ f0: 160, f1: 42, dur: 0.24, type: 'sawtooth', vol: v * 0.6 });
      } else if (kind === 'shotgun') {
        noise({ dur: 0.2, freq: 1100, freq1: 120, filter: 'lowpass', vol: v * 1.25, q: 0.6 });
        tone({ f0: 120, f1: 38, dur: 0.22, type: 'square', vol: v * 0.55 });
      } else if (kind === 'smg') {
        noise({ dur: 0.055, freq: 2100, freq1: 600, filter: 'bandpass', vol: v * 0.75, q: 0.8 });
        tone({ f0: 260, f1: 110, dur: 0.05, type: 'square', vol: v * 0.35 });
      } else if (kind === 'pistol') {
        noise({ dur: 0.07, freq: 1800, freq1: 420, filter: 'bandpass', vol: v * 0.85, q: 0.8 });
        tone({ f0: 230, f1: 85, dur: 0.08, type: 'square', vol: v * 0.45 });
      } else if (kind === 'knife') {
        noise({ dur: 0.1, freq: 3200, freq1: 900, filter: 'highpass', vol: 0.12, q: 1.5 });
      } else { // rifle
        noise({ dur: 0.085, freq: 1700, freq1: 380, filter: 'bandpass', vol: v, q: 0.7 });
        tone({ f0: 205, f1: 62, dur: 0.09, type: 'square', vol: v * 0.5 });
      }
      if (!far && kind !== 'knife') shotTail(v, kind);
      if (kind !== 'knife') noise({ dur: 0.035, freq: 5200, filter: 'highpass', vol: (far ? 0.03 : 0.07), delay: 0.11 }); // رنين/ظرف
    },
    reloadIn: function () { resume(); noise({ dur: 0.06, freq: 1300, filter: 'bandpass', vol: 0.12 }); tone({ f0: 380, f1: 240, dur: 0.06, type: 'square', vol: 0.1 }); },
    reloadOut: function () { resume(); noise({ dur: 0.05, freq: 2400, filter: 'highpass', vol: 0.12 }); tone({ f0: 620, f1: 900, dur: 0.06, type: 'square', vol: 0.12 }); },
    empty: function () { resume(); tone({ f0: 900, f1: 600, dur: 0.04, type: 'square', vol: 0.1 }); },
    swap: function () { resume(); noise({ dur: 0.05, freq: 1700, filter: 'bandpass', vol: 0.1 }); noise({ dur: 0.04, freq: 2600, filter: 'highpass', vol: 0.06, delay: 0.06 }); },
    hit: function () { resume(); noise({ dur: 0.05, freq: 1500, freq1: 500, filter: 'bandpass', vol: 0.18 }); },
    armorHit: function () { resume(); noise({ dur: 0.07, freq: 2600, freq1: 1200, filter: 'bandpass', vol: 0.16, q: 3 }); tone({ f0: 1400, f1: 700, dur: 0.05, type: 'square', vol: 0.08 }); },
    headshot: function () { resume(); tone({ f0: 1200, f1: 1700, dur: 0.09, type: 'triangle', vol: 0.22 }); noise({ dur: 0.05, freq: 2600, filter: 'highpass', vol: 0.12 }); },
    hurt: function () { tone({ f0: 320, f1: 110, dur: 0.14, type: 'sawtooth', vol: 0.13 }); noise({ dur: 0.1, freq: 480, filter: 'lowpass', vol: 0.18 }); },
    kill: function () { tone({ f0: 660, f1: 990, dur: 0.1, type: 'triangle', vol: 0.18 }); tone({ f0: 990, f1: 1320, dur: 0.18, type: 'triangle', vol: 0.16, delay: 0.08 }); },
    death: function () { tone({ f0: 330, f1: 80, dur: 0.45, type: 'sawtooth', vol: 0.16 }); noise({ dur: 0.3, freq: 300, freq1: 90, filter: 'lowpass', vol: 0.12, delay: 0.05 }); },
    step: function () { noise({ dur: 0.045, freq: 320, freq1: 180, filter: 'lowpass', vol: 0.07 }); },
    jump: function () { tone({ f0: 300, f1: 520, dur: 0.1, type: 'sine', vol: 0.09 }); },
    land: function () { noise({ dur: 0.07, freq: 220, filter: 'lowpass', vol: 0.14 }); tone({ f0: 90, f1: 50, dur: 0.08, type: 'sine', vol: 0.08 }); },

    // ---------- قنابل ----------
    grenadeThrow: function () { resume(); noise({ dur: 0.09, freq: 900, freq1: 2600, filter: 'bandpass', vol: 0.12, q: 1.2 }); tone({ f0: 420, f1: 700, dur: 0.08, type: 'triangle', vol: 0.07 }); },
    grenadeBounce: function () { resume(); noise({ dur: 0.05, freq: 1100, freq1: 600, filter: 'bandpass', vol: 0.1, q: 2.5 }); tone({ f0: 240, f1: 150, dur: 0.05, type: 'square', vol: 0.06 }); },
    explosion: function () {
      resume();
      noise({ dur: 0.7, freq: 900, freq1: 60, filter: 'lowpass', vol: 0.55, q: 0.5 });
      noise({ dur: 0.18, freq: 2800, freq1: 300, filter: 'bandpass', vol: 0.3, q: 0.4 });
      tone({ f0: 95, f1: 28, dur: 0.6, type: 'sawtooth', vol: 0.38 });
      noise({ dur: 1.1, freq: 180, freq1: 50, filter: 'lowpass', vol: 0.18, delay: 0.12 });
    },
    flashRing: function () {
      resume();
      tone({ f0: 2400, dur: 1.1, type: 'sine', vol: 0.16, f1: 3200, attack: 0.01 });
      noise({ dur: 0.9, freq: 6000, filter: 'highpass', vol: 0.05 });
    },
    bombBeep: function (fast) { resume(); tone({ f0: fast ? 1750 : 1320, dur: fast ? 0.05 : 0.08, type: 'square', vol: 0.11 }); },
    bombPlanted: function () {
      resume();
      tone({ f0: 880, dur: 0.14, type: 'square', vol: 0.16 });
      tone({ f0: 660, dur: 0.14, type: 'square', vol: 0.16, delay: 0.16 });
      tone({ f0: 440, dur: 0.22, type: 'square', vol: 0.16, delay: 0.32 });
    },
    defused: function () {
      resume();
      tone({ f0: 660, dur: 0.12, type: 'triangle', vol: 0.18 });
      tone({ f0: 880, dur: 0.12, type: 'triangle', vol: 0.18, delay: 0.11 });
      tone({ f0: 1174, dur: 0.24, type: 'triangle', vol: 0.2, delay: 0.22 });
    },
    plantTick: function () { resume(); noise({ dur: 0.03, freq: 2200, filter: 'bandpass', vol: 0.09 }); tone({ f0: 760, dur: 0.035, type: 'square', vol: 0.06 }); },
    defuseTick: function () { resume(); noise({ dur: 0.04, freq: 1500, freq1: 900, filter: 'bandpass', vol: 0.08 }); },

    win: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone({ f0: f, dur: 0.26, type: 'triangle', vol: 0.2, delay: i * 0.11 }); }); },
    lose: function () { [392, 330, 262, 196].forEach(function (f, i) { tone({ f0: f, dur: 0.3, type: 'sawtooth', vol: 0.14, delay: i * 0.13 }); }); },
    roundWin: function () { tone({ f0: 520, f1: 780, dur: 0.16, type: 'triangle', vol: 0.18 }); tone({ f0: 780, dur: 0.18, type: 'triangle', vol: 0.16, delay: 0.14 }); },
    roundLose: function () { tone({ f0: 420, f1: 220, dur: 0.26, type: 'sawtooth', vol: 0.14 }); noise({ dur: 0.35, freq: 400, freq1: 120, filter: 'lowpass', vol: 0.1, delay: 0.05 }); }
  };

  window.Sfx = Sfx;
})();
