/*
 * 電視圍棋 — everything on screen is drawn on one <canvas>.
 * Logical resolution is 4K 16:9 (3840x2160) and is scaled to the real screen.
 */
(function () {
  'use strict';

  var WQ = window.WQ = window.WQ || {};
  var W = 3840, H = 2160, PORT = false, KOMI = 7.5; // KOMI follows the current game's rules
  var PM = 70, PW = 1440 - 2 * PM;
  var BLACK = Go.BLACK, WHITE = Go.WHITE, EMPTY = Go.EMPTY, PASS = Go.PASS;
  var SIZES = [9, 13, 19];

  // ------------------------------------------------------------ helpers
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function prog(t0, dur, delay) { return clamp((now() - t0 - (delay || 0)) / dur, 0, 1); }
  var ease = {
    outCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
    inOutCubic: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    outBack: function (t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    outQuad: function (t) { return 1 - (1 - t) * (1 - t); },
  };
  function rrect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function font(px, weight, serif) { return (weight || 'normal') + ' ' + Math.round(px) + 'px ' + (serif ? FONT_SERIF : FONT_SANS); }
  function hexToRgba(hex, a) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // ------------------------------------------------------- native bridge
  var Native = window.WeiqiNative || null;
  var IS_WEB = !Native;
  // Phones and tablets (the web version, or the APK installed on a phone).
  var HAS_TOUCH = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
  var IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var WEB_URL = 'https://stvvyj.github.io/weiqi-tv-releases/';
  function nativeCall(name) {
    try { if (Native && Native[name]) return Native[name](); } catch (e) { /* ignore */ }
    return null;
  }
  // ------------------------------------------------------------ speech
  // The TV shell (version 1.2+) reads text aloud with Android's TextToSpeech.
  // In a desktop browser the Web Speech API is used, for testing.
  var Speech = {
    available: function () {
      if (Native && Native.ttsAvailable) { try { return !!Native.ttsAvailable(); } catch (e) { return false; } }
      return !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
    },
    say: function (text) {
      if (!text || settings.voice === false) return;
      text = text.replace(/[「」『』（）()]/g, '');
      try {
        if (Native && Native.speak) { Native.speak(text); return; }
        if (window.speechSynthesis) {
          window.speechSynthesis.cancel();
          var u = new SpeechSynthesisUtterance(text);
          u.lang = 'zh-TW'; u.rate = 0.9;
          var v = Speech.voice();
          if (v) u.voice = v;
          window.speechSynthesis.speak(u);
        }
      } catch (e) { /* no voice */ }
    },
    voice: function () {
      var vs = (window.speechSynthesis && speechSynthesis.getVoices()) || [];
      return vs.filter(function (v) { return /zh[-_]TW/i.test(v.lang); })[0] || vs.filter(function (v) { return /zh/i.test(v.lang) && !/CN/i.test(v.lang); })[0] || null;
    },
    // iOS only lets a page speak after it has spoken once inside a tap.
    unlock: function () {
      if (Speech.unlocked || Native || !window.speechSynthesis) return;
      Speech.unlocked = true;
      try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
    },
    stop: function () {
      try {
        if (Native && Native.stopSpeaking) Native.stopSpeaking();
        else if (window.speechSynthesis) window.speechSynthesis.cancel();
      } catch (e) { /* ignore */ }
    },
  };
  var BUNDLE_VERSION = nativeCall('getBundleVersion') || window.BUNDLE_VERSION || 'dev';
  var SHELL_VERSION = nativeCall('getShellVersion') || '-';

  // ------------------------------------------------------------ storage & profiles
  var PROFILE_KEYS = {
    'weiqi.settings': 1, 'weiqi.game': 1, 'weiqi.tsumego': 1, 'weiqi.stickers': 1,
    'weiqi.records': 1, 'weiqi.gamesLog': 1, 'weiqi.daily': 1, 'weiqi.time': 1,
    'weiqi.rush': 1, 'weiqi.rank': 1,
  };
  function rawLoad(key, def) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function rawStore(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function rawRemove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }

  var profiles = rawLoad('weiqi.profiles', null);
  if (!profiles || !Array.isArray(profiles.list) || !profiles.list.length) {
    profiles = { active: 'p1', list: [{ id: 'p1', name: '小棋士 1 號', avatar: 'cat' }] };
  }
  if (!profiles.list.some(function (p) { return p.id === profiles.active; })) {
    profiles.active = profiles.list[0].id;
  }
  function storageKey(key, pid) {
    if (!PROFILE_KEYS[key]) return key;
    var id = pid || profiles.active || 'p1';
    return id === 'p1' ? key : 'weiqi.' + id + '.' + key.slice(6);
  }
  function load(key, def) { return rawLoad(storageKey(key), def); }
  function store(key, v) { rawStore(storageKey(key), v); }
  function removeStore(key, pid) { rawRemove(storageKey(key, pid)); }
  function loadForProfile(pid, key, def) { return rawLoad(storageKey(key, pid), def); }

  var DEFAULT_RULES = { allowPass: true, autoJudge: 'end', komi: 7.5, handicap: 0, winMode: 'score', atariAssist: 'atari' };
  var OLD_DIFF_KYU = [28, 24, 18, 14];
  var settings = {};
  function loadSettingsInto() {
    var s = load('weiqi.settings', null) || { size: 13, human: BLACK, kyu: 25, theme: 0, sound: true };
    if (SIZES.indexOf(s.size) < 0) s.size = 13;
    if (typeof s.kyu !== 'number') s.kyu = OLD_DIFF_KYU[s.diff] || 25;
    s.rules = s.rules || {};
    Object.keys(DEFAULT_RULES).forEach(function (k) { if (s.rules[k] === undefined) s.rules[k] = DEFAULT_RULES[k]; });
    if (!THEMES[s.theme]) s.theme = 0;
    Object.keys(settings).forEach(function (k) { delete settings[k]; });
    Object.keys(s).forEach(function (k) { settings[k] = s[k]; });
    Sound.setEnabled(settings.sound !== false);
    Music.setEnabled(settings.music !== false);
  }
  loadSettingsInto();
  var JUDGE_MODES = [['off', '關掉'], ['end', '下完自動算'], ['lead', '領先很多就結束']];
  var WIN_MODES = [['score', '數地比輸贏'], ['cap1', '吃 1 顆就贏'], ['cap3', '吃 3 顆就贏'], ['cap5', '吃 5 顆就贏']];
  var ATARI_MODES = [['off', '關掉'], ['atari', '叫吃提醒'], ['libs', '顯示氣數']];
  var KOMIS = [7.5, 6.5, 5.5, 3.5, 0.5, 0];
  function captureGoal(rules) {
    var m = rules && rules.winMode;
    return m === 'cap1' ? 1 : m === 'cap3' ? 3 : m === 'cap5' ? 5 : 0;
  }
  function saveSettings() { store('weiqi.settings', settings); }
  function theme() { return THEMES[settings.theme]; }

  // -------------------------------------------------------------- state
  var canvas, ctx, dpr = 1, scale = 1, offX = 0, offY = 0, cw = 0, ch = 0;
  var bg = document.createElement('canvas'), bgCtx = bg.getContext('2d'), bgKey = '';
  var ai = new AiPool(KOMI);

  var S = {
    screen: 'splash',
    splashT0: now(),
    fade: null, // {t0, dur, action, done}
    // game
    game: null, // {size, human, diff, moves, board, finished}
    cursor: 0, cursorX: 0, cursorY: 0,
    thinking: false, hint: null, blackProb: null, blackProbShown: 0.5,
    result: null, resultT0: 0,
    shake: 0,
    toast: null,
    overlay: null, // list shown on top (in-game menu, result, exit)
    drops: [], ripples: [], flyers: [], pops: {},
    pendingUpdate: false, lastInput: now(),
  };

  // ---------------------------------------------------------- geometry
  function boardGeom(n, x, y, size, coords) {
    var mc = size * (coords ? 0.068 : 0.05), m = mc;
    var cell = (size - 2 * m) / (n - 1);
    // Small boards (5 and 7 lines, used in lessons): keep stones inside the wood.
    if (n < 9) { cell = size / (n + 1.4); m = cell * 1.2; }
    return {
      n: n, x: x, y: y, S: size, m: m, mc: mc, cell: cell, coords: coords,
      px: function (p) { return x + m + (p % n) * cell; },
      py: function (p) { return y + m + Math.floor(p / n) * cell; },
    };
  }
  function gameGeom() {
    var n = S.screen === 'rush' && S.rush && S.rush.board ? S.rush.board.size
      : S.screen === 'sandbox' && S.sandbox && S.sandbox.board ? S.sandbox.board.size
        : (S.game ? S.game.size : settings.size);
    return PORT ? boardGeom(n, 50, 430, 1340, true) : boardGeom(n, 150, 130, 1900, true);
  }
  function menuGeom() { return PORT ? WQ.menuGeomP() : boardGeom(settings.size, 2060, 250, 1660, false); }
  var PANEL_X = 2250, PANEL_W = 1440;

  // ------------------------------------------------------------ sprites
  var sprites = { key: '' };
  function makeStoneSprite(colors, isWhite, rPx) {
    var size = Math.ceil(rPx * 2 + 4), c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), cx = size / 2, r = rPx;
    var grad = g.createRadialGradient(cx - r * 0.35, cx - r * 0.42, r * 0.05, cx, cx, r * 1.05);
    grad.addColorStop(0, colors[0]); grad.addColorStop(0.55, colors[1]); grad.addColorStop(1, colors[2]);
    g.fillStyle = grad;
    g.beginPath(); g.arc(cx, cx, r, 0, Math.PI * 2); g.fill();
    // Soft highlight (white stones get a gentler one).
    var hl = g.createRadialGradient(cx - r * 0.38, cx - r * 0.45, 0, cx - r * 0.38, cx - r * 0.45, r * 0.6);
    hl.addColorStop(0, isWhite ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl; g.beginPath(); g.arc(cx, cx, r, 0, Math.PI * 2); g.fill();
    // Rim.
    g.strokeStyle = isWhite ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.06)';
    g.lineWidth = Math.max(1, r * 0.03);
    g.beginPath(); g.arc(cx, cx, r - g.lineWidth / 2, 0, Math.PI * 2); g.stroke();
    return c;
  }
  function makeShadowSprite(color, rPx) {
    var size = Math.ceil(rPx * 3), c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), cx = size / 2;
    var grad = g.createRadialGradient(cx, cx, rPx * 0.6, cx, cx, rPx * 1.4);
    grad.addColorStop(0, color); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, size, size);
    return c;
  }
  function makeDotSprite(rgb, rPx) {
    var size = Math.ceil(rPx * 2), c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), cx = size / 2;
    var grad = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
    grad.addColorStop(0, 'rgba(' + rgb + ',1)'); grad.addColorStop(0.4, 'rgba(' + rgb + ',0.45)'); grad.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grad; g.fillRect(0, 0, size, size);
    return c;
  }
  function ensureSprites() {
    var t = theme(), key = t.id + '|' + scale.toFixed(4);
    if (sprites.key === key) return;
    var rPx = Math.max(40, 90 * scale * dpr / dpr); // logical 90px radius at device scale
    rPx = Math.max(24, Math.ceil(90 * scale));
    sprites = {
      key: key, rLogical: 90,
      black: makeStoneSprite(t.black, false, rPx),
      white: makeStoneSprite(t.white, true, rPx),
      shadow: makeShadowSprite(t.shadow, rPx),
      dot: makeDotSprite(t.particleColor, 32),
    };
  }
  /** Draws a stone of radius r (logical) at x,y. */
  function drawStone(c, color, x, y, r, alpha, lift) {
    var img = color === BLACK ? sprites.black : sprites.white;
    lift = lift || 0;
    var ga = c.globalAlpha;
    c.globalAlpha = ga * (alpha === undefined ? 1 : alpha) * (1 - Math.min(0.6, lift / (r * 3)));
    var sr = r * 1.5;
    c.drawImage(sprites.shadow, x - sr + r * 0.12 + lift * 0.35, y - sr + r * 0.18 + lift * 0.5, sr * 2, sr * 2);
    c.globalAlpha = ga * (alpha === undefined ? 1 : alpha);
    var s = r * (1 + Math.min(0.25, lift / (r * 8)));
    var k = (s * 2 + 4 * s / (img.width / 2 - 2)) ;
    c.drawImage(img, x - k / 2, y - lift - k / 2, k, k);
    c.globalAlpha = ga;
  }

  // -------------------------------------------------------- particles
  var particles = [];
  function resetParticles() {
    particles = [];
    var t = theme(), n = t.particle === 'star' ? 140 : t.particle === 'ink' ? 14 : 60;
    for (var i = 0; i < n; i++) particles.push(newParticle(t, true));
  }
  function newParticle(t, anywhere) {
    var p = { x: Math.random() * W, y: anywhere ? Math.random() * H : H + 40, ph: Math.random() * 6.28, rot: Math.random() * 6.28 };
    switch (t.particle) {
      case 'dust': p.r = 3 + Math.random() * 7; p.vx = (Math.random() - 0.5) * 12; p.vy = -10 - Math.random() * 25; p.a = 0.15 + Math.random() * 0.35; break;
      case 'ink': p.r = 120 + Math.random() * 260; p.vx = (Math.random() - 0.5) * 8; p.vy = (Math.random() - 0.5) * 8; p.a = 0.025 + Math.random() * 0.035; break;
      case 'spark': p.r = 3 + Math.random() * 6; p.vx = (Math.random() - 0.5) * 30; p.vy = -15 - Math.random() * 40; p.a = 0.3 + Math.random() * 0.6; break;
      case 'leaf':
        p.r = 18 + Math.random() * 22; p.vx = 20 + Math.random() * 30; p.vy = 40 + Math.random() * 50; p.a = 0.25 + Math.random() * 0.35;
        if (!anywhere) { p.y = -40; p.x = Math.random() * W - 400; }
        break;
      default: p.r = 1.5 + Math.random() * 3.5; p.vx = 0; p.vy = 0; p.a = 0.2 + Math.random() * 0.8; break;
    }
    return p;
  }
  function updateParticles(dt) {
    var t = theme();
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.ph += dt * (t.particle === 'star' ? 1.5 : 1);
      p.rot += dt * 0.8;
      p.x += (p.vx + (t.particle === 'leaf' ? Math.sin(p.ph) * 40 : 0)) * dt;
      p.y += p.vy * dt;
      var out = p.y < -60 || p.y > H + 60 || p.x < -500 || p.x > W + 500;
      if (t.particle !== 'star' && t.particle !== 'ink' && out) particles[i] = newParticle(t, false);
      if (t.particle === 'ink') { if (p.x < -400) p.x = W + 300; if (p.x > W + 400) p.x = -300; if (p.y < -400) p.y = H + 300; if (p.y > H + 400) p.y = -300; }
    }
  }
  function drawParticles(c) {
    var t = theme(), rgb = t.particleColor;
    c.save();
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      if (t.particle === 'leaf') {
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot + Math.sin(p.ph) * 0.6);
        c.fillStyle = 'rgba(' + rgb + ',' + p.a + ')';
        c.beginPath(); c.ellipse(0, 0, p.r, p.r * 0.32, 0, 0, Math.PI * 2); c.fill();
        c.restore();
      } else if (t.particle === 'ink') {
        var g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, 'rgba(' + rgb + ',' + p.a + ')'); g.addColorStop(1, 'rgba(' + rgb + ',0)');
        c.fillStyle = g; c.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      } else {
        var a = p.a * (t.particle === 'star' ? (0.5 + 0.5 * Math.sin(p.ph * 2 + i)) : (0.6 + 0.4 * Math.sin(p.ph * 3)));
        c.globalAlpha = a;
        var s = p.r * (t.particle === 'star' ? 4 : 5);
        c.drawImage(sprites.dot, p.x - s / 2, p.y - s / 2, s, s);
      }
    }
    c.restore();
  }

  // --------------------------------------------------------- background
  function drawScreenBg(c, t) {
    var g = c.createLinearGradient(0, 0, W * 0.3, H);
    g.addColorStop(0, t.bg[0]); g.addColorStop(0.55, t.bg[1]); g.addColorStop(1, t.bg[2]);
    c.fillStyle = g; c.fillRect(-W, -H, W * 3, H * 3);
    // Vignette.
    var v = c.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.65);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, t.id === 'ink' ? 'rgba(90,70,40,0.18)' : 'rgba(0,0,0,0.45)');
    c.fillStyle = v; c.fillRect(0, 0, W, H);
  }

  function drawBoardBase(c, g, t) {
    var x = g.x, y = g.y, s = g.S, n = g.n, i;
    // Shadow and frame.
    c.save();
    c.shadowColor = t.glow ? hexToRgba(t.frame, 0.5) : 'rgba(0,0,0,0.55)';
    c.shadowBlur = t.glow ? 80 : 70; c.shadowOffsetY = t.glow ? 0 : 30;
    rrect(c, x, y, s, s, s * 0.018); c.fillStyle = t.board[1]; c.fill();
    c.restore();
    var bgGrad = c.createLinearGradient(x, y, x + s, y + s);
    bgGrad.addColorStop(0, t.board[0]); bgGrad.addColorStop(0.5, t.board[1]); bgGrad.addColorStop(1, t.board[2]);
    rrect(c, x, y, s, s, s * 0.018); c.fillStyle = bgGrad; c.fill();
    c.save(); rrect(c, x, y, s, s, s * 0.018); c.clip();
    // Grain.
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (i = 0; i < t.grainLines; i++) {
      var y0 = y + rnd() * s, amp = s * (0.002 + rnd() * 0.012), freq = 1.5 + rnd() * 3.5, ph = rnd() * 6.28;
      c.beginPath();
      for (var k = 0; k <= 60; k++) {
        var tt = k / 60, xx = x + tt * s, yy = y0 + amp * Math.sin(ph + tt * freq * 6.28);
        if (k === 0) c.moveTo(xx, yy); else c.lineTo(xx, yy);
      }
      c.strokeStyle = t.grain; c.lineWidth = s * (0.0008 + rnd() * 0.0035); c.stroke();
    }
    if (t.particle === 'star') {
      for (i = 0; i < 160; i++) {
        c.fillStyle = 'rgba(255,255,255,' + (0.05 + rnd() * 0.25) + ')';
        c.beginPath(); c.arc(x + rnd() * s, y + rnd() * s, 1 + rnd() * 2.5, 0, 6.28); c.fill();
      }
    }
    // Soft light from the top-left.
    var light = c.createRadialGradient(x + s * 0.25, y + s * 0.2, 0, x + s * 0.25, y + s * 0.2, s * 1.1);
    light.addColorStop(0, t.id === 'neon' ? 'rgba(43,230,255,0.06)' : 'rgba(255,255,255,0.12)');
    light.addColorStop(1, 'rgba(0,0,0,0.06)');
    c.fillStyle = light; c.fillRect(x, y, s, s);
    c.restore();
    // Frame line.
    rrect(c, x + 3, y + 3, s - 6, s - 6, s * 0.016);
    c.strokeStyle = hexToRgba(t.frame, t.glow ? 0.9 : 0.45); c.lineWidth = t.glow ? 5 : 6; c.stroke();

    // Grid.
    var gx = x + g.m, gy = y + g.m, len = g.cell * (n - 1), lw = clamp(g.cell * 0.03, 2, 6.5);
    if (t.glow) {
      c.save(); c.shadowColor = t.line; c.shadowBlur = 24;
    }
    c.strokeStyle = t.line;
    for (i = 0; i < n; i++) {
      var edge = i === 0 || i === n - 1;
      c.lineWidth = edge ? lw * 2 : lw;
      c.beginPath(); c.moveTo(gx, gy + i * g.cell); c.lineTo(gx + len, gy + i * g.cell); c.stroke();
      c.beginPath(); c.moveTo(gx + i * g.cell, gy); c.lineTo(gx + i * g.cell, gy + len); c.stroke();
    }
    if (t.glow) c.restore();
    var b = new Go.Board(n);
    c.fillStyle = t.star;
    b.starPoints().forEach(function (p) {
      c.beginPath(); c.arc(g.px(p), g.py(p), clamp(g.cell * 0.1, 6, 22), 0, 6.28); c.fill();
    });
    if (g.coords) {
      var letters = 'ABCDEFGHJKLMNOPQRST';
      c.fillStyle = t.coord; c.font = font(Math.min(g.mc * 0.42, g.cell * 0.5), '600');
      c.textAlign = 'center'; c.textBaseline = 'middle';
      for (i = 0; i < n; i++) {
        var px = gx + i * g.cell, py = gy + i * g.cell;
        c.fillText(letters[i], px, y + g.mc * 0.48);
        c.fillText(letters[i], px, y + s - g.mc * 0.48);
        c.fillText(String(n - i), x + g.mc * 0.48, py);
        c.fillText(String(n - i), x + s - g.mc * 0.48, py);
      }
    }
  }

  function ensureBackground() {
    var t = theme(), group = S.screen === 'game' || S.screen === 'review' || S.screen === 'rush' || S.screen === 'sandbox' ? 'game' : S.screen === 'menu' || S.screen === 'splash' ? 'menu' : 'plain';
    var size = group === 'game' ? gameGeom().n : settings.size;
    var mg = group === 'menu' ? menuGeom() : null;
    var key = group + '|' + t.id + '|' + size + '|' + cw + 'x' + ch + '|' + W + 'x' + H + (mg ? '|' + Math.round(mg.S) + ',' + Math.round(mg.y) : '');
    if (key === bgKey) return;
    bgKey = key;
    bg.width = cw; bg.height = ch;
    bgCtx.setTransform(1, 0, 0, 1, 0, 0);
    bgCtx.fillStyle = t.bg[2]; bgCtx.fillRect(0, 0, cw, ch);
    bgCtx.setTransform(scale, 0, 0, scale, offX, offY);
    drawScreenBg(bgCtx, t);
    if (group === 'game') {
      drawBoardBase(bgCtx, gameGeom(), t);
    } else if (group === 'menu' && mg.S >= 400) {
      drawBoardBase(bgCtx, mg, t);
    }
  }

  // --------------------------------------------------------- lists/menus
  /** items: {label, value?: fn, ok?: fn, change?: fn(step), primary?} */
  function List(items, index) {
    this.items = items;
    this.index = index || 0;
    this.barY = null;
    this.t0 = now();
  }
  List.prototype.move = function (d) {
    this.index = (this.index + d + this.items.length) % this.items.length;
    Sound.tick(0, 0.06);
  };
  List.prototype.key = function (k) {
    var it = this.items[this.index];
    if (k === 'up') this.move(-1);
    else if (k === 'down') this.move(1);
    else if ((k === 'left' || k === 'right') && it.change) { it.change(k === 'left' ? -1 : 1); Sound.tick(0, 0.08); }
    else if (k === 'ok') {
      if (it.ok) { Sound.select(); it.ok(); } else if (it.change) { it.change(1); Sound.tick(0, 0.08); }
    }
  };
  List.prototype.draw = function (c, x, y, w, itemH, gap, opts) {
    var t = theme(), self = this, n = this.items.length;
    opts = opts || {};
    var targetY = y + this.index * (itemH + gap);
    if (this.barY === null) this.barY = targetY;
    this.barY = lerp(this.barY, targetY, 0.28);
    var pulse = 0.5 + 0.5 * Math.sin(now() / 260);
    // Sliding focus bar.
    c.save();
    if (t.glow) { c.shadowColor = t.accent; c.shadowBlur = 40; }
    rrect(c, x - 10, this.barY - 6, w + 20, itemH + 12, 44);
    c.fillStyle = t.panelHi; c.fill();
    c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.65 + 0.35 * pulse); c.stroke();
    c.restore();
    var fs = opts.fontSize || 70;
    for (var i = 0; i < n; i++) {
      var it = this.items[i], iy = y + i * (itemH + gap), focused = i === self.index;
      listHit(self, i, x, iy, w, itemH, gap, fs);
      var appear = ease.outCubic(prog(this.t0, 380, i * 45));
      c.save();
      c.globalAlpha *= appear;
      c.translate((1 - appear) * -60, 0);
      if (!focused) { rrect(c, x, iy, w, itemH, 40); c.fillStyle = it.primary ? t.panelHi : t.panel; c.fill(); }
      var cy = iy + itemH / 2 + fs * 0.02;
      if (it.value) {
        ZH.draw(c, it.label, x + 56, cy, fs * 0.86, focused ? t.text : t.sub, { weight: '500' });
        var val = it.value(), vw = ZH.measure(c, val, fs, { weight: 'bold' });
        var right = x + w - 130;
        ZH.draw(c, val, right, cy, fs, t.text, { weight: 'bold', align: 'right' });
        var nudge = focused ? Math.sin(now() / 200) * 6 : 0;
        c.fillStyle = focused ? t.accent : hexToRgba(t.text, 0.22);
        drawTriangle(c, x + w - 62 + nudge, cy, fs * 0.26, 1);
        drawTriangle(c, right - vw - 58 - nudge, cy, fs * 0.26, -1);
      } else if (it.sub && self.big) {
        ZH.draw(c, it.label, x + 80, cy - fs * 0.33, fs, t.text, { weight: 'bold', serif: true });
        ZH.draw(c, it.sub, x + 86, cy + fs * 0.6, fs * 0.5, t.sub, { weight: '500' });
        c.fillStyle = focused ? t.accent : hexToRgba(t.text, 0.25);
        drawTriangle(c, x + w - 90 + (focused ? Math.sin(now() / 200) * 8 : 0), cy, fs * 0.22, 1);
      } else {
        ZH.draw(c, it.label, opts.center ? x + w / 2 : x + (self.big ? 80 : 56), cy, self.big ? fs * 0.72 : fs,
          focused || it.primary ? t.text : t.sub, { weight: focused || it.primary ? 'bold' : '500', align: opts.center ? 'center' : 'left' });
      }
      c.restore();
    }
  };
  function listHit(l, i, x, y, w, h, gap, fs) {
    var it = l.items[i], g = Math.min(gap / 2, 12);
    hit(x - 10, y - g, w + 20, h + 2 * g, function (p) {
      l.index = i;
      if (it.ok) { Sound.select(); it.ok(); return; }
      if (it.change) {
        // A value item: the left arrow steps back, anywhere else steps forward.
        var vw = ZH.measure(ctx, it.value ? it.value() : '', fs, { weight: 'bold' }), right = x + w - 130;
        it.change(p.x < right - vw - 10 && p.x > right - vw - 150 ? -1 : 1);
        Sound.tick(0, 0.08);
      }
    }, function () { if (l.index !== i) { l.index = i; Sound.tick(0, 0.04); } });
  }
  function drawTriangle(c, x, y, r, dir) {
    c.beginPath();
    c.moveTo(x + dir * r, y); c.lineTo(x - dir * r * 0.7, y - r); c.lineTo(x - dir * r * 0.7, y + r);
    c.closePath(); c.fill();
  }

  /** "按 OK …" becomes "點一下 …" for mouse and touch players. */
  function okWord(text) { return S.pointer || PORT ? text.replace('按 OK', '點一下') : text; }

  // ------------------------------------------------------------- toast
  function toast(text) { S.toast = { text: text, t0: now() }; }

  // ------------------------------------------------------------ game
  function replay(size, moves, handicap, setupStones, setupToMove) {
    var b = new Go.Board(size);
    if (setupStones && setupStones.length === b.area) {
      for (var p = 0; p < b.area; p++) { var col = +setupStones[p]; if (col) b.setup(p, col); }
      b.setToMove(setupToMove || BLACK);
    } else {
      var hc = Go.handicapPoints(size, handicap || 0);
      if (hc.length) { hc.forEach(function (q) { b.setup(q, BLACK); }); b.setToMove(WHITE); }
    }
    for (var i = 0; i < moves.length; i++) b.play(moves[i]);
    b.lastCaptured = [];
    return b;
  }
  function saveGame() {
    if (!S.game || S.game.ts || S.game.isPractice) return; // puzzles and practice branches are not saved
    var o = { size: S.game.size, human: S.game.human, kyu: S.game.kyu, rules: S.game.rules, moves: S.game.moves, finished: !!S.result, pvp: !!S.game.pvp, isRank: !!S.game.isRank };
    if (S.game.setupStones) { o.setupStones = S.game.setupStones; o.setupToMove = S.game.setupToMove; }
    store('weiqi.game', o);
  }
  function savedGame() {
    var g = load('weiqi.game', null);
    return g && !g.finished && g.moves && g.moves.length > 0 ? g : null;
  }
  function humansTurn() {
    return S.game && !S.game.ending && (S.game.pvp || S.game.board.toMove === S.game.human) && !S.result && !S.thinking && (!S.game.ts || S.game.ts.state === 'play');
  }
  function difficulty() { return Go.strength(S.game ? S.game.kyu : settings.kyu); }

  function enterGame(g) {
    ai.cancel();
    var rules = {};
    Object.keys(DEFAULT_RULES).forEach(function (k) { rules[k] = g.rules && g.rules[k] !== undefined ? g.rules[k] : DEFAULT_RULES[k]; });
    var kyu = typeof g.kyu === 'number' ? g.kyu : OLD_DIFF_KYU[g.diff] || 25;
    S.returnRv = null;
    S.game = {
      size: g.size, human: g.human, kyu: kyu, rules: rules, moves: g.moves.slice(),
      board: replay(g.size, g.moves, rules.handicap, g.setupStones, g.setupToMove),
      pvp: !!g.pvp, isRank: !!g.isRank, setupStones: g.setupStones || null, setupToMove: g.setupToMove || BLACK,
    };
    ai.komi = rules.komi;
    ai.allowPass = captureGoal(rules) ? false : rules.allowPass;
    KOMI = rules.komi;
    var b = S.game.board;
    S.cursor = b.lastMove !== PASS ? b.lastMove : b.point((g.size / 2) | 0, (g.size / 2) | 0);
    var geo = gameGeom();
    S.cursorX = geo.px(S.cursor); S.cursorY = geo.py(S.cursor);
    S.thinking = false; S.hint = null; S.blackProb = null; S.result = null; S.overlay = null;
    S.drops = []; S.ripples = []; S.flyers = []; S.pops = {};
    S.screen = 'game';
    saveGame();
    if (!S.game.pvp && b.toMove !== S.game.human && !b.isOver()) runAi(b.lastMove === PASS && b.moveCount > 0);
  }
  function enterPractice(rv, startIdx, hintPt) {
    ai.cancel();
    var rules = {
      allowPass: true, autoJudge: 'off', komi: rv.komi !== undefined ? rv.komi : 7.5,
      handicap: rv.handicap || 0, winMode: rv.winMode || 'score', atariAssist: settings.rules.atariAssist || 'atari',
    };
    var moves = rv.moves.slice(0, startIdx);
    S.returnRv = rv;
    S.game = {
      size: rv.size, human: rv.human, kyu: rv.kyu || settings.kyu, rules: rules, moves: moves,
      board: replay(rv.size, moves, rules.handicap), pvp: !!rv.pvp, isPractice: true,
    };
    ai.komi = rules.komi;
    ai.allowPass = captureGoal(rules) ? false : true;
    KOMI = rules.komi;
    var b = S.game.board;
    var showHint = hintPt !== null && hintPt !== undefined && b.cells[hintPt] === EMPTY;
    S.cursor = showHint ? hintPt : (b.lastMove !== PASS ? b.lastMove : b.point((rv.size / 2) | 0, (rv.size / 2) | 0));
    var geo = gameGeom();
    S.cursorX = geo.px(S.cursor); S.cursorY = geo.py(S.cursor);
    S.thinking = false; S.hint = showHint ? { p: hintPt, t0: now() } : null;
    S.blackProb = null; S.result = null; S.overlay = null;
    S.drops = []; S.ripples = []; S.flyers = []; S.pops = {};
    S.screen = 'game';
    toast('試下不會算進成績喔');
    if (!S.game.pvp && b.toMove !== S.game.human && !b.isOver()) runAi(b.lastMove === PASS && b.moveCount > 0);
  }
  function newGame() {
    var r = settings.rules;
    enterGame({
      size: settings.size, human: settings.human, kyu: settings.kyu,
      rules: { allowPass: r.allowPass, autoJudge: r.autoJudge, komi: r.komi, handicap: r.handicap, winMode: r.winMode, atariAssist: r.atariAssist },
      moves: [], pvp: settings.opponent === 'family',
    });
  }

  function applyMove(p) {
    var b = S.game.board.copy();
    if (!b.play(p, true)) return false;
    S.game.board = b;
    S.game.moves.push(p);
    S.hint = null;
    var t = now();
    if (p !== PASS) {
      S.drops.push({ p: p, t0: t });
      S.ripples.push({ p: p, t0: t + 230 });
      Sound.stone(0.2);
      var capturer = b.cells[p];
      b.lastCaptured.forEach(function (q, i) {
        S.flyers.push({ p: q, color: Go.opponent(capturer), to: capturer, t0: t + 260, delay: i * 45 });
      });
      if (b.lastCaptured.length) {
        Sound.capture(b.lastCaptured.length);
        S.pops[capturer] = t + 900 + b.lastCaptured.length * 45;
      }
    }
    saveGame();
    return true;
  }

  /** Ends a capture-go game as soon as either side reaches the target captures. */
  function checkCaptureWin() {
    var g = S.game;
    if (!g || g.ts || g.ending || S.result) return false;
    var goal = captureGoal(g.rules);
    if (!goal) return false;
    var b = g.board;
    if (b.capB < goal && b.capW < goal) return false;
    var winner = b.capB >= goal ? BLACK : WHITE;
    g.ending = true;
    ai.cancel(); S.thinking = false;
    setTimeout(function () {
      if (S.game !== g || S.result) return;
      endWith(winner === g.human, (winner === BLACK ? '黑棋' : '白棋') + '先吃掉 ' + goal + ' 顆！', null, '吃子棋勝負已分', winner);
    }, 950);
    return true;
  }

  /** Gently warns the side about to move if the last stone put one of its groups into atari. */
  function notifyAtari(p) {
    var g = S.game;
    if (!g || (g.ts && g.ts.kind !== 'mission') || g.ending || S.result || p === PASS) return;
    var mode = g.rules && g.rules.atariAssist;
    if (!mode || mode === 'off') return;
    var b = g.board, target = b.toMove;
    if (!g.pvp && target !== g.human) return;
    var ns = b.nb[p], warned = false;
    for (var i = 0; i < ns.length; i++) {
      var n = ns[i];
      if (b.cells[n] === target && b.liberties(n, 2) === 1) { warned = true; break; }
    }
    if (!warned) return;
    var msg = g.pvp ? (target === BLACK ? '黑棋' : '白棋') + '小心，有棋子快被吃掉了！' : '小心，有棋子快被吃掉了！';
    toast(msg);
    var tm = now();
    if (tm - (S.lastAtariVoice || 0) > 6000) {
      S.lastAtariVoice = tm;
      Speech.say(msg);
    }
  }

  function place() {
    var ts = S.game.ts;
    if (ts && ts.kind === 'lesson') { lessonOk(); return; }
    if (ts && ts.kind !== 'mission') { tsPlace(); return; }
    if (!humansTurn()) return;
    var b = S.game.board;
    if (!b.isLegal(S.cursor)) {
      S.shake = now();
      Sound.illegal();
      toast(b.cells[S.cursor] !== EMPTY ? '這裡已經有棋子了' : S.cursor === b.ko ? '打劫！要先下別的地方' : '這裡不能下喔');
      return;
    }
    var pt = S.cursor;
    applyMove(pt);
    if (missionCheck()) return;
    if (checkCaptureWin()) return;
    var pvp = S.game.pvp;
    if (pvp) notifyAtari(pt);
    if (S.game.board.isOver()) finish(); else autoJudge(function () { if (!pvp) runAi(false); });
  }

  function canPass() {
    return S.game.rules.allowPass || !Go.hasUsefulMove(S.game.board, S.game.board.toMove);
  }

  /** Ends the game by itself when the result is clear (rule "自動判斷輸贏"). */
  function autoJudge(next) {
    var g = S.game, b = g.board, mode = g.rules.autoJudge;
    if (mode === 'off' || captureGoal(g.rules) || b.moveCount < b.area * (mode === 'end' ? 0.35 : 0.3)) { next(); return; }
    S.thinking = true;
    var snap = b.copy();
    ai.score(snap, 160).then(function (est) {
      if (S.game !== g || S.game.board.moveCount !== snap.moveCount) return;
      S.thinking = false;
      var j = Go.judge(est, g.rules.komi, mode, snap);
      if (!j.decided) { next(); return; }
      var margin = est.winner === j.winner ? Math.abs(est.score) : Math.abs(j.expectedLead);
      var who = g.pvp ? (j.winner === BLACK ? '黑棋' : '白棋') : j.winner === g.human ? '你' : '電腦';
      endWith(j.winner === g.human, (j.winner === BLACK ? '黑棋' : '白棋') + '贏 ' + margin + ' 目', est,
        mode === 'end' ? '下完了，系統自動算輸贏' : who + '領先很多，系統判斷結束', j.winner);
    }).catch(function () { /* cancelled */ });
  }

  function humanPass() {
    if (!humansTurn()) return;
    if (!canPass()) { S.overlay = null; toast('這個規則不能跳過喔'); return; }
    S.overlay = null;
    var who = S.game.board.toMove;
    applyMove(PASS);
    if (S.game.pvp) {
      toast((who === BLACK ? '黑棋' : '白棋') + '跳過了' + (S.game.rules.allowPass ? '，兩邊都跳過就結束' : ''));
      if (S.game.board.isOver()) finish();
      return;
    }
    toast('你跳過了一手');
    if (S.game.board.isOver()) finish(); else runAi(true);
  }

  function runAi(opponentPassed) {
    S.thinking = true;
    var snap = S.game.board.copy(), started = now(), game = S.game;
    ai.decide(snap, difficulty(), opponentPassed).then(function (d) {
      var wait = Math.max(0, 450 - (now() - started));
      setTimeout(function () {
        if (S.game !== game || !S.thinking) return;
        S.thinking = false;
        if (d.type === 'play') {
          S.blackProb = snap.toMove === BLACK ? d.winRate : 1 - d.winRate;
          applyMove(d.point);
        } else if (d.type === 'pass') {
          applyMove(PASS);
          toast(S.game.rules.allowPass ? '電腦跳過了，你也跳過就結束' : '電腦沒有地方下了');
        } else {
          endWith(true, '電腦認輸了', null, '', S.game.human);
          return;
        }
        if (checkCaptureWin()) return;
        if (d.type === 'play') notifyAtari(d.point);
        if (S.game.board.isOver()) finish(); else if (d.type === 'play') autoJudge(function () {});
      }, wait);
    }).catch(function () { /* cancelled */ });
  }

  function finish() {
    var game = S.game, snap = game.board.copy();
    if (captureGoal(game.rules)) {
      if (snap.capB === snap.capW) {
        endWith(true, '黑棋和白棋都吃掉 ' + snap.capB + ' 顆', null, '雙方都跳過，平手！', 0);
      } else {
        var w = snap.capB > snap.capW ? BLACK : WHITE;
        endWith(w === game.human, '黑棋吃 ' + snap.capB + ' 顆・白棋吃 ' + snap.capW + ' 顆', null, '雙方都跳過，比吃子數', w);
      }
      return;
    }
    S.thinking = true;
    ai.score(snap, 400).then(function (est) {
      if (S.game !== game) return;
      S.thinking = false;
      var margin = Math.abs(est.score), win = est.winner === S.game.human;
      endWith(win, (est.winner === BLACK ? '黑棋' : '白棋') + '贏 ' + margin + ' 目', est, '雙方都跳過，開始算輸贏', est.winner);
    }).catch(function () { /* cancelled */ });
  }

  function endWith(humanWon, detail, est, reason, winner) {
    if (S.game && S.game.ts) { missionEnd(humanWon, detail, est); return; }
    var title = winner === 0 ? '平手！' : humanWon ? '你贏了！' : '電腦贏了';
    if (S.game.pvp && winner !== 0) { title = winner === WHITE ? '白棋贏了！' : '黑棋贏了！'; humanWon = true; }
    S.result = { title: title, detail: detail, est: est, won: humanWon, reason: reason || '' };
    WQ.recordGame(winner, detail);
    S.resultT0 = now();
    S.overlay = resultList();
    saveGame();
    if (humanWon) Sound.win(); else Sound.lose();
  }

  function resign() {
    if (S.result) return;
    ai.cancel(); S.thinking = false;
    if (S.game.pvp) {
      var loser = S.game.board.toMove;
      endWith(false, (loser === BLACK ? '黑棋' : '白棋') + '認輸了', null, '', Go.opponent(loser));
      return;
    }
    endWith(false, '你認輸了', null, '', Go.opponent(S.game.human));
  }

  function undo() {
    if (S.game && S.game.isRank) { Sound.illegal(); toast('升等戰不能悔棋喔'); return; }
    ai.cancel();
    S.thinking = false; S.result = null; S.hint = null; S.overlay = null;
    var g = S.game, moves = g.moves;
    g.ending = false;
    if (!moves.length) return;
    if (g.pvp) moves.pop();
    else do { moves.pop(); } while (moves.length && replay(g.size, moves, g.rules.handicap, g.setupStones, g.setupToMove).toMove !== g.human);
    g.board = replay(g.size, moves, g.rules.handicap, g.setupStones, g.setupToMove);
    S.drops = []; S.ripples = []; S.flyers = [];
    saveGame();
    toast('退回一步了');
    if (!g.pvp && g.board.toMove !== g.human) runAi(false);
  }

  function requestHint() {
    S.overlay = null;
    if (S.game && S.game.isRank) { Sound.illegal(); toast('升等戰不能看提示喔'); return; }
    if (!humansTurn()) return;
    S.thinking = true;
    var game = S.game, snap = game.board.copy();
    ai.hint(snap).then(function (p) {
      if (S.game !== game) return;
      S.thinking = false;
      if (p === PASS) { toast('建議你跳過這一手'); return; }
      S.hint = { p: p, t0: now() };
      S.cursor = p;
      toast('建議你下在這裡');
    }).catch(function () { /* cancelled */ });
  }

  function toMenu() {
    ai.cancel();
    S.thinking = false;
    transition(function () { S.screen = 'menu'; S.overlay = null; buildMainMenu('main'); });
  }

  // ------------------------------------------------------------- lists
  var mainMenu = null, menuPage = 'main';
  function buildMainMenu(page) {
    if (page && page !== menuPage) { menuPage = page; mainMenu = null; menuT0 = now(); }
    var items = [], saved = savedGame();
    if (menuPage === 'main') {
      items.push({ label: '開始下棋', primary: true, sub: '跟電腦或家人下一盤圍棋', ok: function () { Sound.select(); buildMainMenu('play'); } });
      items.push({ label: '教學關卡', primary: true, sub: '從認識圍棋開始，一關一關學', ok: openCats });
      var ds = WQ.dailyStreak();
      items.push({ label: '每日一題', primary: true, sub: WQ.dailyDone() ? '今天做完了！連續 ' + ds + ' 天' : ds ? '已經連續 ' + ds + ' 天，今天也來一題' : '每天一題，天天進步', ok: function () { WQ.openDaily(); } });
      items.push({ label: '我的貼紙', primary: true, sub: '收集了 ' + WQ.stickerCount() + ' / ' + WQ.STICKERS.length + ' 張', ok: function () { WQ.openStickers(); } });
      var rkSub = WQ.rank ? '認證 ' + WQ.rank.currentKyu + ' 級・紀錄和報告' : '下棋紀錄和學習報告';
      items.push({ label: '我的成績', primary: true, sub: rkSub, ok: function () { WQ.openRecords(); } });
      items.push({ label: '設定', primary: true, sub: '畫面、聲音、每天遊戲時間', ok: function () { S.overlay = avList(); } });
      mainMenu = new List(items, mainMenu ? Math.min(mainMenu.index, items.length - 1) : 0);
      mainMenu.big = true;
      return;
    }
    if (saved) items.push({ label: '繼續上一盤', primary: true, ok: function () { transition(function () { enterGame(saved); }); } });
    items.push({ label: '開始新的一盤', primary: !saved, ok: function () { transition(newGame); } });
    if (WQ.rankMenuLabel) items.push({ label: WQ.rankMenuLabel(), ok: function () { WQ.startRankGame(); } });
    items.push({
      label: '棋盤大小', value: function () { return settings.size + ' 路'; },
      change: function (d) { settings.size = SIZES[(SIZES.indexOf(settings.size) + d + SIZES.length) % SIZES.length]; saveSettings(); restartDemo(); },
    });
    items.push({
      label: '對手', value: function () { return settings.opponent === 'family' ? '家人・輪流下' : '電腦'; },
      change: function () { settings.opponent = settings.opponent === 'family' ? 'ai' : 'family'; saveSettings(); buildMainMenu(); },
    });
    if (settings.opponent !== 'family') {
      items.push({
        label: '我的棋子', value: function () { return settings.human === BLACK ? '黑棋・先下' : '白棋・後下'; },
        change: function () { settings.human = Go.opponent(settings.human); saveSettings(); },
      });
      items.push({
        // Right = stronger (fewer kyu). International kyu ranks, 30 = beginner.
        label: '電腦棋力', value: function () { return Go.strength(settings.kyu).label; },
        change: function (d) { settings.kyu = Math.max(Go.MIN_KYU, Math.min(Go.MAX_KYU, settings.kyu - d)); saveSettings(); },
      });
    }
    var cap = captureGoal(settings.rules);
    items.push({ label: cap ? '規則設定（吃 ' + cap + ' 顆）' : '規則設定', ok: function () { S.overlay = rulesList(); } });
    if (WQ.openSandbox) items.push({ label: '自由擺棋（圍棋白板）', ok: function () { WQ.openSandbox(); } });
    mainMenu = new List(items, mainMenu ? Math.min(mainMenu.index, items.length - 1) : 0);
  }
  function themeItem() {
    return {
      label: '畫面主題', value: function () { return theme().name; },
      change: function (d) { settings.theme = (settings.theme + d + THEMES.length) % THEMES.length; saveSettings(); resetParticles(); },
    };
  }
  function musicItem() {
    return {
      label: '音樂', value: function () { return settings.music !== false ? '開' : '關'; },
      change: function () { settings.music = settings.music === false; Music.setEnabled(settings.music); saveSettings(); },
    };
  }
  function soundItem() {
    return {
      label: '聲音', value: function () { return settings.sound !== false ? '開' : '關'; },
      change: function () { settings.sound = settings.sound === false; Sound.setEnabled(settings.sound); saveSettings(); },
    };
  }
  function voiceItem() {
    return {
      label: '唸題目', value: function () { return settings.voice !== false ? '開' : '關'; },
      change: function () { settings.voice = settings.voice === false; saveSettings(); if (settings.voice) Speech.say('我會把題目唸給你聽'); else Speech.stop(); },
    };
  }
  function atariAssistItem(rulesObj) {
    var target = rulesObj || settings.rules;
    return {
      label: '新手輔助',
      value: function () {
        var cur = target.atariAssist || 'off';
        var found = ATARI_MODES.filter(function (m) { return m[0] === cur; })[0];
        return found ? found[1] : '關掉';
      },
      change: function (d) {
        var modes = ATARI_MODES.map(function (m) { return m[0]; });
        var i = modes.indexOf(target.atariAssist || 'off');
        var next = modes[(i < 0 ? 0 : i + d + modes.length) % modes.length];
        target.atariAssist = next;
        settings.rules.atariAssist = next;
        saveSettings();
      },
    };
  }
  function avList() {
    var profItem = WQ.openProfiles ? [{ label: '換人玩（' + WQ.activeProfile().name + '）', ok: function () { WQ.openProfiles(); } }] : [];
    var l = new List([themeItem(), musicItem(), soundItem()].concat(Speech.available() ? [voiceItem()] : []).concat(IS_WEB || HAS_TOUCH ? [tapItem()] : []).concat([WQ.limitItem()]).concat(profItem).concat([{ label: '進度備份碼', ok: function () { WQ.openBackup(); } }, { label: '完成', primary: true, ok: function () { S.overlay = null; } }]));
    l.kind = 'av';
    return l;
  }
  function rulesList(idx) {
    var r = settings.rules, isCap = captureGoal(r) > 0;
    var items = [
      {
        label: '勝負方式',
        value: function () {
          var found = WIN_MODES.filter(function (m) { return m[0] === (r.winMode || 'score'); })[0];
          return found ? found[1] : '數地比輸贏';
        },
        change: function (d) {
          var modes = WIN_MODES.map(function (m) { return m[0]; });
          var i = modes.indexOf(r.winMode || 'score');
          r.winMode = modes[(i < 0 ? 0 : i + d + modes.length) % modes.length];
          saveSettings();
          S.overlay = rulesList(0);
          S.overlay.t0 = now() - 400;
        },
      },
      atariAssistItem(r),
    ];
    if (!isCap) {
      items.push({
        label: '可以跳過', value: function () { return r.allowPass ? '可以' : '不行'; },
        change: function () { r.allowPass = !r.allowPass; if (!r.allowPass && r.autoJudge === 'off') r.autoJudge = 'end'; saveSettings(); },
      });
      items.push({
        label: '自動判斷輸贏', value: function () { return JUDGE_MODES.filter(function (m) { return m[0] === r.autoJudge; })[0][1]; },
        change: function (d) {
          var modes = JUDGE_MODES.filter(function (m) { return r.allowPass || m[0] !== 'off'; }).map(function (m) { return m[0]; });
          var i = modes.indexOf(r.autoJudge);
          r.autoJudge = modes[(i + d + modes.length) % modes.length];
          saveSettings();
        },
      });
      items.push({
        label: '貼目', value: function () { return r.komi ? r.komi + ' 目' : '不貼目'; },
        change: function (d) { var i = KOMIS.indexOf(r.komi); r.komi = KOMIS[((i < 0 ? 0 : i) + d + KOMIS.length) % KOMIS.length]; saveSettings(); },
      });
    }
    items.push({
      label: '讓子', value: function () { return r.handicap ? '讓 ' + r.handicap + ' 子' : '不讓子'; },
      change: function (d) {
        var opts = [0, 2, 3, 4, 5].concat(settings.size >= 13 ? [6, 7, 8, 9] : []);
        var i = opts.indexOf(r.handicap);
        r.handicap = opts[((i < 0 ? 0 : i) + d + opts.length) % opts.length];
        r.komi = r.handicap ? 0.5 : 7.5;
        saveSettings();
      },
    });
    items.push({ label: '完成', primary: true, ok: function () { S.overlay = null; if (S.screen === 'menu' && menuPage === 'play') buildMainMenu(); } });
    var l = new List(items, idx || 0);
    l.kind = 'rules';
    return l;
  }
  function gameMenu() {
    var prac = !!(S.game && S.game.isPractice), isRank = !!(S.game && S.game.isRank);
    var items = [{ label: '繼續下棋', primary: true, ok: function () { S.overlay = null; } }];
    if (prac) items.push({ label: '回到覆盤', ok: function () { WQ.returnToReview(); } });
    if (canPass()) items.push({ label: S.game.rules.allowPass ? '跳過這一手' : '沒地方下，跳過', ok: humanPass });
    if (!isRank) {
      items.push({ label: '退回一步', ok: undo });
      items.push({ label: '給我提示', ok: requestHint });
      items.push(atariAssistItem(S.game.rules));
    }
    items = items.concat([
      themeItem(),
      musicItem(),
      soundItem(),
    ]);
    if (!prac) items.push({ label: '認輸', ok: resign });
    items.push({ label: '回到主畫面', ok: toMenu });
    var l = new List(items);
    l.kind = 'game';
    return l;
  }
  function resultList() {
    var items = S.game && S.game.isPractice
      ? [
          { label: '回到覆盤', primary: true, ok: function () { WQ.returnToReview(); } },
          { label: '退回一步', ok: undo },
          { label: '回到主畫面', ok: toMenu },
        ]
      : S.game && S.game.isRank
        ? [
            { label: '再來一場升等戰', primary: true, ok: function () { WQ.startRankGame(); } },
            { label: '看覆盤', ok: function () { WQ.openReview(); } },
            { label: '回到主畫面', ok: toMenu },
          ]
        : [
            { label: '再下一盤', primary: true, ok: function () { transition(newGame); } },
            { label: '看覆盤', ok: function () { WQ.openReview(); } },
            { label: '退回一步', ok: undo },
            { label: '回到主畫面', ok: toMenu },
          ];
    var l = new List(items);
    l.kind = 'result'; l.side = true;
    return l;
  }
  function exitList() {
    var l = new List([
      { label: '取消', primary: true, ok: function () { S.overlay = null; } },
      { label: '離開', ok: function () { if (Native && Native.exitApp) Native.exitApp(); else S.overlay = null; } },
    ]);
    l.kind = 'exit';
    return l;
  }

  // ------------------------------------------------------------ 教學關卡
  // Levels come from two data files: TSUMEGO (problems the solver checks) and
  // LESSONS (lessons, counting and choice questions, small games). They are
  // grouped into four categories; inside a category a chapter opens once most
  // of the previous chapter is solved.
  var TS = window.TSUMEGO || { chapters: [], problems: [] };
  var LS = window.LESSONS || { chapters: [] };
  var tsProgress = {};
  function reloadTsProgress() {
    var d = load('weiqi.tsumego', null) || {};
    Object.keys(tsProgress).forEach(function (k) { delete tsProgress[k]; });
    tsProgress.solved = d.solved || {};
    tsProgress.fail = d.fail || {};
    if (d.needReview) tsProgress.needReview = d.needReview;
  }
  reloadTsProgress();
  function reloadProfileState() {
    ai.cancel();
    S.game = null; S.rv = null; S.rush = null; S.result = null; S.hint = null; S.thinking = false;
    S.restPop = null; S.restNext = 0; S.stickerQueue = []; S.stickerPop = null; S.rankPop = null; S.returnRv = null;
    loadSettingsInto();
    reloadTsProgress();
    if (WQ.reloadStickers) WQ.reloadStickers();
    if (WQ.reloadRecords) WQ.reloadRecords();
    if (WQ.reloadPractice) WQ.reloadPractice();
    if (WQ.reloadRank) WQ.reloadRank();
    if (WQ.checkStickers) WQ.checkStickers(true);
    bgKey = ''; sprites.key = '';
    resetParticles();
    restartDemo();
    S.screen = 'menu';
    buildMainMenu('main');
  }
  var TS_UNLOCK_RATE = 0.7;
  var GOALS = {
    capture: { text: '吃掉白棋！', color: WHITE, tip: '把有記號的白棋吃掉。', fail: '白棋跑掉了' },
    escape: { text: '救出黑棋！', color: BLACK, tip: '讓有記號的黑棋逃出來，有三口氣就安全了。', fail: '黑棋逃不掉了' },
    kill: { text: '殺死白棋！', color: WHITE, tip: '不要讓有記號的白棋做出兩個眼。', fail: '白棋活起來了' },
    live: { text: '讓黑棋活！', color: BLACK, tip: '幫有記號的黑棋做出兩個眼。', fail: '黑棋活不了了' },
    connect: { text: '連起來！', color: BLACK, tip: '把兩塊有記號的黑棋連在一起，不要被白棋切斷。', fail: '黑棋被切斷了' },
    cut: { text: '切斷白棋！', color: WHITE, tip: '不要讓兩塊有記號的白棋連起來。', fail: '白棋連起來了' },
  };
  var COURSE_DEF = [
    { title: '入門', sub: '認識棋盤和氣，還有哪裡不能下', stones: '00000' + '02000' + '00100' + '00010' + '00000',
      chapters: ['@intro', '@count', '@forbid'] },
    { title: '吃子', sub: '吃子和逃跑，還有對殺打劫', stones: '00000' + '00100' + '01210' + '00000' + '00000',
      chapters: ['吃掉白棋', '逃跑、長氣', '征子和門吃', '連接和切斷', '對殺', '撲和倒撲', '~接不歸', '打劫'] },
    { title: '死活', sub: '做出兩個眼，或破掉白棋的眼', stones: '00000' + '00000' + '22222' + '11111' + '10101',
      chapters: ['做兩個眼', '破眼殺棋', '真眼假眼', '~假眼殺棋', '四格的眼', '五格的眼', '眼裡有子', '雙活', '挑戰題'] },
    { title: '數地和下棋', sub: '學會數地，再跟電腦下棋', stones: '01200' + '01200' + '01120' + '00120' + '00120',
      chapters: ['@territory', '@mission', '@dir', '~@corner', '~@shape', '~@endgame'] },
  ];
  var CATS = COURSE_DEF.map(function (d) {
    var chs = [];
    d.chapters.forEach(function (name) {
      // "~": a chapter added later. It does not lock the chapters after it,
      // so children who already opened those keep them.
      var side = name.charAt(0) === '~', chap = null;
      if (side) name = name.slice(1);
      if (name.charAt(0) === '@') {
        LS.chapters.forEach(function (c) { if (c.key === name.slice(1)) chap = { key: c.key, title: c.title, intro: c.intro, kyu: c.kyu, levels: c.levels }; });
      } else {
        TS.chapters.forEach(function (c, i) {
          if (c.title === name) chap = { title: c.title, intro: c.intro, kyu: c.kyu, levels: TS.problems.filter(function (p) { return p.ch === i + 1; }) };
        });
      }
      if (!chap || !chap.levels.length) return;
      chap.side = side;
      chap.levels.forEach(function (l) { if (!l.kind) l.kind = 'puzzle'; });
      chs.push(chap);
    });
    return { title: d.title, sub: d.sub, stones: d.stones, chapters: chs };
  }).filter(function (c) { return c.chapters.length; });
  function chapterByKey(key) {
    for (var i = 0; i < CATS.length; i++) for (var j = 0; j < CATS[i].chapters.length; j++) if (CATS[i].chapters[j].key === key) return CATS[i].chapters[j];
    return null;
  }
  var ALL_LEVELS = [];
  CATS.forEach(function (cat) { cat.chapters.forEach(function (ch) { ALL_LEVELS = ALL_LEVELS.concat(ch.levels); }); });

  function solvedIn(levels) { return levels.filter(function (l) { return tsProgress.solved[l.id]; }).length; }
  function chapNeed(chap) { return Math.ceil(chap.levels.length * TS_UNLOCK_RATE); }
  function chapUnlocked(cat, i) {
    if (i <= 0) return true;
    var chs = CATS[cat].chapters, j = i - 1;
    while (j > 0 && chs[j].side) j--;
    var prev = chs[j];
    return !!prev && solvedIn(prev.levels) >= chapNeed(prev);
  }
  function catLevels(cat) { var a = []; CATS[cat].chapters.forEach(function (ch) { a = a.concat(ch.levels); }); return a; }
  function tsSpec(prob, left) {
    return { size: prob.size, stones: prob.stones.split('').map(Number), goal: prob.goal, target: prob.target, target2: prob.target2,
      horizon: prob.horizon, region: prob.region, left: left };
  }
  function lvName(kind, lv) { return '第 ' + (lv + 1) + (kind === 'lesson' ? ' 課' : ' 關'); }
  /** Splits text into lines no wider than maxW, preferably after punctuation. */
  function wrapText(c, text, maxW, F, opt) {
    var parts = text.match(/[^，。！？、；]+[，。！？、；」]*/g) || [text], lines = [], cur = '';
    parts.forEach(function (seg) {
      if (ZH.measure(c, cur + seg, F, opt) <= maxW) { cur += seg; return; }
      if (cur) { lines.push(cur); cur = ''; }
      while (ZH.measure(c, seg, F, opt) > maxW) {
        var k = seg.length - 1;
        while (k > 1 && ZH.measure(c, seg.slice(0, k), F, opt) > maxW) k--;
        while (k > 1 && /[，。！？、；」]/.test(seg.charAt(k))) k--; // never start a line with punctuation
        lines.push(seg.slice(0, k)); seg = seg.slice(k);
      }
      cur = seg;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  // ------------------------------------------------------ navigation
  function clearPlay() { ai.cancel(); S.game = null; S.rush = null; S.sandbox = null; S.overlay = null; S.toast = null; S.result = null; S.thinking = false; }
  function openCats() {
    transition(function () {
      clearPlay();
      if (!S.tsSel) S.tsSel = { cat: 0, ch: 0, lv: 0 };
      S.tsSel.top = null;
      S.screen = 'tsCats'; S.tsT0 = now();
    });
  }
  function openChapters(cat) {
    transition(function () {
      clearPlay();
      var chs = CATS[cat].chapters, ch = 0;
      if (S.tsSel && S.tsSel.cat === cat) ch = S.tsSel.ch;
      else while (ch < chs.length - 1 && chapUnlocked(cat, ch + 1) && solvedIn(chs[ch].levels) === chs[ch].levels.length) ch++;
      S.tsSel = { cat: cat, ch: ch, lv: 0 };
      S.screen = 'tsChapters'; S.tsT0 = now();
    });
  }
  function openLevels(cat, ch, lv) {
    transition(function () {
      clearPlay();
      if (lv === undefined) {
        var lvs = CATS[cat].chapters[ch].levels;
        lv = 0;
        while (lv < lvs.length - 1 && tsProgress.solved[lvs[lv].id]) lv++;
      }
      S.tsSel = { cat: cat, ch: ch, lv: lv };
      S.screen = 'tsLevels'; S.tsT0 = now();
    });
  }
  function boardFrom(size, stones) {
    var b = new Go.Board(size);
    for (var p = 0; p < b.area; p++) { var col = +stones[p]; if (col) b.setup(p, col); }
    b.setToMove(BLACK);
    return b;
  }
  function startLevel(cat, ch, lv) {
    ai.cancel();
    var chap = CATS[cat].chapters[ch], item = chap.levels[lv], kind = item.kind;
    var b = boardFrom(item.size, kind === 'lesson' ? item.pages[0].stones : item.stones);
    if (kind === 'choice' && item.ko !== undefined && item.ko !== null) b.ko = item.ko;
    var rules = kind === 'mission' ? { allowPass: true, autoJudge: 'end', komi: item.komi, handicap: 0 } : DEFAULT_RULES;
    S.tsSel = { cat: cat, ch: ch, lv: lv };
    S.game = { size: item.size, human: BLACK, kyu: item.kyu || chap.kyu, rules: rules, moves: [], board: b,
      ts: { kind: kind, prob: item, chap: chap, cat: cat, ch: ch, lv: lv, state: 'play', t0: now(),
        left: kind === 'puzzle' ? item.moves || null : null, page: 0, done: false, wrong: 0, usedHint: false, num: 1, opt: 0, valT0: 0 } };
    if (kind === 'mission') { ai.komi = rules.komi; ai.allowPass = true; KOMI = rules.komi; }
    var mid = b.point((item.size / 2) | 0, (item.size / 2) | 0);
    S.cursor = b.cells[mid] === EMPTY || kind !== 'puzzle' ? mid : item.target;
    var geo = gameGeom();
    S.cursorX = geo.px(S.cursor); S.cursorY = geo.py(S.cursor);
    S.thinking = false; S.hint = null; S.blackProb = null; S.result = null; S.overlay = null; S.toast = null;
    S.drops = []; S.ripples = []; S.flyers = []; S.pops = {}; S.burst = null;
    S.screen = 'game';
    speakLevel(700);
  }
  /** The instruction of the current level or lesson page, for reading aloud. */
  function levelSpeech() {
    var ts = S.game && S.game.ts;
    if (!ts) return '';
    var it = ts.prob;
    if (ts.kind === 'lesson') return lessonPage().text;
    if (ts.kind === 'puzzle') return GOALS[it.goal].tip;
    if (ts.kind === 'mission') return it.type === 'win' ? '在九路棋盤跟電腦下一盤，贏了就過關！' : '吃掉 ' + it.n + ' 顆白棋，就過關！';
    return it.ask || '';
  }
  function speakLevel(delay) {
    var g = S.game;
    setTimeout(function () { if (S.game === g) Speech.say(levelSpeech()); }, delay || 0);
  }
  function tsRetry() {
    var ts = S.game.ts, d = ts.daily, rm = ts.reviewMode;
    startLevel(ts.cat, ts.ch, ts.lv);
    if (d) S.game.ts.daily = true;
    if (rm) S.game.ts.reviewMode = true;
  }

  // ------------------------------------------------------ puzzles
  function tsPlace() {
    if (!humansTurn()) return;
    var g = S.game, ts = g.ts, b = g.board;
    if (!b.isLegal(S.cursor)) {
      S.shake = now();
      Sound.illegal();
      toast(b.cells[S.cursor] !== EMPTY ? '這裡已經有棋子了' : S.cursor === b.ko ? '打劫！要先下別的地方' : '這裡不能下喔');
      return;
    }
    applyMove(S.cursor);
    if (ts.left !== null) ts.left--;
    if (g.board.ko >= 0) toast('提劫！白棋不能馬上提回來');
    S.thinking = true;
    var snap = g.board.copy(), started = now();
    ai.tsumego('turn', tsSpec(ts.prob, ts.left), snap).then(function (r) {
      setTimeout(function () {
        if (S.game !== g || !S.thinking) return;
        S.thinking = false;
        if (r.result === 'solved') { ts.seki = !!r.seki; tsEnd(true); return; }
        if (r.result === 'wrong') ts.state = 'ending';
        if (r.reply !== undefined && r.reply !== PASS && g.board.isLegal(r.reply)) applyMove(r.reply);
        else { applyMove(PASS); toast('白棋跳過了'); }
        if (r.result === 'wrong') setTimeout(function () { if (S.game === g) tsEnd(false); }, 1100);
      }, Math.max(0, 550 - (now() - started)));
    }).catch(function () { /* cancelled */ });
  }
  function tsHint() {
    S.overlay = null;
    if (!humansTurn()) return;
    var g = S.game, snap = g.board.copy();
    g.ts.usedHint = true;
    S.thinking = true;
    ai.tsumego('hint', tsSpec(g.ts.prob, g.ts.left), snap).then(function (r) {
      if (S.game !== g) return;
      S.thinking = false;
      if (r.move === PASS || r.move === undefined) { toast('這樣已經救不回來了，再試一次吧'); return; }
      S.hint = { p: r.move, t0: now() };
      S.cursor = r.move;
      toast('試試看下在這裡');
    }).catch(function () { /* cancelled */ });
  }

  // ------------------------------------------------------ lessons
  var PRAISE = ['答對了！', '好棒！', '你好厲害！', '沒錯！'];
  function lessonPage() { var ts = S.game.ts; return ts.prob.pages[ts.page]; }
  function lessonAsking() { var ts = S.game.ts; return ts.kind === 'lesson' && !!lessonPage().ask && !ts.done; }
  function lessonOk() {
    var g = S.game, ts = g.ts, pg = lessonPage();
    if (ts.state !== 'play') return;
    if (lessonAsking()) {
      if (pg.ask.indexOf(S.cursor) >= 0) {
        ts.done = true; S.hint = null; ts.doneT0 = now();
        if (pg.play && g.board.isLegal(S.cursor)) applyMove(S.cursor); else Sound.select();
        toast(PRAISE[ts.page % PRAISE.length] + okWord('按 OK 繼續'));
        return;
      }
      if (pg.pick && pg.mark.indexOf(S.cursor) < 0) { Sound.tick(); toast('從亮亮的點裡面選一個'); return; }
      ts.wrong++;
      S.shake = now(); Sound.illegal();
      if (ts.wrong >= 2) { S.hint = { p: pg.ask[0], t0: now() }; toast('看看轉圈圈的地方'); } else toast('再找找看');
      return;
    }
    if (ts.page + 1 < ts.prob.pages.length) {
      Sound.select();
      ts.page++; ts.done = false; ts.wrong = 0; ts.pageT0 = now();
      g.board = boardFrom(ts.prob.size, lessonPage().stones);
      S.hint = null; S.drops = []; S.toast = null;
      speakLevel(150);
    } else {
      tsEnd(true);
    }
  }

  // ------------------------------------------- counting and choices
  function valueKey(k) {
    var ts = S.game.ts, it = ts.prob;
    if (ts.state !== 'play') return;
    if (k === 'ok') { answerValue(); return; }
    var d = k === 'left' || k === 'up' ? -1 : 1;
    if (ts.kind === 'count') {
      if (k === 'up') d = 1; else if (k === 'down') d = -1;
      var v = clamp(ts.num + d, 0, it.max || 9);
      if (v === ts.num) return;
      ts.num = v;
    } else {
      var o = clamp(ts.opt + d, 0, it.options.length - 1);
      if (o === ts.opt) return;
      ts.opt = o;
    }
    ts.valT0 = now();
    Sound.tick(0, 0.06);
  }
  function answerValue() {
    var g = S.game, ts = g.ts, it = ts.prob, val = ts.kind === 'count' ? ts.num : ts.opt;
    if (val === it.answer) {
      ts.state = 'ending'; ts.reveal = now(); ts.right = true;
      Sound.select();
      var wait = ts.kind === 'count' ? 700 + (it.mark ? it.mark.length : 0) * 230 : it.showTerr ? 1700 : 900;
      setTimeout(function () { if (S.game === g) tsEnd(true); }, wait);
      return;
    }
    ts.wrong++;
    S.shake = now(); Sound.illegal();
    if (ts.kind === 'count' && ts.wrong < 2) { toast('不對喔，再數一次！'); return; }
    ts.state = 'ending'; ts.reveal = now();
    setTimeout(function () { if (S.game === g) tsEnd(false); }, ts.kind === 'count' ? 700 + (it.mark ? it.mark.length : 0) * 230 : 1200);
  }

  // ------------------------------------------------------ missions
  /** Called after the human's move in a mission game; true when the mission is done. */
  function missionCheck() {
    var g = S.game, ts = g.ts;
    if (!ts || ts.kind !== 'mission' || ts.prob.type !== 'captures' || ts.state !== 'play') return false;
    if (g.board.capB < ts.prob.n) return false;
    ts.state = 'ending';
    ai.cancel(); S.thinking = false;
    setTimeout(function () { if (S.game === g) tsEnd(true); }, 1100);
    return true;
  }
  function missionEnd(humanWon, detail, est) {
    var ts = S.game.ts;
    if (ts.state === 'won' || ts.state === 'lost') return;
    S.result = { title: '', detail: detail, est: est, won: humanWon, reason: '' };
    ts.detail = detail;
    S.thinking = false;
    tsEnd(ts.prob.type === 'win' && humanWon);
  }

  // ------------------------------------------------------ results
  function tsEnd(won) {
    var g = S.game, ts = g.ts, chs = CATS[ts.cat].chapters, wasUnlocked = chapUnlocked(ts.cat, ts.ch + 1);
    if (WQ.ensureNeedReview) WQ.ensureNeedReview();
    tsProgress.needReview = tsProgress.needReview || {};
    ts.state = won ? 'won' : 'lost';
    S.resultT0 = now();
    S.hint = null;
    if (won) {
      tsProgress.solved[ts.prob.id] = 1;
      if (!ts.usedHint && ts.wrong === 0 && tsProgress.needReview[ts.prob.id]) {
        delete tsProgress.needReview[ts.prob.id];
        ts.clearedReview = true;
      }
      store('weiqi.tsumego', tsProgress);
      if (ts.daily && WQ.dailySolved()) toast('每日一題完成！連續 ' + WQ.daily.streak + ' 天');
      else if (ts.reviewMode && ts.clearedReview) toast('太棒了！這題學會了！');
      ts.newChapter = !wasUnlocked && ts.ch + 1 < chs.length && chapUnlocked(ts.cat, ts.ch + 1);
      var pieces = [];
      for (var i = 0; i < 70; i++) {
        var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = 900 + Math.random() * 1300;
        pieces.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
          s: 14 + Math.random() * 18, color: ['#ffd23f', '#ff6b6b', '#4ecdc4', '#ffffff', '#a78bfa'][i % 5] });
      }
      S.burst = { t0: now(), pieces: pieces };
      Sound.win();
      S.overlay = tsWinList();
      WQ.checkStickers();
    } else {
      tsProgress.fail[ts.prob.id] = (tsProgress.fail[ts.prob.id] || 0) + 1;
      tsProgress.needReview[ts.prob.id] = 1;
      store('weiqi.tsumego', tsProgress);
      Sound.lose();
      S.overlay = tsFailList();
    }
  }
  function tsNext() {
    var ts = S.game.ts, n = ts.chap.levels.length, chs = CATS[ts.cat].chapters;
    if (ts.lv + 1 < n) transition(function () { startLevel(ts.cat, ts.ch, ts.lv + 1); });
    else if (ts.ch + 1 < chs.length && chapUnlocked(ts.cat, ts.ch + 1)) openLevels(ts.cat, ts.ch + 1, 0);
    else openLevels(ts.cat, ts.ch, ts.lv);
  }
  function tsWinList() {
    var ts = S.game.ts;
    if (ts.daily) {
      var dl = new List([{ label: '回到主畫面', primary: true, ok: toMenu }, { label: '再玩一次', ok: function () { transition(tsRetry); } }]);
      dl.kind = 'tsWin'; dl.side = true;
      return dl;
    }
    if (ts.reviewMode) {
      var leftN = WQ.reviewCount ? WQ.reviewCount() : 0;
      var rItems = leftN > 0
        ? [{ label: '下一道錯題（剩 ' + leftN + ' 題）', primary: true, ok: function () { WQ.nextReviewPuzzle(); } }, { label: '再玩一次', ok: function () { transition(tsRetry); } }, { label: '回到教學關卡', ok: openCats }]
        : [{ label: '回到教學關卡', primary: true, ok: openCats }, { label: '再玩一次', ok: function () { transition(tsRetry); } }];
      var rl = new List(rItems);
      rl.kind = 'tsWin'; rl.side = true;
      return rl;
    }
    var last = ts.lv + 1 >= ts.chap.levels.length, chs = CATS[ts.cat].chapters;
    var nextLabel = !last ? (ts.kind === 'lesson' ? '下一課' : '下一關') : ts.ch + 1 < chs.length && chapUnlocked(ts.cat, ts.ch + 1) ? '下一章' : '回到選關';
    var items = [{ label: nextLabel, primary: true, ok: tsNext }, { label: '再玩一次', ok: function () { transition(tsRetry); } }];
    if (nextLabel !== '回到選關') items.push({ label: '回到選關', ok: function () { WQ.tsBack(); } });
    var l = new List(items);
    l.kind = 'tsWin'; l.side = true;
    return l;
  }
  function tsFailList() {
    var ts = S.game.ts, items = [{ label: '再試一次', primary: true, ok: function () { transition(tsRetry); } }];
    if (ts.kind === 'puzzle') items.push({ label: '給我提示', ok: function () { tsRetry(); tsHint(); } });
    items.push({ label: ts.daily ? '回到主畫面' : ts.reviewMode ? '回到教學關卡' : '回到選關', ok: function () { WQ.tsBack(); } });
    var l = new List(items);
    l.kind = 'tsFail'; l.side = true;
    return l;
  }
  function tsMenu() {
    var ts = S.game.ts, items = [{ label: '繼續', primary: true, ok: function () { S.overlay = null; } }];
    if (ts.kind === 'mission') {
      items.push({ label: '給我提示', ok: requestHint });
      items.push({ label: '跳過這一手', ok: humanPass });
      items.push({ label: '重新開始', ok: function () { S.overlay = null; tsRetry(); } });
    } else {
      items.push({ label: ts.kind === 'lesson' ? '從頭開始' : '再試一次', ok: function () { S.overlay = null; tsRetry(); } });
      if (ts.kind === 'puzzle') items.push({ label: '給我提示', ok: tsHint });
      if (Speech.available() && settings.voice !== false) items.push({ label: '再唸一次題目', ok: function () { S.overlay = null; Speech.say(levelSpeech()); } });
      items.push(musicItem());
      items.push(soundItem());
    }
    items.push({ label: ts.daily ? '回到主畫面' : ts.reviewMode ? '回到教學關卡' : '回到選關', ok: function () { WQ.tsBack(); } });
    items.push({ label: '回到主畫面', ok: toMenu });
    var l = new List(items);
    l.kind = 'game';
    return l;
  }

  // ------------------------------------------------------ selection screens
  // Categories: 4 tall cards. Chapters: 4 columns of wide cards. Levels: 5 x 2 tiles.
  // Set by setLayout (landscape or portrait).
  var CAT_GRID = {}, CHAPTER_GRID = {}, LEVEL_GRID = {};
  function gridRect(i, G) {
    var col = i % G.cols, row = Math.floor(i / G.cols);
    return { x: G.x + col * (G.cw + G.gx), y: G.y + row * (G.ch + G.gy), w: G.cw, h: G.ch };
  }
  function gridKey(k, i, n, cols) {
    var col = i % cols;
    if (k === 'left' && col > 0) i--;
    else if (k === 'right' && col < cols - 1 && i + 1 < n) i++;
    else if (k === 'up' && i - cols >= 0) i -= cols;
    else if (k === 'down' && i + cols < n) i += cols;
    else return i;
    Sound.tick(0, 0.06);
    return i;
  }
  var focusBox = null;
  function drawFocus(c, rc) {
    var t = theme(), pulse = 0.5 + 0.5 * Math.sin(now() / 260);
    if (!focusBox || S.focusScreen !== S.screen) { focusBox = { x: rc.x, y: rc.y }; S.focusScreen = S.screen; }
    focusBox.x = lerp(focusBox.x, rc.x, 0.28); focusBox.y = lerp(focusBox.y, rc.y, 0.28);
    c.save();
    if (t.glow) { c.shadowColor = t.accent; c.shadowBlur = 50; }
    rrect(c, focusBox.x - 16, focusBox.y - 16, rc.w + 32, rc.h + 32, rc.h < 400 ? 50 : 66);
    c.lineWidth = 10; c.strokeStyle = hexToRgba(t.accent, 0.6 + 0.4 * pulse); c.stroke();
    c.restore();
  }
  function drawCardBg(c, rc, focused, i) {
    var t = theme(), k = ease.outCubic(prog(S.tsT0, 420, i * 40));
    c.translate(0, (1 - k) * 80);
    c.globalAlpha *= k;
    c.save();
    if (focused) { c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 50; c.shadowOffsetY = 16; }
    rrect(c, rc.x, rc.y, rc.w, rc.h, rc.h < 400 ? 40 : 54); c.fillStyle = focused ? t.panelHi : t.panel; c.fill();
    c.restore();
  }
  function drawDots(c, cx, y, total, filled, r, current) {
    var t = theme(), step = r * 2.9, x0 = cx - (total - 1) * step / 2;
    for (var i = 0; i < total; i++) {
      c.beginPath(); c.arc(x0 + i * step, y, r, 0, 6.28);
      if (filled(i)) { c.fillStyle = t.accent; c.fill(); } else { c.lineWidth = 4; c.strokeStyle = hexToRgba(t.sub, 0.6); c.stroke(); }
      if (current === i) { c.beginPath(); c.arc(x0 + i * step, y, r * 1.7, 0, 6.28); c.lineWidth = 4; c.strokeStyle = t.text; c.stroke(); }
    }
  }
  function drawLock(c, x, y, s, color) {
    c.save();
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = s * 0.16;
    c.beginPath(); c.arc(x, y - s * 0.25, s * 0.42, Math.PI, 0); c.stroke();
    c.beginPath(); c.moveTo(x - s * 0.42, y - s * 0.25); c.lineTo(x - s * 0.42, y); c.moveTo(x + s * 0.42, y - s * 0.25); c.lineTo(x + s * 0.42, y); c.stroke();
    rrect(c, x - s * 0.62, y - s * 0.05, s * 1.24, s * 0.95, s * 0.16); c.fill();
    c.restore();
  }
  function drawCheck(c, x, y, s, color) {
    c.save();
    c.fillStyle = color; c.beginPath(); c.arc(x, y, s, 0, 6.28); c.fill();
    c.strokeStyle = '#ffffff'; c.lineWidth = s * 0.22; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(x - s * 0.45, y + s * 0.02); c.lineTo(x - s * 0.1, y + s * 0.38); c.lineTo(x + s * 0.5, y - s * 0.35); c.stroke();
    c.restore();
  }
  function drawTsTitle(c, title, sub) {
    if (PORT) { WQ.drawTsTitleP(c, title, sub); return; }
    var t = theme(), intro = ease.outCubic(prog(S.tsT0, 600));
    c.save(); c.globalAlpha = intro;
    var w = ZH.draw(c, title, 190, 250 - (1 - intro) * 50, 150, t.text, { weight: '900', serif: true });
    if (sub) ZH.draw(c, sub, 190 + w + 90, 270, 70, t.sub, { weight: '500' });
    c.fillStyle = t.accent; c.fillRect(196, 380, 260 * intro, 9);
    c.restore();
  }
  function drawBar(c, x, y, w, h, k) {
    var t = theme();
    c.save();
    rrect(c, x, y, w, h, h / 2); c.fillStyle = hexToRgba(t.sub, 0.25); c.fill();
    if (k > 0) { rrect(c, x, y, Math.max(h, w * k), h, h / 2); c.fillStyle = t.accent; c.fill(); }
    c.restore();
  }

  function drawCats(c) {
    if (PORT) { WQ.drawCatsP(c); return; }
    var t = theme(), sel = S.tsSel.cat, topFocus = S.tsSel.top !== undefined && S.tsSel.top !== null;
    drawTsTitle(c, '教學關卡', '答對 ' + solvedIn(ALL_LEVELS) + ' / ' + ALL_LEVELS.length + ' 題');
    ZH.draw(c, '從「入門」開始，一步一步學圍棋！', 196, 470, 62, t.sub, { weight: '500' });
    if (WQ.drawCatsBar) WQ.drawCatsBar(c);
    if (!topFocus) drawFocus(c, gridRect(sel, CAT_GRID));
    CATS.forEach(function (cat, i) {
      var rc = gridRect(i, CAT_GRID), cx = rc.x + rc.w / 2, lvs = catLevels(i), solved = solvedIn(lvs);
      c.save();
      drawCardBg(c, rc, !topFocus && i === sel, i);
      var bob = !topFocus && i === sel ? Math.sin(now() / 300) * 8 : 0, bs = 470;
      drawMiniBoard(c, { size: 5, stones: cat.stones }, cx - bs / 2, rc.y + 80 + bob, bs);
      ZH.draw(c, cat.title, cx, rc.y + 700, cat.title.length > 3 ? 96 : 116, t.text, { weight: '900', serif: true, align: 'center' });
      var y = rc.y + 850;
      wrapText(c, cat.sub, rc.w - 120, 54, { weight: '500' }).slice(0, 2).forEach(function (ln) {
        ZH.draw(c, ln, cx, y, 54, t.sub, { weight: '500', align: 'center' }); y += 104;
      });
      drawBar(c, rc.x + 90, rc.y + 1095, rc.w - 180, 34, lvs.length ? solved / lvs.length : 0);
      ZH.draw(c, cat.chapters.length + ' 章　答對 ' + solved + ' / ' + lvs.length, cx, rc.y + 1200, 52, !topFocus && i === sel ? t.text : t.sub, { weight: 'bold', align: 'center' });
      if (solved === lvs.length && lvs.length) drawCheck(c, rc.x + rc.w - 64, rc.y + 64, 36, t.accent);
      c.restore();
    });
    drawToast(c, W / 2, 1960, 'center');
    gridHits(CATS.length, CAT_GRID, function () { return topFocus ? -1 : S.tsSel.cat; }, function (i) { S.tsSel = { cat: i, ch: 0, lv: 0, top: null }; }, true);
    drawKeyGuide(c, 210, 2040, [['arrows', '選擇'], ['OK', '進去'], ['返回', '回到主畫面']]);
  }

  function drawChapters(c) {
    var t = theme(), cat = S.tsSel.cat, sel = S.tsSel.ch, chs = CATS[cat].chapters, lvs = catLevels(cat);
    drawTsTitle(c, CATS[cat].title, '答對 ' + solvedIn(lvs) + ' / ' + lvs.length + ' 題');
    if (PORT) { WQ.drawChaptersP(c); return; }
    ZH.draw(c, '前一章答對大部分的關卡，就能打開下一章！', 196, 470, 62, t.sub, { weight: '500' });
    drawFocus(c, gridRect(sel, CHAPTER_GRID));
    chs.forEach(function (chap, i) {
      var rc = gridRect(i, CHAPTER_GRID), open = chapUnlocked(cat, i), solved = solvedIn(chap.levels), total = chap.levels.length;
      var sx = rc.x + 130, sy = rc.y + rc.h / 2, tx = rc.x + 255;
      c.save();
      drawCardBg(c, rc, i === sel, i);
      if (!open) c.globalAlpha *= 0.45;
      var bob = i === sel ? Math.sin(now() / 300) * 6 : 0;
      if (open) {
        drawStone(c, i % 2 ? WHITE : BLACK, sx, sy + bob, 80, 1, 0);
        c.font = font(i >= 9 ? 66 : 76, 'bold'); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = i % 2 ? '#222222' : '#ffffff'; c.fillText(String(i + 1), sx, sy + 4 + bob);
      } else {
        drawLock(c, sx, sy + 10, 96, t.sub);
      }
      WQ.drawFit(c, chap.title, tx, rc.y + 78, chap.title.length > 5 ? 54 : 62, rc.x + rc.w - 44 - tx, t.text, { weight: 'bold' });
      ZH.draw(c, '約 ' + chap.kyu + ' 級', tx, rc.y + 168, 48, t.sub, { weight: '500' });
      drawDots(c, tx + 14 + (total - 1) * 12 * 2.9 / 2, rc.y + 246, total, function (k) { return k < solved; }, 12);
      if (open && solved === total) drawCheck(c, rc.x + rc.w - 56, rc.y + 56, 32, t.accent);
      c.restore();
    });
    drawToast(c, W / 2, 1960, 'center');
    gridHits(chs.length, CHAPTER_GRID, function () { return S.tsSel.ch; }, function (i) { S.tsSel.ch = i; }, true);
    drawKeyGuide(c, 210, 2040, [['arrows', '選擇'], ['OK', '開始'], ['返回', '選類別']]);
  }

  function drawMiniBoard(c, prob, x, y, s) {
    var t = theme(), n = prob.size, cell = s / (n + 0.1), m = cell * 0.55, i;
    rrect(c, x, y, s, s, s * 0.04);
    var gr = c.createLinearGradient(x, y, x + s, y + s);
    gr.addColorStop(0, t.board[0]); gr.addColorStop(1, t.board[2]);
    c.fillStyle = gr; c.fill();
    c.strokeStyle = t.line; c.lineWidth = 2.5;
    c.beginPath();
    for (i = 0; i < n; i++) {
      c.moveTo(x + m, y + m + i * cell); c.lineTo(x + s - m, y + m + i * cell);
      c.moveTo(x + m + i * cell, y + m); c.lineTo(x + m + i * cell, y + s - m);
    }
    c.stroke();
    for (var p = 0; p < n * n; p++) {
      var col = +prob.stones[p];
      if (col) drawStone(c, col, x + m + (p % n) * cell, y + m + Math.floor(p / n) * cell, cell * 0.47, 1, 0);
    }
    if (prob.kind === 'choice' && prob.point !== undefined) {
      c.save(); c.strokeStyle = t.accent; c.lineWidth = 6;
      c.beginPath(); c.arc(x + m + (prob.point % n) * cell, y + m + Math.floor(prob.point / n) * cell, cell * 0.42, 0, 6.28); c.stroke();
      c.restore();
    }
  }
  var MISSION_DEMO = '000000000' + '000000000' + '002000000' + '000001000' + '000120000' + '000210000' + '000000100' + '000000000' + '000000000';
  function drawLevelTile(c, item, cx, y, bs) {
    var t = theme();
    if (item.kind === 'mission') {
      c.save(); c.globalAlpha *= 0.55;
      drawMiniBoard(c, { size: 9, stones: MISSION_DEMO }, cx - bs / 2, y, bs);
      c.restore();
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.4)'; c.shadowBlur = 30;
      c.fillStyle = t.panelHi; c.beginPath(); c.arc(cx, y + bs / 2, 175 * bs / 420, 0, 6.28); c.fill();
      c.shadowBlur = 0; c.lineWidth = 9; c.strokeStyle = t.accent; c.stroke();
      c.restore();
      var label = item.type === 'win' ? '贏一盤' : '吃 ' + item.n + ' 顆';
      ZH.draw(c, label, cx, y + bs / 2, 58 * Math.max(0.8, bs / 420), t.text, { weight: '900', align: 'center' });
      return;
    }
    drawMiniBoard(c, { size: item.size, stones: item.stones, kind: item.kind, point: item.point }, cx - bs / 2, y, bs);
  }

  function drawLevels(c) {
    var t = theme(), sel = S.tsSel, chap = CATS[sel.cat].chapters[sel.ch], lvs = chap.levels;
    drawTsTitle(c, chap.title, '答對 ' + solvedIn(lvs) + ' / ' + lvs.length + ' 題');
    WQ.drawIntro(c, chap.intro, 470);
    drawFocus(c, gridRect(sel.lv, LEVEL_GRID));
    lvs.forEach(function (item, i) {
      var rc = gridRect(i, LEVEL_GRID), done = tsProgress.solved[item.id], cx = rc.x + rc.w / 2;
      c.save();
      drawCardBg(c, rc, i === sel.lv, i);
      var bs = Math.min(rc.w - 60, rc.h - 150), ny = rc.y + 40 + bs + (PORT ? 70 : 70);
      drawLevelTile(c, item, cx, rc.y + 40, bs);
      var name = item.kind === 'lesson' ? item.title : lvName(item.kind, i), fs = name.length > 4 ? 58 : 68;
      if (PORT) fs = WQ.fitF(c, name, fs * 0.8, rc.w - (done ? 110 : 40), { weight: 'bold' });
      var lw = ZH.measure(c, name, fs, { weight: 'bold' }), off = done ? (PORT ? 30 : 40) : 0;
      ZH.draw(c, name, cx - off, ny, fs, i === sel.lv ? t.text : t.sub, { weight: 'bold', align: 'center' });
      if (done) drawCheck(c, cx - off + lw / 2 + off + 20, ny - 2, PORT ? 26 : 32, t.accent);
      c.restore();
    });
    gridHits(lvs.length, LEVEL_GRID, function () { return S.tsSel.lv; }, function (i) { S.tsSel.lv = i; }, true);
    drawToast(c, W / 2, 1960, 'center');
    drawKeyGuide(c, 210, 2040, [['arrows', '選擇'], ['OK', '開始'], ['返回', '選章節']]);
  }

  /** Grid cards: hovering selects, a tap selects and (if open) opens. */
  function gridHits(n, grid, sel, choose, open) {
    for (var i = 0; i < n; i++) (function (i) {
      var rc = gridRect(i, grid);
      hit(rc.x, rc.y, rc.w, rc.h, function () {
        if (sel() !== i) { choose(i); Sound.tick(0, 0.06); }
        if (open) onKey('ok');
      }, function () { if (sel() !== i) { choose(i); Sound.tick(0, 0.04); } });
    })(i);
  }
  function tsGridKey(k) {
    var sel = S.tsSel;
    if (S.screen === 'tsCats') {
      if (k === 'back') { Sound.back(); toMenu(); return; }
      var topFocus = sel.top !== undefined && sel.top !== null;
      if (topFocus) {
        if (k === 'down') { sel.top = null; Sound.tick(0, 0.06); return; }
        if (k === 'left' || k === 'right') { sel.top = sel.top ? 0 : 1; Sound.tick(0, 0.06); return; }
        if (k === 'ok') { if (sel.top === 0) WQ.openReviewBook(); else WQ.openRush(); return; }
        return;
      }
      if (k === 'up' && (CAT_GRID.cols > 1 || sel.cat === 0)) {
        sel.top = sel.cat >= 2 ? 1 : 0; Sound.tick(0, 0.06); return;
      }
      if (k === 'ok') { Sound.select(); openChapters(sel.cat); return; }
      var nc = gridKey(k, sel.cat, CATS.length, CAT_GRID.cols);
      if (nc !== sel.cat) S.tsSel = { cat: nc, ch: 0, lv: 0, top: null };
    } else if (S.screen === 'tsChapters') {
      if (k === 'back') { Sound.back(); transition(function () { S.screen = 'tsCats'; S.tsT0 = now(); }); return; }
      if (k === 'ok') {
        if (chapUnlocked(sel.cat, sel.ch)) { Sound.select(); openLevels(sel.cat, sel.ch); return; }
        var prev = CATS[sel.cat].chapters[sel.ch - 1];
        Sound.illegal(); toast('先在「' + prev.title + '」答對 ' + chapNeed(prev) + ' 題，才能玩這一章');
        return;
      }
      sel.ch = gridKey(k, sel.ch, CATS[sel.cat].chapters.length, CHAPTER_GRID.cols);
    } else {
      if (k === 'back') { Sound.back(); transition(function () { S.screen = 'tsChapters'; S.tsT0 = now(); }); return; }
      if (k === 'ok') { Sound.select(); transition(function () { startLevel(sel.cat, sel.ch, sel.lv); }); return; }
      sel.lv = gridKey(k, sel.lv, CATS[sel.cat].chapters[sel.ch].levels.length, LEVEL_GRID.cols);
    }
  }

  // ------------------------------------------------------ board marks
  function ringAt(c, x, y, r, pulse, color) {
    c.save();
    c.strokeStyle = color; c.lineWidth = r * 0.12;
    c.shadowColor = color; c.shadowBlur = 20 + 20 * pulse;
    c.globalAlpha = 0.55 + 0.45 * pulse;
    c.beginPath(); c.arc(x, y, r * (1.08 + 0.06 * pulse), 0, 6.28); c.stroke();
    c.restore();
  }
  function terrSquare(c, g, p, color, k) {
    var s = g.cell * 0.36 * k;
    if (s <= 0) return;
    c.fillStyle = color === BLACK ? 'rgba(10,10,10,0.85)' : 'rgba(255,255,255,0.92)';
    rrect(c, g.px(p) - s / 2, g.py(p) - s / 2, s, s, s * 0.2); c.fill();
  }
  /** Numbered marks that appear one by one (counting liberties or territory). */
  function countMarks(c, g, pts, t0, terr) {
    var t = theme(), r = g.cell * 0.3;
    pts.forEach(function (p, i) {
      var k = ease.outBack(prog(t0, 300, i * 230));
      if (k <= 0) return;
      if (k < 1 && !pts.ticked) { /* sound once per mark */ }
      c.save();
      c.translate(g.px(p), g.py(p)); c.scale(k, k);
      c.fillStyle = terr === 'W' ? '#f2efe6' : terr === 'B' ? '#151515' : t.accent;
      c.beginPath();
      if (terr) rrect(c, -r, -r, 2 * r, 2 * r, r * 0.3); else c.arc(0, 0, r, 0, 6.28);
      c.fill();
      c.font = font(r * 1.15, 'bold'); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = terr === 'W' ? '#151515' : '#ffffff';
      c.fillText(String(i + 1), 0, r * 0.08);
      c.restore();
    });
  }
  function drawLevelMarks(c, g) {
    var ts = S.game.ts, b = S.game.board, t = theme(), tm = now(), r = g.cell * 0.48, pulse = 0.5 + 0.5 * Math.sin(tm / 260), it = ts.prob;
    if (ts.kind === 'puzzle') {
      [it.target, it.target2].forEach(function (tg) {
        if (tg === undefined || tg === null || tg < 0) return;
        var color = +it.stones[tg];
        if (b.cells[tg] !== color) return;
        b.groupOf(tg).forEach(function (p) { ringAt(c, g.px(p), g.py(p), r, pulse, t.accent); });
      });
      return;
    }
    if (ts.kind === 'mission') return;
    var src = ts.kind === 'lesson' ? lessonPage() : it;
    if (src.terrB) src.terrB.forEach(function (p) { terrSquare(c, g, p, BLACK, 1); });
    if (src.terrW) src.terrW.forEach(function (p) { terrSquare(c, g, p, WHITE, 1); });
    (src.ring || []).forEach(function (p) { if (b.cells[p] !== EMPTY) ringAt(c, g.px(p), g.py(p), r, pulse, t.accent); });
    var marks = ts.kind === 'lesson' ? (src.mark || []).concat(ts.done && !src.play ? src.ask : []) : [];
    marks.forEach(function (p, i) {
      if (b.cells[p] !== EMPTY) return;
      var k = ease.outBack(prog(ts.kind === 'lesson' && ts.done && i >= (src.mark || []).length ? ts.doneT0 : ts.pageT0 || ts.t0, 300, i * 90));
      var pp = 0.5 + 0.5 * Math.sin(tm / 300 - i * 0.7);
      c.save();
      c.fillStyle = t.accent; c.shadowColor = t.accent; c.shadowBlur = 16 + 16 * pp;
      c.beginPath(); c.arc(g.px(p), g.py(p), r * (0.26 + 0.05 * pp) * k, 0, 6.28); c.fill();
      c.restore();
    });
    if (ts.kind === 'count' && ts.reveal) countMarks(c, g, it.mark || [], ts.reveal, it.terr);
    if (ts.kind === 'choice') {
      if (it.point !== undefined && it.point !== null) {
        var x = g.px(it.point), y = g.py(it.point);
        c.save();
        c.strokeStyle = t.accent; c.lineWidth = r * 0.14;
        if (c.setLineDash) { c.setLineDash([r * 0.35, r * 0.25]); c.lineDashOffset = -tm / 25; }
        c.globalAlpha = 0.65 + 0.35 * pulse;
        c.beginPath(); c.arc(x, y, r * 0.95, 0, 6.28); c.stroke();
        c.restore();
        c.font = font(r * 1.1, '900'); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = t.accent; c.fillText('?', x, y + r * 0.06);
      }
      if (it.showTerr && ts.reveal) {
        (it.terrB || []).forEach(function (p, i) { terrSquare(c, g, p, BLACK, ease.outBack(prog(ts.reveal, 300, i * 25))); });
        (it.terrW || []).forEach(function (p, i) { terrSquare(c, g, p, WHITE, ease.outBack(prog(ts.reveal, 300, i * 25))); });
      }
    }
  }

  // ------------------------------------------------------ side panel
  function levelHead(ts) {
    var it = ts.prob;
    if (ts.kind === 'puzzle') return { text: GOALS[it.goal].text, color: GOALS[it.goal].color };
    if (ts.kind === 'lesson') return { text: it.title, color: BLACK };
    if (ts.kind === 'count') return { text: '數一數！', color: it.terr === 'W' ? WHITE : BLACK };
    return { text: it.options[0] === '黑棋' ? '誰贏了？' : '想一想！', color: BLACK };
  }
  function drawTsPanel(c) {
    var t = theme(), g = S.game, ts = g.ts, tm = now(), X = PANEL_X + 10, chap = ts.chap, it = ts.prob, head = levelHead(ts);
    var prefix = ts.daily ? '每日一題　' : ts.reviewMode ? '錯題本　' : CATS[ts.cat].title + '　';
    var hiHead = ts.daily || ts.reviewMode;
    ZH.draw(c, prefix + chap.title, X, 215, 64, hiHead ? t.accent : t.sub, { weight: hiHead ? 'bold' : '500' });
    var rc = cardRect(), pulse = 0.5 + 0.5 * Math.sin(tm / 400);
    c.save();
    c.shadowColor = t.accent; c.shadowBlur = 30 + 30 * pulse;
    rrect(c, rc.x, rc.y, rc.w, rc.h, 54); c.fillStyle = t.panelHi; c.fill();
    c.shadowBlur = 0; c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.5 + 0.5 * pulse); c.stroke();
    c.restore();
    var popK = S.pops[BLACK] ? prog(S.pops[BLACK], 450) : 1, iconS = popK < 1 ? 1 + 0.25 * Math.sin(Math.PI * popK) : 1;
    drawStone(c, head.color, rc.x + 170, rc.y + rc.h / 2, 96 * iconS, 1, 0);
    c.save(); c.strokeStyle = t.accent; c.lineWidth = 10; c.globalAlpha = 0.55 + 0.45 * pulse;
    c.beginPath(); c.arc(rc.x + 170, rc.y + rc.h / 2, 120 + 6 * pulse, 0, 6.28); c.stroke(); c.restore();
    WQ.drawFit(c, head.text, rc.x + 340, rc.y + 135, head.text.length > 5 ? 100 : 120, rc.w - 380, t.text, { weight: 'bold' });
    var lw = ZH.draw(c, lvName(ts.kind, ts.lv), rc.x + 340, rc.y + 280, 72, t.accent, { weight: 'bold' });
    ZH.draw(c, '約 ' + (it.kyu || chap.kyu) + ' 級', rc.x + 340 + lw + 60, rc.y + 280, 60, t.sub, { weight: '500' });

    var y = 810, keys;
    var dotsOf = function (yy) {
      drawDots(c, X + 30 + (chap.levels.length - 1) * 16 * 2.9 / 2, yy, chap.levels.length, function (k) { return tsProgress.solved[chap.levels[k].id]; }, 16, ts.lv);
    };
    if (ts.kind === 'puzzle') {
      // What to do (bright), then the chapter's explanation (dim), with room between lines.
      wrapText(c, GOALS[it.goal].tip, PANEL_W - 40, 64, { weight: 'bold' }).slice(0, 2).forEach(function (ln) { ZH.draw(c, ln, X, y, 64, t.text, { weight: 'bold' }); y += 128; });
      y += 30;
      wrapText(c, chap.intro, PANEL_W - 40, 58, { weight: '500' }).forEach(function (ln) { if (y > 1330) return; ZH.draw(c, ln, X, y, 58, t.sub, { weight: '500' }); y += 118; });
      var status = ts.state === 'won' ? '答對了' : ts.state !== 'play' ? '' : S.thinking ? '白棋在想' : '輪到你了';
      var sw = status ? ZH.draw(c, status, X, 1440, 110, t.text, { weight: 'bold' }) : 0;
      if (S.thinking) {
        for (var i = 0; i < 3; i++) {
          var k = 0.5 + 0.5 * Math.sin(tm / 160 - i * 0.9);
          drawStone(c, i % 2 ? WHITE : BLACK, X + sw + 90 + i * 80, 1450 - k * 28, 28, 0.5 + 0.5 * k, 0);
        }
      } else if (ts.left !== null && ts.state === 'play') {
        ZH.draw(c, '還可以下 ' + ts.left + ' 手', X + sw + 80, 1450, 64, t.accent, { weight: 'bold' });
      }
      dotsOf(1590);
      keys = [['arrows', '移動'], ['OK', '下棋'], ['返回', '選單']];
    } else if (ts.kind === 'lesson') {
      var pg = lessonPage(), asking = lessonAsking(), pages = it.pages.length;
      var tk = ease.outCubic(prog(ts.pageT0 || ts.t0, 400));
      c.save(); c.globalAlpha = tk;
      wrapText(c, pg.text, PANEL_W - 40, 72, { weight: 'bold' }).slice(0, 4).forEach(function (ln) { ZH.draw(c, ln, X + (1 - tk) * 60, y, 72, t.text, { weight: 'bold' }); y += 142; });
      c.restore();
      drawDots(c, X + 30 + (pages - 1) * 16 * 2.9 / 2, 1440, pages, function (k) { return k < ts.page || (k === ts.page && (!pg.ask || ts.done)); }, 16, ts.page);
      var prompt = asking ? (S.pointer ? '點一下要選的點' : '選一個點，按 OK') : okWord(ts.page + 1 < pages ? '按 OK 看下一頁' : '按 OK 完成這一課');
      var bounce = asking ? 0 : Math.sin(tm / 260) * 8;
      ZH.draw(c, prompt, X, 1590 + bounce, 72, t.accent, { weight: 'bold' });
      keys = asking ? [['arrows', '移動'], ['OK', '選這裡'], ['返回', '選單']] : [['OK', '下一頁'], ['返回', '選單']];
    } else {
      wrapText(c, it.ask, PANEL_W - 40, 76, { weight: 'bold' }).slice(0, 2).forEach(function (ln) { ZH.draw(c, ln, X, y, 76, t.text, { weight: 'bold' }); y += 146; });
      var vk = prog(ts.valT0, 260), pop = vk < 1 ? 1 + 0.12 * Math.sin(Math.PI * vk) : 1;
      var sk = prog(S.shake, 320), shakeX = sk < 1 ? Math.sin(sk * 40) * 26 * (1 - sk) : 0;
      var cy = 1190, cx = PANEL_X + PANEL_W / 2;
      if (ts.kind === 'count') {
        var bw = 440, bh = 280, shown = ts.right ? it.answer : ts.num;
        c.save(); c.translate(cx + shakeX, cy); c.scale(pop, pop);
        rrect(c, -bw / 2, -bh / 2, bw, bh, 60); c.fillStyle = t.panelHi; c.fill();
        c.lineWidth = 8; c.strokeStyle = ts.right ? t.accent : hexToRgba(t.accent, 0.6 + 0.4 * pulse); c.stroke();
        c.font = font(200, '900'); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = sk < 1 ? '#ff3b30' : t.text; c.fillText(String(shown), 0, 10);
        c.restore();
        [-1, 1].forEach(function (s) {
          var can = ts.state === 'play' && (s < 0 ? ts.num > 0 : ts.num < (it.max || 9));
          var ax = cx + s * (bw / 2 + 120) + s * Math.sin(tm / 300) * 6 * (can ? 1 : 0);
          hit(ax - 110, cy - 130, 220, 260, function () { valueKey(s < 0 ? 'left' : 'right'); });
          c.save(); c.globalAlpha = can ? 1 : 0.25; c.fillStyle = t.accent;
          c.beginPath(); c.moveTo(ax + s * 50, cy); c.lineTo(ax - s * 30, cy - 60); c.lineTo(ax - s * 30, cy + 60); c.closePath(); c.fill();
          c.restore();
        });
        hit(cx - bw / 2, cy - bh / 2, bw, bh, function () { valueKey('ok'); });
        keys = [['arrows', '選數字'], ['OK', '確定'], ['返回', '選單']];
      } else {
        var n = it.options.length, ow = (PANEL_W - 60 * (n - 1) - 40) / n, oh = 230;
        it.options.forEach(function (label, i) {
          var ox = X + 10 + i * (ow + 60), oy = cy - oh / 2, on = i === ts.opt;
          var right = ts.reveal && i === it.answer;
          hit(ox, oy, ow, oh, function () { if (ts.state !== 'play') return; ts.opt = i; valueKey('ok'); },
            function () { if (ts.state === 'play' && ts.opt !== i) { ts.opt = i; ts.valT0 = now(); Sound.tick(0, 0.04); } });
          c.save();
          if (on) { c.translate(ox + ow / 2 + (on ? shakeX : 0), cy); c.scale(pop, pop); c.translate(-(ox + ow / 2), -cy); }
          if (on && t.glow) { c.shadowColor = t.accent; c.shadowBlur = 40; }
          rrect(c, ox, oy, ow, oh, 56); c.fillStyle = on ? t.panelHi : t.panel; c.fill();
          c.shadowBlur = 0;
          var bad = ts.reveal && on && !right;
          if (on || right) { c.lineWidth = 9; c.strokeStyle = right ? t.accent : bad ? '#ff5a4e' : hexToRgba(t.accent, 0.6 + 0.4 * pulse); c.stroke(); }
          if (label === '黑棋' || label === '白棋') {
            drawStone(c, label === '黑棋' ? BLACK : WHITE, ox + 110, cy, 56, 1, 0);
            ZH.draw(c, label, ox + 200, cy, 84, on ? t.text : t.sub, { weight: 'bold' });
          } else {
            ZH.draw(c, label, ox + ow / 2, cy, 84, on ? t.text : t.sub, { weight: 'bold', align: 'center' });
          }
          if (right) drawCheck(c, ox + ow - 40, oy + 40, 34, t.accent);
          c.restore();
        });
        keys = [['arrows', '選擇'], ['OK', '確定'], ['返回', '選單']];
      }
      dotsOf(1500);
    }
    drawToast(c, X, 1735, 'left');
    drawKeyGuide(c, X, 1930, keys);
  }

  /** Mission line in the normal game panel (replaces the balance bar). */
  function drawMissionBox(c, X) {
    var t = theme(), ts = S.game.ts, it = ts.prob, b = S.game.board;
    var rc = { x: PANEL_X, y: PORT ? WQ.belowBoard() + 170 : 1150, w: PANEL_W, h: 250 };
    c.save(); rrect(c, rc.x, rc.y, rc.w, rc.h, 50); c.fillStyle = t.panel; c.fill();
    c.lineWidth = 5; c.strokeStyle = hexToRgba(t.accent, 0.6); c.stroke(); c.restore();
    if (it.type === 'captures') {
      var got = Math.min(b.capB, it.n);
      ZH.draw(c, '任務：吃掉 ' + it.n + ' 顆白棋', X + 40, rc.y + 75, 66, t.accent, { weight: 'bold' });
      var r = it.n > 5 ? 24 : 32, step = r * 2.6;
      for (var i = 0; i < it.n; i++) {
        var sx = X + 40 + r + i * step, sy = rc.y + 175;
        if (i < got) drawStone(c, WHITE, sx, sy, r, 1, 0);
        else { c.save(); c.lineWidth = 5; c.strokeStyle = hexToRgba(t.sub, 0.6); c.beginPath(); c.arc(sx, sy, r, 0, 6.28); c.stroke(); c.restore(); }
      }
      ZH.draw(c, got + ' / ' + it.n, X + 40 + it.n * step + 40, rc.y + 175, 60, t.text, { weight: 'bold' });
    } else {
      ZH.draw(c, '任務：贏電腦一盤！', X + 40, rc.y + 75, 66, t.accent, { weight: 'bold' });
      ZH.draw(c, '下完以後，地和吃子加起來比較多就贏了', X + 40, rc.y + 175, 52, t.sub, { weight: '500' });
    }
  }

  function drawTsResult(c, l, k) {
    var t = theme(), ts = S.game.ts, it = ts.prob, won = l.kind === 'tsWin', chap = ts.chap;
    var x = PANEL_X - 20 + (1 - k) * 600, y = 150, w = PANEL_W + 40, h = 1860, cx = x + w / 2, TY = 300;
    if (PORT) { x = 30; w = W - 60; cx = W / 2; y = Math.max(160, H - (l.sheetH || 1500) - 20) + (1 - k) * 500; h = H - y + 60; TY = 200; }
    c.save();
    c.globalAlpha = k;
    if (PORT) { c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 60; }
    rrect(c, x, y, w, h, 64); c.fillStyle = t.bg[1]; c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.6); c.stroke();
    var tk = ease.outBack(prog(S.resultT0, 600, 150)), tm = now();
    if (won) {
      // Rays turning slowly behind the title.
      c.save(); c.translate(cx, y + TY); c.rotate(tm / 3000);
      for (var i = 0; i < 12; i++) {
        c.rotate(Math.PI / 6);
        c.beginPath(); c.moveTo(0, 0); c.lineTo(-60 * tk, -520 * tk); c.lineTo(60 * tk, -520 * tk); c.closePath();
        c.fillStyle = hexToRgba(t.accent, 0.08); c.fill();
      }
      c.restore();
    }
    var title = won ? (ts.kind === 'lesson' ? '學會了！' : ts.kind === 'mission' ? '任務完成！' : '答對了！') : ts.kind === 'mission' ? '再加油！' : '再想想看';
    c.save(); c.translate(cx, y + TY); c.scale(tk, tk);
    ZH.draw(c, title, 0, 0, PORT ? 150 : 180, won ? t.accent : t.text, { weight: '900', serif: true, align: 'center' });
    c.restore();
    var lines = [];
    var add = function (text, F, color, weight) {
      wrapText(c, text, w - 200, F, { weight: weight }).slice(0, 3).forEach(function (ln) { lines.push({ text: ln, F: F, color: color, weight: weight }); });
    };
    if (won) {
      add(chap.title + '　' + lvName(ts.kind, ts.lv), 80, t.text, 'bold');
      add('這一章完成 ' + solvedIn(chap.levels) + ' / ' + chap.levels.length + (ts.kind === 'lesson' ? ' 課' : ' 題'), 60, t.sub, '500');
      if (ts.seki) add('這是雙活，黑棋和白棋都活了！', 60, t.accent, 'bold');
      if (ts.kind === 'count') add('答案是 ' + it.answer + '，你數對了！', 64, t.accent, 'bold');
      if (ts.kind === 'choice' && it.explain) add(it.explain, 60, t.accent, 'bold');
      if (ts.kind === 'mission') add(it.type === 'captures' ? '你吃掉了 ' + S.game.board.capB + ' 顆白棋！' : ts.detail || '', 64, t.accent, 'bold');
    } else {
      if (ts.kind === 'puzzle') add(GOALS[it.goal].fail, 90, t.text, 'bold');
      if (ts.kind === 'count') add('答案是 ' + it.answer + ' 喔', 90, t.text, 'bold');
      if (ts.kind === 'choice') add(it.explain || '答錯了', 64, t.text, 'bold');
      if (ts.kind === 'mission') {
        add(it.type === 'captures' ? '這一盤吃掉 ' + S.game.board.capB + ' 顆，還差一點點！' : '這一盤電腦贏了', 72, t.text, 'bold');
        if (ts.detail) add(ts.detail, 60, t.sub, '500');
      }
      add('沒關係，再試一次！', 64, t.sub, '500');
    }
    var ly = y + (PORT ? 400 : 540);
    if (PORT) lines.forEach(function (ln) { ln.F = Math.round(ln.F * 0.85); });
    lines.forEach(function (ln, i) {
      if (i > 0) ly += lines[i - 1].F * 0.95 + 50;
      ZH.draw(c, ln.text, cx, ly, ln.F, ln.color, { weight: ln.weight, align: 'center' });
    });
    if (won && ts.newChapter) {
      var nk = ease.outBack(prog(S.resultT0, 600, 900)), next = CATS[ts.cat].chapters[ts.ch + 1];
      ly += 130;
      c.save(); c.translate(cx, ly); c.scale(nk, nk);
      ZH.draw(c, '「' + next.title + '」打開了！', 0, 0, 76, t.accent, { weight: 'bold', align: 'center' });
      c.restore();
    }
    var dotsY = PORT ? ly + 130 : Math.max(y + 940, ly + 140);
    drawDots(c, cx, dotsY, chap.levels.length, function (q) { return tsProgress.solved[chap.levels[q].id]; }, 16, ts.lv);
    c.restore();
    if (PORT) {
      l.draw(c, x + 90, dotsY + 110, w - 180, 136, 20, { center: true, fontSize: 64 });
      l.sheetH = dotsY + 110 + l.items.length * 156 + 40 - y + (1 - k) * 500;
    } else l.draw(c, x + 130, dotsY + 140, w - 260, 170, 34, { center: true, fontSize: 76 });
    // Confetti.
    if (won && S.burst) {
      var age = (tm - S.burst.t0) / 1000;
      if (age > 3) { S.burst = null; return; }
      c.save();
      S.burst.pieces.forEach(function (p) {
        var px = cx + p.vx * age, py = y + TY + p.vy * age + 1400 * age * age;
        c.save(); c.translate(px, py); c.rotate(p.rot + p.vr * age);
        c.globalAlpha = clamp(3 - age, 0, 1); c.fillStyle = p.color; c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        c.restore();
      });
      c.restore();
    }
  }

  // Stickers (js/stickers.js), review (js/review.js) and records/daily/time (js/records.js) register on window.WQ.

  // ---------------------------------------------------------- transition
  function transition(action) {
    if (S.fade) return;
    S.fade = { t0: now(), dur: 560, action: action, done: false };
  }

  // ------------------------------------------------------------ demo board
  var demo = { board: null, drops: [], i: 0, next: 0, clearT0: 0 };
  var DEMO_13 = [[9, 3], [3, 9], [9, 9], [3, 3], [9, 6], [6, 9], [2, 5], [4, 2], [10, 7], [7, 3], [3, 7], [5, 9], [8, 10], [10, 10], [6, 6], [2, 2], [10, 4], [5, 4]];
  function restartDemo() { demo.board = new Go.Board(settings.size); demo.drops = []; demo.i = 0; demo.next = now() + 700; demo.clearT0 = 0; }
  function updateDemo() {
    if (!demo.board || demo.board.size !== settings.size) restartDemo();
    var t = now();
    if (demo.clearT0) {
      if (t - demo.clearT0 > 900) restartDemo();
      return;
    }
    if (t < demo.next) return;
    var n = settings.size, placed = false;
    while (demo.i < DEMO_13.length && !placed) {
      var m = DEMO_13[demo.i++];
      var x = Math.round(m[0] * (n - 1) / 12), y = Math.round(m[1] * (n - 1) / 12), p = demo.board.point(x, y);
      if (demo.board.isLegal(p)) { demo.board.play(p); demo.drops.push({ p: p, t0: t }); placed = true; }
    }
    if (!placed) demo.clearT0 = t;
    demo.next = t + 1100;
  }

  // ----------------------------------------------------------- drawing
  function drawStonesOn(c, g, board, drops, opts) {
    opts = opts || {};
    var r = g.cell * 0.48, t = now(), dropMap = {};
    drops.forEach(function (d) { dropMap[d.p] = d; });
    var est = opts.est, fadeAll = opts.fadeAll === undefined ? 1 : opts.fadeAll;
    for (var p = 0; p < board.area; p++) {
      var col = board.cells[p];
      if (col === EMPTY) continue;
      var x = g.px(p), y = g.py(p), d = dropMap[p], lift = 0, alpha = fadeAll;
      if (d) {
        var k = clamp((t - d.t0) / 260, 0, 1);
        if (k < 1) lift = r * 2.6 * (1 - k * k);
        else {
          var bb = clamp((t - d.t0 - 260) / 220, 0, 1);
          lift = r * 0.18 * Math.sin(Math.PI * bb) * (1 - bb);
        }
        alpha *= clamp((t - d.t0) / 120, 0, 1);
      }
      if (est && est.dead[p]) alpha *= 0.4;
      drawStone(c, col, x, y, r, alpha, lift);
    }
  }

  /** Draws pulsing atari warning rings (mode 'atari'/'libs') and 1-3 liberty badges ('libs'). */
  function drawAtariAssist(c, g, b, game, tm) {
    if (S.result || (game.ts && game.ts.kind !== 'mission')) return;
    var mode = game.rules && game.rules.atariAssist;
    if (!mode || mode === 'off') return;
    var r = g.cell * 0.48, seen = new Uint8Array(b.area), pulse = 0.5 + 0.5 * Math.sin(tm / 220);
    for (var p = 0; p < b.area; p++) {
      var col = b.cells[p];
      if (col === EMPTY || seen[p]) continue;
      var libs = b.liberties(p, 4);
      var grp = b.groupOf(p), i;
      for (i = 0; i < grp.length; i++) seen[grp[i]] = 1;
      if (libs === 1) {
        var mine = game.pvp ? col === b.toMove : col === game.human;
        var ringCol = mine ? '#ff5252' : '#ffd23f';
        c.save();
        c.strokeStyle = ringCol;
        c.lineWidth = Math.max(4, r * 0.14);
        c.shadowColor = ringCol;
        c.shadowBlur = 12 + 14 * pulse;
        c.globalAlpha = 0.65 + 0.35 * pulse;
        for (i = 0; i < grp.length; i++) {
          var s = grp[i];
          c.beginPath();
          c.arc(g.px(s), g.py(s), r * (1.03 + 0.08 * pulse), 0, 6.28);
          c.stroke();
        }
        c.restore();
      }
      if (mode === 'libs' && libs >= 1 && libs <= 3) {
        // Place one clean badge per group near its centroid (avoiding lastMove if possible).
        var cx = 0, cy = 0;
        for (i = 0; i < grp.length; i++) { cx += b.x(grp[i]); cy += b.y(grp[i]); }
        cx /= grp.length; cy /= grp.length;
        var rep = grp[0], bestD = Infinity;
        for (i = 0; i < grp.length; i++) {
          var q = grp[i], dx = b.x(q) - cx, dy = b.y(q) - cy;
          var dist = dx * dx + dy * dy + (q === b.lastMove && grp.length > 1 ? 100 : 0);
          if (dist < bestD) { bestD = dist; rep = q; }
        }
        var bx = g.px(rep), by = g.py(rep), br = r * 0.44;
        c.save();
        c.fillStyle = libs === 1 ? '#e53935' : libs === 2 ? '#fb8c00' : '#00897b';
        c.beginPath(); c.arc(bx, by, br, 0, 6.28); c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = Math.max(2, r * 0.06); c.stroke();
        c.font = font(br * 1.45, '900'); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = '#ffffff'; c.fillText(String(libs), bx, by + br * 0.06);
        c.restore();
      }
    }
  }

  function drawGame(c) {
    var t = theme(), g = gameGeom(), game = S.game, b = game.board, tm = now(), r = g.cell * 0.48;

    // Territory (after scoring): squares appear in a diagonal wave.
    if (S.result && S.result.est) {
      var est = S.result.est;
      for (var p = 0; p < b.area; p++) {
        var o = est.owner[p];
        if (o === EMPTY || (b.cells[p] === o && !est.dead[p])) continue;
        var k = ease.outBack(prog(S.resultT0, 380, (b.x(p) + b.y(p)) * 35));
        if (k <= 0) continue;
        var s = g.cell * 0.34 * k;
        c.fillStyle = o === BLACK ? 'rgba(10,10,10,0.85)' : 'rgba(255,255,255,0.92)';
        rrect(c, g.px(p) - s / 2, g.py(p) - s / 2, s, s, s * 0.2); c.fill();
      }
    }

    drawStonesOn(c, g, b, S.drops, { est: S.result && S.result.est });
    drawAtariAssist(c, g, b, game, tm);
    if (game.ts) drawLevelMarks(c, g);

    // Captured stones: pop, then fly to the capturer's card.
    S.flyers = S.flyers.filter(function (f) {
      var start = f.t0 + f.delay, k = (tm - start) / 750;
      if (k > 1) return false;
      var sx = g.px(f.p), sy = g.py(f.p);
      var card = cardRect(f.to), ex = card.x + 150, ey = card.y + card.h / 2;
      if (k < 0) { drawStone(c, f.color, sx, sy, r, 1, 0); return true; }
      var e = ease.inOutCubic(k), cx = (sx + ex) / 2, cy = Math.min(sy, ey) - 500;
      var x = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * cx + e * e * ex;
      var y = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * cy + e * e * ey;
      var sc = k < 0.12 ? 1 + k * 1.6 : lerp(1.19, 0.55, e);
      drawStone(c, f.color, x, y, r * sc, k > 0.85 ? (1 - k) / 0.15 : 1, r * 0.6 * Math.sin(Math.PI * e));
      return true;
    });

    // Ripples where stones land.
    S.ripples = S.ripples.filter(function (rp) {
      var k = (tm - rp.t0) / 650;
      if (k < 0) return true;
      if (k > 1) return false;
      c.save();
      c.strokeStyle = hexToRgba(t.accent, 0.6 * (1 - k));
      c.lineWidth = 8 * (1 - k) + 2;
      c.beginPath(); c.arc(g.px(rp.p), g.py(rp.p), r * (1 + 1.6 * ease.outCubic(k)), 0, 6.28); c.stroke();
      c.restore();
      return true;
    });
    S.drops = S.drops.filter(function (d) { return tm - d.t0 < 700; });

    // Last move marker.
    if (b.lastMove !== PASS && b.cells[b.lastMove] !== EMPTY) {
      var landed = S.drops.some(function (d) { return d.p === b.lastMove; }) ? 0 : 1;
      var lm = b.lastMove;
      c.save();
      c.globalAlpha = landed ? 1 : 0;
      c.strokeStyle = b.cells[lm] === BLACK ? 'rgba(255,255,255,0.9)' : 'rgba(20,20,20,0.85)';
      c.lineWidth = r * 0.11;
      c.beginPath(); c.arc(g.px(lm), g.py(lm), r * 0.36, 0, 6.28); c.stroke();
      c.restore();
    }

    // Hint: rotating dashed ring.
    if (S.hint) {
      c.save();
      c.strokeStyle = t.accent; c.lineWidth = r * 0.14;
      if (c.setLineDash) { c.setLineDash([r * 0.35, r * 0.25]); c.lineDashOffset = -tm / 25; }
      c.globalAlpha = 0.6 + 0.4 * Math.sin(tm / 180);
      c.beginPath(); c.arc(g.px(S.hint.p), g.py(S.hint.p), r * 0.95, 0, 6.28); c.stroke();
      c.restore();
    }

    // Cursor: glides between points, pulses, shakes on illegal moves.
    var cm = cursorMode();
    if (cm) {
      S.cursorX = lerp(S.cursorX, g.px(S.cursor), 0.35);
      S.cursorY = lerp(S.cursorY, g.py(S.cursor), 0.35);
      var sk = prog(S.shake, 320), shakeX = sk < 1 ? Math.sin(sk * 40) * 26 * (1 - sk) : 0;
      var cx2 = S.cursorX + shakeX, cy2 = S.cursorY;
      var legal = b.isLegal(S.cursor), my = humansTurn();
      if (my && legal && cm === 2) drawStone(c, game.pvp ? b.toMove : game.human, cx2, cy2, r, 0.42 + 0.1 * Math.sin(tm / 300), 0);
      var col = sk < 1 ? '#ff3b30' : t.cursor, pulse = 0.5 + 0.5 * Math.sin(tm / 230);
      var h = g.cell * (0.56 + 0.05 * pulse), arm = g.cell * 0.24;
      c.save();
      c.strokeStyle = col; c.lineWidth = Math.max(5, g.cell * 0.07); c.lineCap = 'round';
      c.shadowColor = col; c.shadowBlur = 30 * pulse + 10;
      c.globalAlpha = my ? 1 : 0.45;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
        var px = cx2 + s[0] * h, py = cy2 + s[1] * h;
        c.beginPath(); c.moveTo(px, py - s[1] * arm); c.lineTo(px, py); c.lineTo(px - s[0] * arm, py); c.stroke();
      });
      c.restore();
    }

    if (!S.result) hit(g.x, g.y, g.S, g.S, function (p, type) { boardTap(p, type, g); }, function (p) { boardHover(p, g); });
    var side = S.overlay && S.overlay.side, tsPanel = game.ts && game.ts.kind !== 'mission';
    if (PORT) { if (tsPanel) { if (!side) WQ.drawTsPanelP(c); } else { WQ.drawPanelTopP(c); if (!side) WQ.drawPanelBottomP(c); } }
    else if (!side) { if (tsPanel) drawTsPanel(c); else drawPanel(c); }
  }
  function pointAt(g, p) {
    var n = g.n, col = Math.round((p.x - g.x - g.m) / g.cell), row = Math.round((p.y - g.y - g.m) / g.cell);
    if (col < 0 || row < 0 || col >= n || row >= n) return -1;
    var dx = p.x - g.px(row * n + col), dy = p.y - g.py(row * n + col);
    return dx * dx + dy * dy < g.cell * g.cell * 0.49 ? row * n + col : -1;
  }
  function boardHover(p, g) {
    if (!cursorMode()) return;
    var pt = pointAt(g, p);
    if (pt >= 0 && pt !== S.cursor) S.cursor = pt;
  }
  /** 點兩下 (default): the first tap or click shows the stone, a second one on it plays. 點一下: plays at once. */
  function boardTap(p, type, g) {
    var ts = S.game.ts;
    if (ts && ts.kind === 'lesson' && !lessonAsking()) { onKey('ok'); return; }
    var cm = cursorMode();
    if (!cm) return;
    var pt = pointAt(g, p);
    if (pt < 0) return;
    if (settings.tapMode === 'one' || cm === 1 || (S.cursor === pt && S.armed === pt)) { S.cursor = pt; S.armed = -1; onKey('ok'); return; }
    S.cursor = pt; S.armed = pt; Sound.tick();
    if (!S.tapTip) { S.tapTip = true; toast('再點一次，就下在這裡'); }
  }

  /** 0: no cursor, 1: cursor only (pick a point), 2: cursor with a ghost stone. */
  function cursorMode() {
    var ts = S.game.ts;
    if (S.result) return 0;
    if (!ts) return 2;
    if (ts.state !== 'play') return 0;
    if (ts.kind === 'puzzle' || ts.kind === 'mission') return 2;
    if (ts.kind === 'lesson' && lessonAsking()) return lessonPage().play ? 2 : 1;
    return 0;
  }

  function cardRect(color) {
    if (PORT) {
      if (!color || (S.game && S.game.ts && S.game.ts.kind !== 'mission') || S.screen === 'review') return { x: PM, y: 150, w: PW, h: 240 };
      return { x: color === BLACK ? PM : PM + PW / 2 + 20, y: 150, w: PW / 2 - 20, h: 240 };
    }
    if (S.game && S.game.ts && S.game.ts.kind !== 'mission') return { x: PANEL_X, y: 300, w: PANEL_W, h: 400 };
    return { x: PANEL_X, y: color === BLACK ? 320 : 620, w: PANEL_W, h: 270 };
  }

  function drawPanel(c) {
    var t = theme(), game = S.game, b = game.board, tm = now(), X = PANEL_X + 10;
    var capGoal = captureGoal(game.rules);
    var head = game.ts ? '小對局任務　' + lvName('mission', game.ts.lv) + '　電腦 ' + difficulty().label
      : (game.isRank ? '升等挑戰　' : game.isPractice ? '覆盤試下　' : '') + game.size + ' 路　' + (game.pvp ? '兩個人下' : '電腦 ' + difficulty().label) + (capGoal ? '　先吃 ' + capGoal + ' 顆' : '');
    var hiHead = !!(game.isPractice || game.isRank);
    ZH.draw(c, head, X, 215, 64, hiHead ? t.accent : t.sub, { weight: hiHead ? 'bold' : '500' });

    [BLACK, WHITE].forEach(function (color) {
      var rc = cardRect(color), active = b.toMove === color && !S.result, human = color === game.human;
      c.save();
      if (active) {
        var pulse = 0.5 + 0.5 * Math.sin(tm / 400);
        c.shadowColor = t.accent; c.shadowBlur = 30 + 30 * pulse;
        rrect(c, rc.x, rc.y, rc.w, rc.h, 54); c.fillStyle = t.panelHi; c.fill();
        c.shadowBlur = 0; c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.5 + 0.5 * pulse); c.stroke();
      } else {
        rrect(c, rc.x, rc.y, rc.w, rc.h, 54); c.fillStyle = t.panel; c.fill();
      }
      c.restore();
      var popK = S.pops[color] ? prog(S.pops[color], 450) : 1;
      var iconS = popK < 1 ? 1 + 0.25 * Math.sin(Math.PI * popK) : 1;
      drawStone(c, color, rc.x + 160, rc.y + rc.h / 2, 86 * iconS, 1, 0);
      var nw = ZH.draw(c, color === BLACK ? '黑棋' : '白棋', rc.x + 300, rc.y + 100, 100, t.text, { weight: 'bold' });
      if (!game.pvp) ZH.draw(c, human ? '你' : '電腦', rc.x + 300 + nw + 70, rc.y + 100, 100, human ? t.accent : t.text, { weight: 'bold' });
      var caps = color === BLACK ? b.capB : b.capW;
      var capStr = capGoal ? '吃掉 ' + caps + ' / ' + capGoal + ' 顆' : '吃掉 ' + caps + ' 顆';
      ZH.draw(c, capStr, rc.x + 300, rc.y + 210, 66, capGoal && caps > 0 ? t.accent : t.sub, { weight: capGoal ? 'bold' : '500' });
      if (active) {
        c.fillStyle = t.accent; c.beginPath(); c.arc(rc.x + rc.w - 90, rc.y + rc.h / 2, 24 + 6 * Math.sin(tm / 250), 0, 6.28); c.fill();
      }
    });

    // Status line.
    var status = S.result ? '下完了'
      : game.pvp ? (S.thinking ? '正在計算' : '輪到' + (b.toMove === BLACK ? '黑棋' : '白棋'))
      : S.thinking && b.toMove === game.human ? '正在計算'
        : S.thinking ? '電腦在想'
          : b.toMove === game.human ? '輪到你了' : '';
    var sw = status ? ZH.draw(c, status, X, 1050, 118, t.text, { weight: 'bold' }) : 0;
    if (S.thinking) {
      for (var i = 0; i < 3; i++) {
        var k = 0.5 + 0.5 * Math.sin(tm / 160 - i * 0.9);
        drawStone(c, i % 2 ? WHITE : BLACK, X + sw + 90 + i * 80, 1060 - k * 28, 28, 0.5 + 0.5 * k, 0);
      }
    }

    // Balance bar, mission box, rank challenge box, or capture-go progress box.
    if (game.ts) drawMissionBox(c, X);
    else if (game.isRank && WQ.drawRankBox) WQ.drawRankBox(c, X);
    else if (capGoal) {
      var cb = { x: PANEL_X, y: 1150, w: PANEL_W, h: 250 };
      c.save(); rrect(c, cb.x, cb.y, cb.w, cb.h, 50); c.fillStyle = t.panel; c.fill();
      c.lineWidth = 5; c.strokeStyle = hexToRgba(t.accent, 0.6); c.stroke(); c.restore();
      ZH.draw(c, '吃子棋：先吃掉 ' + capGoal + ' 顆就贏！', X + 40, cb.y + 78, 66, t.accent, { weight: 'bold' });
      var hw = (PANEL_W - 140) / 2;
      ZH.draw(c, '黑棋 ' + b.capB + ' / ' + capGoal, X + 40, cb.y + 150, 52, t.text, { weight: 'bold' });
      drawBar(c, X + 40, cb.y + 190, hw, 32, Math.min(1, b.capB / capGoal));
      ZH.draw(c, '白棋 ' + b.capW + ' / ' + capGoal, X + 90 + hw, cb.y + 150, 52, t.text, { weight: 'bold' });
      drawBar(c, X + 90 + hw, cb.y + 190, hw, 32, Math.min(1, b.capW / capGoal));
    } else if (S.blackProb !== null) {
      S.blackProbShown = lerp(S.blackProbShown, S.blackProb, 0.06);
      var bx = X, by = 1290, bw = PANEL_W - 20, bh = 64, split = bx + bw * clamp(S.blackProbShown, 0.04, 0.96);
      ZH.draw(c, '目前局勢', bx, 1205, 68, t.sub, { weight: '500' });
      c.save();
      rrect(c, bx, by, bw, bh, 32); c.clip();
      c.fillStyle = '#121212'; c.fillRect(bx, by, split - bx, bh);
      c.fillStyle = '#f2efe6'; c.fillRect(split, by, bx + bw - split, bh);
      c.restore();
      c.font = font(48, 'bold'); c.textBaseline = 'middle';
      c.fillStyle = '#f2efe6'; c.textAlign = 'left'; c.fillText(Math.round(S.blackProbShown * 100) + '%', bx + 30, by + bh / 2 + 2);
      c.fillStyle = '#121212'; c.textAlign = 'right'; c.fillText(Math.round((1 - S.blackProbShown) * 100) + '%', bx + bw - 30, by + bh / 2 + 2);
    }

    ZH.draw(c, '第 ' + b.moveCount + ' 手', X, 1490, 68, t.sub, { weight: '500' });
    var rl = game.rules;
    var rtext = game.isRank ? '貼目 7.5　不讓子　不能悔棋'
      : (capGoal ? '吃子棋' : (rl.komi ? '貼目 ' + rl.komi : '不貼目'))
      + (rl.handicap ? '　讓 ' + rl.handicap + ' 子' : '')
      + (!capGoal && !rl.allowPass ? '　不能跳過' : '')
      + (rl.atariAssist === 'atari' ? '　叫吃提醒' : rl.atariAssist === 'libs' ? '　顯示氣數' : '');
    ZH.draw(c, rtext, X, 1585, 56, hexToRgba(t.sub, 0.85), { weight: '500' });

    drawToast(c, X, 1740, 'left');

    drawKeyGuide(c, X, 1930, [['arrows', '移動'], ['OK', '下棋'], ['返回', '選單']]);
  }

  var GUIDE_KEYS = { OK: 'ok', '返回': 'back' };
  function drawKeyGuide(c, x, y, pairs) {
    var t = theme(), F = 60;
    if (S.pointer || PORT) { drawGuideButtons(c, x, y, pairs); return; }
    pairs.forEach(function (pr) {
      var label = pr[0], kw;
      c.font = font(50, 'bold');
      if (label === 'arrows') kw = 250;
      else if (/^[A-Za-z]+$/.test(label)) kw = c.measureText(label).width + 64;
      else kw = ZH.measure(c, label, 50, { weight: 'bold' }) + 64;
      rrect(c, x, y - 58, kw, 116, 28); c.strokeStyle = hexToRgba(t.sub, 0.8); c.lineWidth = 4; c.stroke();
      c.fillStyle = t.text;
      if (label === 'arrows') {
        [[-1, 0], [0, -1], [0, 1], [1, 0]].forEach(function (d, i) {
          var ax = x + 52 + i * 50;
          c.save(); c.translate(ax, y); c.rotate(Math.atan2(d[1], d[0])); drawTriangle(c, 0, 0, 16, 1); c.restore();
        });
      } else if (/^[A-Za-z]+$/.test(label)) {
        c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(label, x + 32, y + 2);
      } else {
        ZH.draw(c, label, x + 32, y + 2, 50, t.text, { weight: 'bold' });
      }
      var lw = ZH.draw(c, pr[1], x + kw + 26, y + 2, F, t.sub, { weight: '500' });
      if (GUIDE_KEYS[label]) guideHit(x, y - 58, kw + 26 + lw, 116, GUIDE_KEYS[label]);
      x += kw + 26 + lw + 70;
    });
  }
  function guideHit(x, y, w, h, key) { hit(x - 20, y - 30, w + 40, h + 60, function () { onKey(key); }); }
  /** With a mouse or a finger the key guide becomes real buttons. */
  function drawGuideButtons(c, x, y, pairs) {
    var t = theme(), F = 64, bh = 150;
    if (PORT) {
      // A row of buttons along the bottom, centred.
      var tot = -50;
      pairs.forEach(function (pr) {
        var keys = GUIDE_KEYS[pr[0]] ? [pr[1]] : pr[2] === 'lr' ? ['◀', '▶'] : [];
        keys.forEach(function (lb) { tot += Math.max((/^[◀▶]$/.test(lb) ? F : ZH.measure(c, lb, F, { weight: 'bold' })) + 120, 260) + 50; });
      });
      x = (W - tot) / 2; y = H - 140;
    }
    pairs.forEach(function (pr) {
      var keys = GUIDE_KEYS[pr[0]] ? [[pr[1], GUIDE_KEYS[pr[0]]]] : pr[2] === 'lr' ? [['◀', 'left'], ['▶', 'right']] : [];
      keys.forEach(function (kk) {
        var primary = kk[1] === 'ok', label = kk[0], tw = /^[◀▶]$/.test(label) ? F : ZH.measure(c, label, F, { weight: 'bold' });
        var bw = Math.max(tw + 120, 260);
        c.save();
        rrect(c, x, y - bh / 2, bw, bh, bh / 2);
        c.fillStyle = primary ? t.accent : t.panelHi; c.fill();
        if (!primary) { c.lineWidth = 5; c.strokeStyle = hexToRgba(t.accent, 0.7); c.stroke(); }
        if (/^[◀▶]$/.test(label)) { c.fillStyle = t.text; drawTriangle(c, x + bw / 2, y, 30, label === '▶' ? 1 : -1); }
        else ZH.draw(c, label, x + bw / 2, y + 2, F, primary ? t.bg[1] : t.text, { weight: 'bold', align: 'center' });
        c.restore();
        guideHit(x, y - bh / 2, bw, bh, kk[1]);
        x += bw + 50;
      });
    });
  }

  function drawToast(c, x, y, align) {
    if (!S.toast) return;
    var t = theme(), age = now() - S.toast.t0;
    if (age > 3600) { S.toast = null; return; }
    var a = age < 250 ? age / 250 : age > 3200 ? (3600 - age) / 400 : 1, F = 70;
    if (PORT) { WQ.drawToastP(c, t, age, a); return; }
    c.save();
    c.globalAlpha = a;
    var w = ZH.measure(c, S.toast.text, F, { weight: 'bold' }) + 110, left = align === 'center' ? x - w / 2 : x;
    var yy = y - (1 - ease.outCubic(Math.min(1, age / 300))) * 40;
    rrect(c, left, yy - 75, w, 150, 75); c.fillStyle = hexToRgba(t.accent, 0.18); c.fill();
    c.lineWidth = 5; c.strokeStyle = hexToRgba(t.accent, 0.75); c.stroke();
    ZH.draw(c, S.toast.text, left + 55, yy, F, t.text, { weight: 'bold' });
    c.restore();
  }

  function drawMenu(c) {
    if (PORT) { WQ.drawMenuP(c); return; }
    var t = theme(), tm = now();
    var intro = ease.outCubic(prog(menuT0, 700));
    c.save();
    c.globalAlpha = intro;
    var main = menuPage === 'main';
    if (main) {
      ZH.draw(c, '圍棋', 190, 230 - (1 - intro) * 60, 180, t.text, { weight: '900', serif: true });
      var how = S.pointer === 'touch' || (HAS_TOUCH && S.pointer !== 'mouse') ? '用手指點一點，一起來下圍棋' : S.pointer === 'mouse' || IS_WEB ? '用滑鼠或鍵盤，一起來下圍棋' : '拿遙控器，一起來下圍棋';
      ZH.draw(c, how, 210, 400, 64, t.sub, { weight: '500' });
      c.fillStyle = t.accent; c.fillRect(214, 470, 300 * intro, 9);
    } else {
      ZH.draw(c, '開始下棋', 190, 300 - (1 - intro) * 60, 180, t.text, { weight: '900', serif: true });
      ZH.draw(c, '選好設定，就可以開始了', 210, 500, 70, t.sub, { weight: '500' });
      c.fillStyle = t.accent; c.fillRect(214, 580, 300 * intro, 9);
    }
    c.restore();
    if (main) {
      mainMenu.draw(c, 200, 560, 1640, 210, 22, { fontSize: 92 });
    } else {
      // Items share the space between the title and the key guide.
      var mgap = 18, mtop = 650, mh = Math.min(170, Math.floor((1950 - mtop) / mainMenu.items.length) - mgap);
      mainMenu.draw(c, 200, mtop, 1640, mh, mgap, { fontSize: Math.min(80, Math.round(mh * 0.5)) });
    }
    drawToast(c, 1010, 1990, 'center');
    var gx = 210, gy = 2040;
    drawKeyGuide(c, gx, gy, main ? [['arrows', '選擇'], ['OK', '確定']] : [['arrows', '選擇、更改'], ['OK', '確定'], ['返回', '回到主畫面']]);
    c.globalAlpha = 0.6;
    ZH.draw(c, '版本 ' + BUNDLE_VERSION + (S.pendingUpdate ? '　新版本下載好了' : ''), W - 110, 2070, 40, t.sub, { align: 'right' });
    c.globalAlpha = 1;

    // Demo board on the right.
    updateDemo();
    var g = menuGeom();
    var fadeAll = demo.clearT0 ? 1 - clamp((tm - demo.clearT0) / 700, 0, 1) : 1;
    drawStonesOn(c, g, demo.board, demo.drops, { fadeAll: fadeAll });
    if (main && WQ.drawProfilePill) WQ.drawProfilePill(c);
  }
  var menuT0 = now();

  function drawSplash(c) {
    var t = theme(), tm = now() - S.splashT0, cx = W / 2, cy = H / 2 - 120;
    // Two stones drop in, then the title appears.
    [[BLACK, -150, 0], [WHITE, 150, 220]].forEach(function (s) {
      var k = clamp((tm - 200 - s[2]) / 380, 0, 1), lift = 600 * (1 - k * k);
      if (tm - 200 - s[2] > 0) drawStone(c, s[0], cx + s[1], cy, 120, clamp(k * 3, 0, 1), lift);
      var rk = clamp((tm - 580 - s[2]) / 700, 0, 1);
      if (rk > 0 && rk < 1) {
        c.strokeStyle = hexToRgba(t.accent, 0.6 * (1 - rk)); c.lineWidth = 10 * (1 - rk) + 2;
        c.beginPath(); c.arc(cx + s[1], cy, 120 * (1 + 2 * ease.outCubic(rk)), 0, 6.28); c.stroke();
      }
    });
    var tk = ease.outCubic(clamp((tm - 900) / 600, 0, 1));
    c.save(); c.globalAlpha = tk;
    ZH.draw(c, '圍棋', cx, cy + 420 - (1 - tk) * 50, 240, t.text, { weight: '900', serif: true, align: 'center' });
    c.restore();
    if (tm > 2100 && !S.fade) transition(function () { S.screen = 'menu'; menuT0 = now(); buildMainMenu('main'); firstRunAsk(); });
  }

  function drawOverlay(c) {
    var t = theme(), l = S.overlay, k = ease.outCubic(prog(l.t0, 350));
    HITS = [];
    if (l.kind === 'profiles' && WQ.drawProfiles) { WQ.drawProfiles(c, l, k); return; }
    if (l.kind === 'profileEdit' && WQ.drawProfileEdit) { WQ.drawProfileEdit(c, l, k); return; }
    if (l.kind === 'backup') { if (PORT) WQ.drawBackupP(c, l, k); else WQ.drawBackup(c, l, k); return; }
    if (l.kind === 'tapmode') { if (PORT) WQ.drawTapModeP(c, l, k); else drawTapMode(c, l, k); return; }
    if (l.kind === 'result' && PORT) { WQ.drawResultP(c, l, k); return; }
    if (l.kind === 'tsWin' || l.kind === 'tsFail') { drawTsResult(c, l, k); return; }
    if (l.kind === 'result') {
      // Result card replaces the side panel.
      var x = PANEL_X - 20 + (1 - k) * 600, y = 150, w = PANEL_W + 40, h = 1860;
      c.save();
      c.globalAlpha = k;
      rrect(c, x, y, w, h, 64); c.fillStyle = t.bg[1]; c.fill();
      c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.6); c.stroke();
      var tk = ease.outBack(prog(S.resultT0, 600, 150));
      c.save(); c.translate(x + w / 2, y + 260); c.scale(tk, tk);
      ZH.draw(c, S.result.title, 0, 0, 180, t.accent, { weight: '900', serif: true, align: 'center' });
      c.restore();
      ZH.draw(c, S.result.detail, x + w / 2, y + 480, 90, t.text, { weight: 'bold', align: 'center' });
      if (S.result.reason) ZH.draw(c, S.result.reason, x + w / 2, y + 610, 58, t.sub, { weight: '500', align: 'center' });
      var est = S.result.est;
      if (est) {
        var ck = ease.outCubic(prog(S.resultT0, 1500, 300));
        ZH.draw(c, '黑 ' + Math.round(est.black * ck) + '　白 ' + Math.round(est.white * ck) + (KOMI ? '＋' + KOMI : ''), x + w / 2, y + 740, 64, t.sub, { weight: '500', align: 'center' });
        var bx = x + 110, bw = w - 220, by = y + 810, tot = est.black + est.white + KOMI, split = bx + bw * (est.black / tot) * ck + bw * 0.5 * (1 - ck);
        c.save(); rrect(c, bx, by, bw, 56, 28); c.clip();
        c.fillStyle = '#121212'; c.fillRect(bx, by, split - bx, 56);
        c.fillStyle = '#f2efe6'; c.fillRect(split, by, bx + bw - split, 56);
        c.restore();
      }
      c.restore();
      l.draw(c, x + 130, y + 1060, w - 260, 170, 34, { center: true, fontSize: 76 });
      return;
    }
    // Dim the screen and show a centred card.
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.55 * k) + ')'; c.fillRect(0, 0, W, H);
    var n = l.items.length, itemH = PORT ? 140 : 150, gap = 18, lines = l.lines || [], lF = PORT ? 54 : 62, lH = PORT ? 96 : 110;
    var cw2 = PORT ? W - 80 : l.kind === 'rules' ? 2100 : l.kind === 'av' ? 1700 : lines.length ? 2500 : 1500, pad = PORT ? 60 : 100;
    if (PORT) {
      // Long lines wrap on a narrow screen; the first (accent) line stays one block.
      var wl = [];
      lines.forEach(function (ln, i) { wrapText(c, ln, cw2 - 120, lF, { weight: '500' }).forEach(function (w2) { wl.push({ text: w2, first: i === 0 }); }); });
      lines = wl;
    } else lines = lines.map(function (ln, i) { return { text: ln, first: i === 0 }; });
    var lh = lines.length ? lines.length * lH + 50 : 0;
    var chh = 300 + lh + n * (itemH + gap), cx = (W - cw2) / 2, cy = (H - chh) / 2 + (1 - k) * 120;
    c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 80;
    rrect(c, cx, cy, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = hexToRgba(t.accent, 0.5); c.stroke();
    WQ.drawFit(c, l.title || (l.kind === 'exit' ? '要離開遊戲嗎？' : l.kind === 'rules' ? '規則設定' : l.kind === 'av' ? '設定' : '選單'), W / 2, cy + 150, PORT ? 86 : 100, cw2 - 100, t.text, { weight: 'bold', serif: true, align: 'center' });
    lines.forEach(function (ln, i) { var acc = ln.first && l.firstAccent; ZH.draw(c, ln.text, W / 2, cy + 290 + i * lH, lF, acc ? t.accent : t.sub, { weight: acc ? 'bold' : '500', align: 'center' }); });
    c.restore();
    c.save(); c.globalAlpha = k;
    l.draw(c, cx + pad, cy + 250 + lh, cw2 - 2 * pad, itemH, gap, { center: l.kind !== 'rules' && !l.items.some(function (i) { return i.value; }), fontSize: PORT ? 62 : 68 });
    c.restore();
  }

  // ------------------------------------------------------------- frame
  var lastFrame = now();
  function frame() {
    requestAnimationFrame(frame);
    var tm = now(), dt = Math.min(0.1, (tm - lastFrame) / 1000);
    lastFrame = tm;
    WQ.trackTime(tm);
    resize();
    ensureSprites();
    ensureBackground();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, offX, offY);
    updateParticles(dt);
    drawParticles(ctx);
    HITS = [];
    if (S.screen === 'splash') drawSplash(ctx);
    else if (S.screen === 'menu') drawMenu(ctx);
    else if (S.screen === 'game') drawGame(ctx);
    else if (S.screen === 'review') WQ.drawReview(ctx);
    else if (S.screen === 'rush') WQ.drawRush(ctx);
    else if (S.screen === 'sandbox') WQ.drawSandbox(ctx);
    else if (S.screen === 'stickers') WQ.drawStickers(ctx);
    else if (S.screen === 'records') WQ.drawRecords(ctx);
    else if (S.screen === 'tsCats') drawCats(ctx);
    else if (S.screen === 'tsChapters') drawChapters(ctx);
    else if (S.screen === 'tsLevels') drawLevels(ctx);
    if (S.overlay) drawOverlay(ctx);
    if (WQ.rankShowing && WQ.rankShowing()) WQ.drawRankPop(ctx);
    else if (WQ.stickerShowing()) WQ.drawStickerPop(ctx);
    else if (S.restPop) WQ.drawRestPop(ctx);

    if (S.fade) {
      var k = (tm - S.fade.t0) / S.fade.dur;
      if (k >= 0.5 && !S.fade.done) { S.fade.done = true; S.fade.action(); if (S.screen === 'menu') menuT0 = now(); }
      if (k >= 1) S.fade = null;
      else {
        var a = k < 0.5 ? ease.inOutCubic(k * 2) : 1 - ease.inOutCubic((k - 0.5) * 2);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = 'rgba(0,0,0,' + a + ')'; ctx.fillRect(0, 0, cw, ch);
      }
    }
    maybeApplyUpdate();
  }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    var w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    if (w === cw && h === ch) return;
    cw = w; ch = h;
    WQ.setLayout();
    canvas.width = cw; canvas.height = ch;
    scale = Math.min(cw / W, ch / H);
    offX = (cw - W * scale) / 2; offY = (ch - H * scale) / 2;
    bgKey = '';
  }

  // ------------------------------------------------------------- input
  function onKey(k) {
    S.lastInput = now();
    Sound.unlock();
    if (S.fade) return;
    if (S.screen === 'splash') { if (k === 'ok') { S.splashT0 -= 5000; } return; }
    if (WQ.rankShowing && WQ.rankShowing()) { if (k === 'ok' || k === 'back') WQ.dismissRankPop(); return; }
    if (WQ.stickerShowing()) { if (k === 'ok' || k === 'back') { Sound.select(); WQ.nextSticker(250); } return; }
    if (S.restPop) { if ((k === 'ok' || k === 'back') && now() - S.restPop.t0 > 800) { Sound.select(); S.restPop = null; S.restNext = now() + 10 * 60000; } return; }
    if (S.screen === 'stickers') { WQ.stickersKey(k); return; }
    if (S.screen === 'records') { WQ.recordsKey(k); return; }
    if (S.overlay) {
      if (k === 'back') {
        if (S.overlay.kind === 'result') { if (S.game && S.game.isPractice) WQ.returnToReview(); else toMenu(); }
        else if (S.overlay.kind === 'tsWin' || S.overlay.kind === 'tsFail') WQ.tsBack();
        else if (S.overlay.kind === 'rushResult') { S.overlay = null; openCats(); }
        else { var wasRules = S.overlay.kind === 'rules'; S.overlay = null; Sound.back(); if (wasRules && S.screen === 'menu' && menuPage === 'play') buildMainMenu(); }
        return;
      }
      S.overlay.key(k);
      return;
    }
    if (S.screen === 'review') { WQ.reviewKey(k); return; }
    if (S.screen === 'rush') { WQ.rushKey(k); return; }
    if (S.screen === 'sandbox') { WQ.sandboxKey(k); return; }
    if (S.screen === 'menu') {
      if (k === 'back') {
        if (menuPage === 'play') { Sound.back(); buildMainMenu('main'); } else if (!IS_WEB) { S.overlay = exitList(); Sound.back(); }
        return;
      }
      mainMenu.key(k);
      return;
    }
    if (S.screen === 'tsCats' || S.screen === 'tsChapters' || S.screen === 'tsLevels') { tsGridKey(k); return; }
    if (S.screen === 'game') {
      var gts = S.game.ts;
      if (k === 'back' || k === 'menu') { S.overlay = gts ? tsMenu() : gameMenu(); Sound.select(); return; }
      if (gts && (gts.kind === 'count' || gts.kind === 'choice')) { valueKey(k); return; }
      if (gts && gts.kind === 'lesson' && k !== 'ok' && !lessonAsking()) return;
      var g = S.game.board, n = g.size, x = g.x(S.cursor), y = g.y(S.cursor);
      switch (k) {
        case 'up': if (y > 0) { S.cursor -= n; Sound.tick(); } break;
        case 'down': if (y < n - 1) { S.cursor += n; Sound.tick(); } break;
        case 'left': if (x > 0) { S.cursor -= 1; Sound.tick(); } break;
        case 'right': if (x < n - 1) { S.cursor += 1; Sound.tick(); } break;
        case 'ok': place(); break;
      }
    }
  }

  var KEYMAP = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 23: 'ok', 66: 'ok', 32: 'ok', 27: 'back', 8: 'back', 4: 'back', 82: 'menu', 93: 'menu' };
  window.addEventListener('keydown', function (e) {
    if (IS_WEB && e.keyCode === 70 && !e.ctrlKey && !e.metaKey) { toggleFullscreen(); return; }
    var k = KEYMAP[e.keyCode];
    if (!k) return;
    S.pointer = null; mouseMoves = 0;
    e.preventDefault();
    onKey(k);
  });

  // ------------------------------------------------------- mouse / touch
  // Everything tappable registers a rectangle (in 4K logical coordinates) while
  // it is drawn; an overlay clears the rectangles of the screen under it.
  // S.pointer is 'mouse' or 'touch' after a click or tap, null after a key press:
  // the key guide then shows buttons instead of remote keys.
  var HITS = [], mouseMoves = 0, downAt = null;
  function hit(x, y, w, h, tap, hover) { HITS.push({ x: x, y: y, w: w, h: h, tap: tap, hover: hover }); }
  function findHit(p) {
    for (var i = HITS.length - 1; i >= 0; i--) {
      var h = HITS[i];
      if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) return h;
    }
    return null;
  }
  function toLogical(e) {
    var r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * dpr - offX) / scale, y: ((e.clientY - r.top) * dpr - offY) / scale };
  }
  function tapAt(p, type) {
    S.lastInput = now();
    Sound.unlock(); Speech.unlock();
    if (S.fade) return;
    if (S.screen === 'splash' || (WQ.rankShowing && WQ.rankShowing()) || WQ.stickerShowing() || S.restPop) { onKey('ok'); return; }
    var h = findHit(p);
    if (h && h.tap) h.tap(p, type);
  }
  function setupPointer() {
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      downAt = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', function (e) {
      if (!downAt) return;
      var far = Math.abs(e.clientX - downAt.x) + Math.abs(e.clientY - downAt.y) > 24;
      downAt = null;
      if (far) return;
      S.pointer = e.pointerType === 'mouse' ? 'mouse' : 'touch';
      tapAt(toLogical(e), S.pointer);
    });
    canvas.addEventListener('pointercancel', function () { downAt = null; });
    canvas.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      if (!S.pointer && ++mouseMoves < 4) return;
      if (!S.pointer) S.pointer = 'mouse';
      if (S.pointer !== 'mouse') return;
      var p = toLogical(e), h = findHit(p);
      canvas.style.cursor = h ? 'pointer' : 'default';
      if (h && h.hover && !S.fade && !(WQ.rankShowing && WQ.rankShowing()) && !WQ.stickerShowing() && !S.restPop) h.hover(p);
    });
    // No scrolling, zooming or long-press menu on phones and tablets.
    ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'dblclick', 'contextmenu'].forEach(function (ev) {
      canvas.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
    });
  }


  function toggleFullscreen() {
    var d = document, el = d.documentElement;
    try {
      if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
    } catch (e) { /* not supported (iPhone) */ }
  }

  // iPhone / iPad in Safari: Safari may clear a site's data after 7 days
  // without a visit, unless the page is on the home screen. Remind every 3 days.
  function maybeAskInstall() {
    if (!IS_WEB || !IS_IOS || navigator.standalone || S.overlay) return;
    if (Date.now() - load('weiqi.installAsk', 0) < 3 * 864e5) return;
    store('weiqi.installAsk', Date.now());
    var l = new List([{ label: '知道了', primary: true, ok: function () { S.overlay = null; } }]);
    l.kind = 'install'; l.title = '把圍棋放到主畫面';
    l.lines = ['按 Safari 的「分享」按鈕，再選「加入主畫面」', '以後從主畫面打開圍棋，進度才不會不見', '不加也可以玩，可是太久沒玩，進度可能會被清掉'];
    S.overlay = l;
  }

  function setupWeb() {
    setupPointer(); WQ.setupScroll();
    if (!IS_WEB) return;
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      var had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline play unavailable */ });
      // A new version was installed in the background: reload while idle on the main menu.
      navigator.serviceWorker.addEventListener('controllerchange', function () { if (had) S.pendingUpdate = true; });
    }
  }

  // ------------------------------------------------ 下棋方式（點一下／點兩下）
  // Asked the first time the web version opens; can be changed in 設定.
  function firstRunAsk() {
    if ((IS_WEB || HAS_TOUCH) && !settings.tapMode && !S.overlay) S.overlay = tapModeList(true);
    else maybeAskInstall();
  }
  function tapModeList(first) {
    function choose(m) {
      return function () {
        settings.tapMode = m; saveSettings();
        S.overlay = first ? null : avList();
        toast(m === 'one' ? '好了！點一下就會下棋' : '好了！點兩下才會下棋');
        if (first) maybeAskInstall();
      };
    }
    var l = new List([{ label: '點兩下', ok: choose('two') }, { label: '點一下', ok: choose('one') }], settings.tapMode === 'one' ? 1 : 0);
    l.kind = 'tapmode';
    var base = l.key;
    l.key = function (k) { base.call(this, k === 'left' ? 'up' : k === 'right' ? 'down' : k); };
    return l;
  }
  function tapItem() {
    return {
      label: '下棋方式', value: function () { return settings.tapMode === 'one' ? '點一下' : '點兩下'; },
      change: function () { settings.tapMode = settings.tapMode === 'one' ? 'two' : 'one'; saveSettings(); },
    };
  }
  function drawTapMode(c, l, k) {
    var t = theme(), tm = now(), cw2 = 2800, chh = 1640, cx = (W - cw2) / 2, cy = (H - chh) / 2 + (1 - k) * 120;
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.6 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 80;
    rrect(c, cx, cy, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = hexToRgba(t.accent, 0.5); c.stroke();
    ZH.draw(c, '下棋的時候，要怎麼點？', W / 2, cy + 160, 104, t.text, { weight: 'bold', serif: true, align: 'center' });
    ZH.draw(c, '選一個你喜歡的，以後也可以在「設定」裡改', W / 2, cy + 300, 58, t.sub, { weight: '500', align: 'center' });
    var ow = 1220, oh = 1100, gap = 150, oy = cy + 420;
    [0, 1].forEach(function (i) {
      var ox = W / 2 - ow - gap / 2 + i * (ow + gap), on = l.index === i, two = i === 0;
      hit(ox, oy, ow, oh, function () { l.index = i; Sound.select(); l.items[i].ok(); },
        function () { if (l.index !== i) { l.index = i; Sound.tick(0, 0.04); } });
      c.save();
      if (on && t.glow) { c.shadowColor = t.accent; c.shadowBlur = 40; }
      rrect(c, ox, oy, ow, oh, 56); c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      c.shadowBlur = 0;
      if (on) { c.lineWidth = 9; c.strokeStyle = hexToRgba(t.accent, 0.65 + 0.35 * Math.sin(tm / 260)); c.stroke(); }
      // A little board: the animation shows when the stone is really played.
      var bs = 520, bx = ox + (ow - bs) / 2, by = oy + 70, cell = bs / 4;
      rrect(c, bx, by, bs, bs, 30);
      var gr = c.createLinearGradient(bx, by, bx + bs, by + bs);
      gr.addColorStop(0, t.board[0]); gr.addColorStop(1, t.board[2]);
      c.fillStyle = gr; c.fill();
      c.strokeStyle = t.line; c.lineWidth = 5; c.beginPath();
      for (var j = 1; j < 4; j++) {
        c.moveTo(bx + cell * 0.5, by + j * cell); c.lineTo(bx + bs - cell * 0.5, by + j * cell);
        c.moveTo(bx + j * cell, by + cell * 0.5); c.lineTo(bx + j * cell, by + bs - cell * 0.5);
      }
      c.stroke();
      var ph = (tm % 2600) / 2600, sx = bx + bs / 2, sy = by + bs / 2, r = cell * 0.46;
      var taps = two ? [0.22, 0.55] : [0.3];
      taps.forEach(function (at) {
        var d = ph - at;
        if (d >= 0 && d < 0.25) {
          c.save(); c.globalAlpha *= 1 - d / 0.25; c.strokeStyle = t.cursor; c.lineWidth = 10;
          c.beginPath(); c.arc(sx, sy, r * (0.6 + d * 5), 0, 6.28); c.stroke(); c.restore();
        }
      });
      var played = ph >= taps[taps.length - 1];
      if (two && ph >= taps[0] && !played) drawStone(c, BLACK, sx, sy, r, 0.45, 0);
      if (played) {
        var dk = ease.outBack(clamp((ph - taps[taps.length - 1]) * 8, 0, 1));
        drawStone(c, BLACK, sx, sy, r * dk, 1, 0);
      }
      ZH.draw(c, two ? '點兩下' : '點一下', ox + ow / 2, oy + 730, 100, on ? t.text : t.sub, { weight: '900', align: 'center' });
      ZH.draw(c, two ? '第一下看位置，第二下才下' : '點一下，馬上就下好了', ox + ow / 2, oy + 870, 54, on ? t.text : t.sub, { weight: '500', align: 'center' });
      ZH.draw(c, two ? '比較不會點錯' : '適合大一點的小朋友', ox + ow / 2, oy + 980, 52, t.accent, { weight: 'bold', align: 'center' });
      c.restore();
    });
    c.restore();
  }

  // Backup (js/backup.js) and portrait layout (js/portrait.js) register on window.WQ.

  // ------------------------------------------------------- hot update
  function maybeApplyUpdate() {
    // Apply silently: only while idle on the main menu (state is saved, so nothing is lost).
    if (!S.pendingUpdate || S.screen !== 'menu' || S.overlay || S.fade) return;
    if (now() - S.lastInput < 4000) return;
    S.pendingUpdate = false;
    try { sessionStorage.setItem('weiqi.skipSplash', '1'); } catch (e) { /* ignore */ }
    // The shell picks the newest bundle when it reloads the page.
    if (Native && Native.reload) Native.reload(); else location.replace(location.pathname);
  }

  // Called by the native shell.
  window.WeiqiApp = {
    onBack: function () { onKey('back'); return true; },
    onPause: function () { S.paused = true; Music.pause(); Speech.stop(); },
    onResume: function () { S.paused = false; WQ.timeTick.last = 0; Music.resume(); },
    onUpdateReady: function () { S.pendingUpdate = true; },
    isInGame: function () { return S.screen === 'game' && !S.result && !S.game.ts; },
  };

  // ------------------------------------------------------- module bridge (WQ)
  Object.defineProperties(WQ, {
    W: { get: function () { return W; }, set: function (v) { W = v; } },
    H: { get: function () { return H; }, set: function (v) { H = v; } },
    PORT: { get: function () { return PORT; }, set: function (v) { PORT = v; } },
    KOMI: { get: function () { return KOMI; }, set: function (v) { KOMI = v; } },
    PANEL_X: { get: function () { return PANEL_X; }, set: function (v) { PANEL_X = v; } },
    PANEL_W: { get: function () { return PANEL_W; }, set: function (v) { PANEL_W = v; } },
    dpr: { get: function () { return dpr; } },
    scale: { get: function () { return scale; } },
    canvas: { get: function () { return canvas; } },
    focusBox: { get: function () { return focusBox; }, set: function (v) { focusBox = v; } },
    mainMenu: { get: function () { return mainMenu; }, set: function (v) { mainMenu = v; } },
    menuPage: { get: function () { return menuPage; }, set: function (v) { menuPage = v; } },
    menuT0: { get: function () { return menuT0; }, set: function (v) { menuT0 = v; } },
  });
  var wqShared = {
    S: S, settings: settings, ai: ai, Speech: Speech, Native: Native,
    IS_WEB: IS_WEB, HAS_TOUCH: HAS_TOUCH, WEB_URL: WEB_URL, BUNDLE_VERSION: BUNDLE_VERSION,
    CATS: CATS, ALL_LEVELS: ALL_LEVELS, tsProgress: tsProgress, GOALS: GOALS,
    CAT_GRID: CAT_GRID, CHAPTER_GRID: CHAPTER_GRID, LEVEL_GRID: LEVEL_GRID, demo: demo,
    now: now, clamp: clamp, lerp: lerp, prog: prog, ease: ease, rrect: rrect, font: font, hexToRgba: hexToRgba,
    load: load, store: store, removeStore: removeStore, rawLoad: rawLoad, rawStore: rawStore, rawRemove: rawRemove,
    PROFILE_KEYS: PROFILE_KEYS, profiles: profiles, storageKey: storageKey, loadForProfile: loadForProfile,
    reloadProfileState: reloadProfileState,
    saveSettings: saveSettings, theme: theme, List: List, hit: hit, toast: toast,
    transition: transition, okWord: okWord, onKey: onKey, replay: replay,
    gameGeom: gameGeom, menuGeom: menuGeom, boardGeom: boardGeom, cardRect: cardRect,
    drawStone: drawStone, drawStonesOn: drawStonesOn, ringAt: ringAt, drawBar: drawBar,
    drawKeyGuide: drawKeyGuide, drawToast: drawToast, wrapText: wrapText,
    drawFocus: drawFocus, drawCardBg: drawCardBg, drawDots: drawDots, drawLock: drawLock, drawCheck: drawCheck,
    drawTsTitle: drawTsTitle, drawMiniBoard: drawMiniBoard, drawLevelTile: drawLevelTile,
    gridRect: gridRect, gridKey: gridKey, gridHits: gridHits,
    clearPlay: clearPlay, startLevel: startLevel, toMenu: toMenu, openCats: openCats, openLevels: openLevels,
    buildMainMenu: buildMainMenu, resultList: resultList, solvedIn: solvedIn, chapUnlocked: chapUnlocked,
    catLevels: catLevels, chapterByKey: chapterByKey, lvName: lvName, levelHead: levelHead,
    difficulty: difficulty, lessonAsking: lessonAsking, lessonPage: lessonPage, valueKey: valueKey,
    updateDemo: updateDemo, resetParticles: resetParticles, drawMissionBox: drawMissionBox, captureGoal: captureGoal,
    enterGame: enterGame, enterPractice: enterPractice,
  };
  Object.keys(wqShared).forEach(function (k) { WQ[k] = wqShared[k]; });

  // -------------------------------------------------------------- boot
  var booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    canvas = document.getElementById('c');
    ctx = canvas.getContext('2d');
    setupWeb();
    resize();
    ensureSprites();
    resetParticles();
    restartDemo();
    if (WQ.ensureNeedReview) WQ.ensureNeedReview();
    var skip = false;
    try { skip = sessionStorage.getItem('weiqi.skipSplash') === '1'; sessionStorage.removeItem('weiqi.skipSplash'); } catch (e) { /* ignore */ }
    if (/^#r=/.test(location.hash)) { skip = true; WQ.startRestore(location.hash.slice(3)); }
    if (skip || /nosplash/.test(location.search)) { S.screen = 'menu'; buildMainMenu(/page=play/.test(location.search) ? 'play' : 'main'); menuT0 = now(); firstRunAsk(); }
    // Testing hooks (?demo=game shows a game in progress).
    var m = /demo=(\w+)/.exec(location.search);
    // ?ts=cats | chapters-C | levels-C-CH | puzzle-C-CH-L | win-C-CH-L | fail-C-CH-L (1-based), &all marks most levels solved.
    var tsm = /ts=(\w+)(?:-(\d+))?(?:-(\d+))?(?:-(\d+))?/.exec(location.search);
    if (tsm) {
      if (/all/.test(location.search)) ALL_LEVELS.forEach(function (p, i) { if (i % 3) tsProgress.solved[p.id] = 1; });
      var tcat = +(tsm[2] || 1) - 1, tch = +(tsm[3] || 1) - 1, tlv = +(tsm[4] || 1) - 1;
      S.tsSel = { cat: tcat, ch: tch, lv: tlv, top: null }; S.tsT0 = now();
      if (tsm[1] === 'cats') S.screen = 'tsCats';
      else if (tsm[1] === 'chapters') S.screen = 'tsChapters';
      else if (tsm[1] === 'levels') S.screen = 'tsLevels';
      else {
        startLevel(tcat, tch, tlv);
        if (tsm[1] === 'win') tsEnd(true);
        if (tsm[1] === 'fail') tsEnd(false);
      }
    }
    if (m) {
      if (m[1] === 'rush') {
        WQ.openRush();
        if (S.fade) { S.fade.action(); S.fade = null; }
      } else if (m[1] === 'sandbox') {
        WQ.openSandbox(9);
        if (S.fade) { S.fade.action(); S.fade = null; }
        [[2, 2], [6, 2], [2, 6], [6, 6], [4, 4], [4, 2]].forEach(function (pt2) { WQ.sandboxAct(S.sandbox.board.point(pt2[0], pt2[1])); });
      } else if (m[1] === 'catsfail') {
        tsProgress.needReview = tsProgress.needReview || {};
        ALL_LEVELS.slice(0, 3).forEach(function (lv) { tsProgress.fail[lv.id] = 2; tsProgress.needReview[lv.id] = 1; });
        S.tsSel = { cat: 0, ch: 0, lv: 0, top: null }; S.tsT0 = now(); S.screen = 'tsCats';
      } else if (m[1] === 'profiles' || m[1] === 'profileedit') {
        S.screen = 'menu'; buildMainMenu('main'); menuT0 = now();
        if (profiles.list.length === 1) {
          profiles.list.push({ id: 'p2', name: '哥哥', avatar: 'shiba' }, { id: 'p3', name: '妹妹', avatar: 'rabbit' });
        }
        if (m[1] === 'profiles' && WQ.openProfiles) WQ.openProfiles();
        else if (WQ.openProfileEdit) WQ.openProfileEdit(null);
      } else if (m[1] === 'rank' || m[1] === 'rankcert') {
        if (WQ.rank) { WQ.rank.currentKyu = m[1] === 'rankcert' ? 28 : 29; WQ.rank.recent = [1]; }
        var rMoves = [], rb = new Go.Board(9);
        [[4, 4], [4, 3], [3, 3], [5, 3], [3, 4], [4, 5], [5, 4], [3, 5]].forEach(function (s) { var p = rb.point(s[0], s[1]); if (rb.play(p)) rMoves.push(p); });
        enterGame({ size: 9, human: BLACK, kyu: WQ.rank ? WQ.rank.currentKyu : 29,
          rules: { allowPass: true, autoJudge: 'end', komi: 7.5, handicap: 0, winMode: 'score', atariAssist: 'off' },
          moves: rMoves, pvp: false, isRank: true });
        if (m[1] === 'rankcert' && WQ.showRankPop) { WQ.showRankPop(28, WQ.dayStr()); S.rankPop.t0 = now() - 500; }
      } else {
        var isCap = m[1] === 'cap', isLibs = m[1] === 'libs';
        var sz = isCap || isLibs ? 9 : 13;
        var moves = [], b = new Go.Board(sz);
        var seq = sz === 9
          ? [[4, 4], [4, 3], [3, 3], [5, 3], [3, 4], [4, 5], [5, 4], [3, 5], [5, 5], [2, 4], [2, 3], [4, 2]]
          : [[9, 3], [3, 9], [9, 9], [3, 3], [9, 6], [6, 9], [2, 5], [4, 2], [10, 7], [7, 3], [3, 7], [5, 9], [8, 10], [10, 10], [6, 6], [2, 2], [10, 4], [5, 4], [4, 4], [3, 4]];
        seq.forEach(function (s) { var p = b.point(s[0], s[1]); if (b.play(p)) moves.push(p); });
        var demoRules = { allowPass: true, autoJudge: 'end', komi: 7.5, handicap: 0, winMode: isCap ? 'cap3' : 'score', atariAssist: isLibs ? 'libs' : 'atari' };
        enterGame({ size: sz, human: BLACK, kyu: 25, rules: demoRules, moves: moves, pvp: m[1] === 'pvp' });
        if (m[1] === 'review') { S.result = { title: '黑棋贏了！', detail: '黑棋贏 5.5 目', est: null, won: true, reason: '' }; WQ.openReview(); }
        if (m[1] === 'rules') { S.screen = 'menu'; buildMainMenu('play'); S.overlay = rulesList(); }
        S.blackProb = 0.58; S.blackProbShown = 0.58;
        if (m[1] === 'menu') S.overlay = gameMenu();
        if (m[1] === 'result') {
          ai.score(S.game.board, 200).then(function (est) { endWith(true, '黑棋贏 ' + Math.abs(est.score) + ' 目', est, '下完了，系統自動算輸贏', est.winner); });
        }
      }
    }
    WQ.checkStickers(true); // progress from before stickers existed, without pop-ups
    var rcm = /rec=(\w+)/.exec(location.search);
    if (rcm) {
      WQ.rec.kyu = { 28: [3, 3], 27: [2, 2], 26: [4, 3], 25: [5, 2], 24: [2, 0] }; WQ.rec.pvp = 3; WQ.stk.bestKyu = 25;
      for (var dd = 0; dd < 7; dd++) WQ.playTime.days[WQ.dayOffset(-dd)] = [24, 31, 12, 0, 45, 18, 27][dd] * 60000;
      WQ.daily.last = WQ.dayOffset(-1); WQ.daily.streak = 4; WQ.daily.best = 4; WQ.daily.total = 6;
      ALL_LEVELS.slice(0, 40).forEach(function (l, i) { tsProgress.solved[l.id] = 1; if (i % 7 === 3) tsProgress.fail[l.id] = 2; });
      if (WQ.gamesLog && !WQ.gamesLog.length) {
        var mkMoves = function (n, pts) { var bb = new Go.Board(n), ms = []; pts.forEach(function (s) { var p = bb.point(s[0], s[1]); if (bb.play(p)) ms.push(p); }); return ms; };
        WQ.gamesLog.push(
          { id: 'demo-1', d: WQ.dayOffset(0), size: 9, kyu: 25, pvp: false, human: BLACK, handicap: 0, komi: 7.5, winMode: 'score', winner: BLACK, detail: '黑棋贏 6.5 目',
            moves: mkMoves(9, [[4, 4], [4, 3], [3, 3], [5, 3], [3, 4], [4, 5], [5, 4], [3, 5], [5, 5], [2, 4]]) },
          { id: 'demo-2', d: WQ.dayOffset(-1), size: 13, kyu: 26, pvp: false, human: BLACK, handicap: 0, komi: 7.5, winMode: 'score', winner: WHITE, detail: '白棋贏 2.5 目',
            moves: mkMoves(13, [[9, 3], [3, 9], [9, 9], [3, 3], [9, 6], [6, 9], [2, 5], [4, 2], [10, 7], [7, 3]]) },
          { id: 'demo-3', d: WQ.dayOffset(-2), size: 9, kyu: 25, pvp: true, human: BLACK, handicap: 0, komi: 7.5, winMode: 'cap3', winner: BLACK, detail: '黑棋先吃掉 3 顆',
            moves: mkMoves(9, [[4, 4], [2, 2], [6, 6], [2, 6], [6, 2], [4, 2], [4, 6], [2, 4]]) }
        );
      }
      if (WQ.rank && !WQ.rank.history.length) {
        WQ.rank.currentKyu = 28; WQ.rank.recent = [1];
        WQ.rank.history.push({ kyu: 28, d: WQ.dayOffset(-1) }, { kyu: 29, d: WQ.dayOffset(-5) });
      }
      if (rcm[1] === 'page') {
        S.screen = 'records'; S.tsT0 = now();
        var tm2 = /tab=(\d)/.exec(location.search);
        if (tm2) S.recTab = +tm2[1];
      }
      if (rcm[1] === 'rest') S.restPop = { t0: now(), min: 30 };
      if (rcm[1] === 'daily') WQ.openDaily();
      buildMainMenu('main');
    }
    var stm = /stk=(\w+)/.exec(location.search);
    if (stm) {
      if (stm[1] === 'all') WQ.STICKERS.forEach(function (s, i) { if (i % 3) WQ.stk.got[s.id] = 1; });
      if (stm[1] === 'page') { S.screen = 'stickers'; S.stkSel = 0; S.tsT0 = now(); }
      if (stm[1] === 'pop') { S.stickerQueue = ['win1', 'pvp']; WQ.nextSticker(300); }
    }
    requestAnimationFrame(frame);
    // Tell the shell this bundle started fine (otherwise it rolls back).
    requestAnimationFrame(function () { requestAnimationFrame(function () { nativeCall('bootOk'); }); });
  }
  WQ.boot = boot;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
})();
