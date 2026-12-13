/* Synthesised sound effects (no audio files to download). */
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
    node.connect(g); g.connect(c.destination);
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
    unlock: function () { ac(); },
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
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.12, 0.35, 0.14, 'triangle'); }); },
    lose: function () { [392, 330, 262].forEach(function (f, i) { tone(f, i * 0.16, 0.4, 0.12, 'triangle'); }); },
  };
  root.Sound = Sound;
})(typeof self !== 'undefined' ? self : this);
