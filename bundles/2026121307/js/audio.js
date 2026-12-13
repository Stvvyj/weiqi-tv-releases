/* Synthesised sound effects and background music (no audio files to download). */
(function (root) {
  'use strict';
  var ctx = null, enabled = true;

  function ac() {
    if (!ctx) {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /*
   * Everything goes through a limiter so effects and music can be loud on a TV
   * without clipping. Effects get a 2x boost into it.
   */
  var master = null;
  function out(c) {
    if (master && master.ctx === c) return master;
    var lim = c.createDynamicsCompressor();
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.15;
    var gain = c.createGain(); gain.gain.value = 1.15;
    lim.connect(gain); gain.connect(c.destination);
    var sfx = c.createGain(); sfx.gain.value = 2.0; sfx.connect(lim);
    master = { ctx: c, input: lim, sfx: sfx };
    return master;
  }

  function noiseBuffer(c, dur) {
    var len = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    return buf;
  }

  function env(c, node, t, peak, decay) {
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    node.connect(g); g.connect(out(c).sfx);
    return g;
  }

  function tone(freq, start, dur, vol, type) {
    var c = ac(); if (!c || !enabled) return;
    var t = c.currentTime + (start || 0), o = c.createOscillator();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    env(c, o, t, vol, dur);
    o.start(t); o.stop(t + dur + 0.05);
  }

  var Sound = {
    setEnabled: function (on) { enabled = on; },
    isEnabled: function () { return enabled; },
    unlock: function () { ac(); if (M.on && !M.timer) Music.start(); },
    /** Stone on wood: filtered click plus a low knock. */
    stone: function (delay) {
      var c = ac(); if (!c || !enabled) return;
      var t = c.currentTime + (delay || 0);
      var src = c.createBufferSource(); src.buffer = noiseBuffer(c, 0.06);
      var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 1.4;
      src.connect(bp); env(c, bp, t, 0.9, 0.07); src.start(t);
      var o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.09);
      env(c, o, t, 0.35, 0.11); o.start(t); o.stop(t + 0.15);
    },
    capture: function (n) {
      for (var i = 0; i < Math.min(n, 6); i++) Sound.tick(0.08 + i * 0.06, 0.25);
    },
    tick: function (delay, vol) {
      var c = ac(); if (!c || !enabled) return;
      var t = c.currentTime + (delay || 0), o = c.createOscillator();
      o.type = 'triangle'; o.frequency.setValueAtTime(1800, t);
      env(c, o, t, vol || 0.04, 0.03); o.start(t); o.stop(t + 0.05);
    },
    select: function () { tone(660, 0, 0.12, 0.12); tone(990, 0.06, 0.16, 0.08); },
    back: function () { tone(520, 0, 0.1, 0.1); tone(390, 0.05, 0.14, 0.08); },
    illegal: function () { tone(140, 0, 0.18, 0.2, 'square'); },
    win: function () { if (root.Music) root.Music.duck(3); [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.12, 0.35, 0.14, 'triangle'); }); },
    lose: function () { if (root.Music) root.Music.duck(3); [392, 330, 262].forEach(function (f, i) { tone(f, i * 0.16, 0.4, 0.12, 'triangle'); }); },
  };
  root.Sound = Sound;

  // ------------------------------------------------------------ music
  /*
   * Gentle generative background music: a slow I-vi-IV-V style progression with
   * a soft pad, bass, music-box arpeggio and a pentatonic melody that is made
   * up anew every 16 bars (so it never gets repetitive). Everything is
   * synthesised, scheduled a little ahead of time with a lookahead timer.
   */
  var BPM = 76, BEAT = 60 / BPM, BAR = BEAT * 4;
  var CHORDS = {
    C: [48, 60, 64, 67], Am: [45, 57, 60, 64], F: [41, 57, 60, 65], G: [43, 55, 59, 62],
    Em: [40, 55, 59, 64], Dm: [38, 57, 62, 65],
  };
  var SECTION_A = ['C', 'Am', 'F', 'G'], SECTION_B = ['F', 'G', 'Em', 'Am'], SECTION_C = ['Dm', 'G', 'C', 'C'];
  var FORM = [SECTION_A, SECTION_A, SECTION_B, SECTION_C];
  var PENTA = [72, 74, 76, 79, 81, 84, 86, 88];
  var M = { on: true, bus: null, timer: null, nextBar: 0, bar: 0, phrase: null, level: 1.3, ducked: false };

  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  function musicBus(c) {
    if (M.bus) return M.bus;
    var mout = c.createGain(); mout.gain.value = 0.0001;
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    var dry = c.createGain(); dry.gain.value = 1;
    var delay = c.createDelay(1); delay.delayTime.value = BEAT * 0.75;
    var fb = c.createGain(); fb.gain.value = 0.28;
    var wet = c.createGain(); wet.gain.value = 0.22;
    dry.connect(lp); dry.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(lp);
    lp.connect(mout); mout.connect(out(c).input);
    M.bus = { input: dry, out: mout };
    return M.bus;
  }

  /** One note: a couple of sine/triangle partials with a soft envelope. */
  function mnote(c, n, t, dur, vol, kind) {
    var bus = musicBus(c).input, g = c.createGain(), f = midi(n);
    var attack = kind === 'pad' ? 0.6 : kind === 'bass' ? 0.03 : 0.008;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    if (kind === 'pad') g.gain.setValueAtTime(vol, t + dur - 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(bus);
    var o = c.createOscillator();
    o.type = kind === 'bass' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f, t);
    o.connect(g); o.start(t); o.stop(t + dur + 0.05);
    if (kind === 'box' || kind === 'lead') {
      // A quiet upper partial gives a music-box / soft piano colour.
      var g2 = c.createGain(), o2 = c.createOscillator();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(vol * (kind === 'box' ? 0.35 : 0.18), t + 0.005);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.5);
      o2.type = 'sine'; o2.frequency.setValueAtTime(f * (kind === 'box' ? 4 : 2), t);
      o2.connect(g2); g2.connect(bus); o2.start(t); o2.stop(t + dur);
    }
  }

  /** Makes up a 4-bar melody (8 eighth-note slots per bar) for a section. */
  function makeMelody(section) {
    var bars = [], idx = 2 + Math.floor(Math.random() * 3);
    for (var b = 0; b < section.length; b++) {
      var chord = CHORDS[section[b]], slots = [];
      for (var s = 0; s < 8; s++) {
        var strong = s % 4 === 0, p = strong ? 0.75 : s % 2 === 0 ? 0.4 : 0.18;
        if (b === section.length - 1 && s > 4) p = 0; // breathe at the end of a phrase
        if (Math.random() >= p) { slots.push(null); continue; }
        idx = Math.max(0, Math.min(PENTA.length - 1, idx + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
        var n = PENTA[idx];
        if (strong) { // land on a chord tone on strong beats
          var best = n, bd = 99;
          for (var k = 1; k < chord.length; k++) for (var o = 12; o <= 24; o += 12) {
            var d = Math.abs(chord[k] + o - n); if (d < bd) { bd = d; best = chord[k] + o; }
          }
          n = best;
        }
        var len = 1; while (s + len < 8 && len < 3 && Math.random() < 0.35) len++;
        slots.push([n, len]);
      }
      bars.push(slots);
    }
    return bars;
  }

  function scheduleBar(c, t) {
    var formIdx = Math.floor(M.bar / 4) % FORM.length, section = FORM[formIdx], inBar = M.bar % 4;
    if (inBar === 0 && (formIdx === 0 || !M.phrase || !M.phrase[formIdx])) {
      if (formIdx === 0) M.phrase = [];
      // Sections A and A share a melody so the tune feels familiar.
      M.phrase[formIdx] = formIdx === 1 && M.phrase[0] ? M.phrase[0] : makeMelody(section);
    }
    var chord = CHORDS[section[inBar]], e = BEAT / 2;
    mnote(c, chord[0], t, BEAT * 1.9, 0.16, 'bass');
    mnote(c, chord[0] + 7, t + BEAT * 2, BEAT * 1.8, 0.1, 'bass');
    for (var i = 1; i < chord.length; i++) mnote(c, chord[i], t, BAR + 0.3, 0.025, 'pad');
    var arp = [1, 2, 3, 2, 1, 2, 3, 2];
    for (var s = 0; s < 8; s++) if (s % 2 === 0 || Math.random() < 0.5) mnote(c, chord[arp[s]] + 12, t + s * e, e * 2.2, 0.03, 'box');
    var mel = M.phrase[formIdx][inBar];
    for (s = 0; s < 8; s++) if (mel[s]) mnote(c, mel[s][0], t + s * e, e * mel[s][1] + 0.25, 0.06, 'lead');
    M.bar++;
  }

  function tick() {
    var c = ctx;
    if (!c || c.state !== 'running' || !M.on) return;
    if (M.nextBar < c.currentTime) M.nextBar = c.currentTime + 0.1;
    while (M.nextBar < c.currentTime + 0.8) { scheduleBar(c, M.nextBar); M.nextBar += BAR; }
  }

  function fadeTo(v, secs) {
    if (!ctx || !M.bus) return;
    var g = M.bus.out.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.exponentialRampToValueAtTime(Math.max(0.0001, v), t + secs);
  }

  var Music = {
    setEnabled: function (on) {
      M.on = on;
      if (on) Music.start(); else fadeTo(0.0001, 0.6);
    },
    isEnabled: function () { return M.on; },
    start: function () {
      var c = ac(); if (!c || !M.on) return;
      musicBus(c);
      if (!M.timer) M.timer = setInterval(tick, 100);
      fadeTo(M.ducked ? M.level * 0.25 : M.level, 2.5);
      tick();
    },
    /** Quieter for a while (e.g. under the win / lose jingle). */
    duck: function (secs) {
      if (!M.on || !ctx) return;
      M.ducked = true; fadeTo(M.level * 0.25, 0.3);
      setTimeout(function () { M.ducked = false; if (M.on) fadeTo(M.level, 2); }, (secs || 3) * 1000);
    },
    pause: function () { if (ctx && ctx.state === 'running') ctx.suspend(); },
    resume: function () { if (ctx && ctx.state === 'suspended') ctx.resume(); },
  };
  root.Music = Music;
  if (root.document) {
    root.document.addEventListener('visibilitychange', function () { if (root.document.hidden) Music.pause(); else Music.resume(); });
  }
})(typeof self !== 'undefined' ? self : this);
