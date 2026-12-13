/*
 * 電視圍棋 — everything on screen is drawn on one <canvas>.
 * Logical resolution is 4K 16:9 (3840x2160) and is scaled to the real screen.
 */
(function () {
  'use strict';

  var W = 3840, H = 2160, KOMI = 7.5; // KOMI follows the current game's rules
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
  function nativeCall(name) {
    try { if (Native && Native[name]) return Native[name](); } catch (e) { /* ignore */ }
    return null;
  }
  var BUNDLE_VERSION = nativeCall('getBundleVersion') || window.BUNDLE_VERSION || 'dev';
  var SHELL_VERSION = nativeCall('getShellVersion') || '-';

  // ------------------------------------------------------------ storage
  function load(key, def) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* ignore */ } }

  var settings = load('weiqi.settings', null) || { size: 13, human: BLACK, kyu: 25, theme: 0, sound: true };
  if (SIZES.indexOf(settings.size) < 0) settings.size = 13;
  // Older versions stored a difficulty index instead of a kyu rank.
  var OLD_DIFF_KYU = [28, 24, 18, 14];
  if (typeof settings.kyu !== 'number') settings.kyu = OLD_DIFF_KYU[settings.diff] || 25;
  var DEFAULT_RULES = { allowPass: true, autoJudge: 'end', komi: 7.5, handicap: 0 };
  settings.rules = settings.rules || {};
  Object.keys(DEFAULT_RULES).forEach(function (k) { if (settings.rules[k] === undefined) settings.rules[k] = DEFAULT_RULES[k]; });
  var JUDGE_MODES = [['off', '關掉'], ['end', '下完自動算'], ['lead', '領先很多就結束']];
  var KOMIS = [7.5, 6.5, 5.5, 3.5, 0.5, 0];
  if (!THEMES[settings.theme]) settings.theme = 0;
  Sound.setEnabled(settings.sound !== false);
  Music.setEnabled(settings.music !== false);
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
    var m = size * (coords ? 0.068 : 0.05);
    var cell = (size - 2 * m) / (n - 1);
    return {
      n: n, x: x, y: y, S: size, m: m, cell: cell, coords: coords,
      px: function (p) { return x + m + (p % n) * cell; },
      py: function (p) { return y + m + Math.floor(p / n) * cell; },
    };
  }
  function gameGeom() { return boardGeom(S.game ? S.game.size : settings.size, 150, 130, 1900, true); }
  function menuGeom() { return boardGeom(settings.size, 2060, 250, 1660, false); }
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
    var gx = x + g.m, gy = y + g.m, len = g.cell * (n - 1), lw = Math.max(2, g.cell * 0.03);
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
      c.beginPath(); c.arc(g.px(p), g.py(p), Math.max(6, g.cell * 0.1), 0, 6.28); c.fill();
    });
    if (g.coords) {
      var letters = 'ABCDEFGHJKLMNOPQRST';
      c.fillStyle = t.coord; c.font = font(Math.min(g.m * 0.42, g.cell * 0.5), '600');
      c.textAlign = 'center'; c.textBaseline = 'middle';
      for (i = 0; i < n; i++) {
        var px = gx + i * g.cell, py = gy + i * g.cell;
        c.fillText(letters[i], px, y + g.m * 0.48);
        c.fillText(letters[i], px, y + s - g.m * 0.48);
        c.fillText(String(n - i), x + g.m * 0.48, py);
        c.fillText(String(n - i), x + s - g.m * 0.48, py);
      }
    }
  }

  function ensureBackground() {
    var t = theme(), group = S.screen === 'game' ? 'game' : S.screen === 'menu' || S.screen === 'splash' ? 'menu' : 'plain';
    var size = group === 'game' ? gameGeom().n : settings.size;
    var key = group + '|' + t.id + '|' + size + '|' + cw + 'x' + ch;
    if (key === bgKey) return;
    bgKey = key;
    bg.width = cw; bg.height = ch;
    bgCtx.setTransform(1, 0, 0, 1, 0, 0);
    bgCtx.fillStyle = t.bg[2]; bgCtx.fillRect(0, 0, cw, ch);
    bgCtx.setTransform(scale, 0, 0, scale, offX, offY);
    drawScreenBg(bgCtx, t);
    if (group === 'game') {
      drawBoardBase(bgCtx, gameGeom(), t);
    } else if (group === 'menu') {
      drawBoardBase(bgCtx, menuGeom(), t);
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
  function drawTriangle(c, x, y, r, dir) {
    c.beginPath();
    c.moveTo(x + dir * r, y); c.lineTo(x - dir * r * 0.7, y - r); c.lineTo(x - dir * r * 0.7, y + r);
    c.closePath(); c.fill();
  }

  // ------------------------------------------------------------- toast
  function toast(text) { S.toast = { text: text, t0: now() }; }

  // ------------------------------------------------------------ game
  function replay(size, moves, handicap) {
    var b = new Go.Board(size);
    var hc = Go.handicapPoints(size, handicap || 0);
    if (hc.length) { hc.forEach(function (p) { b.setup(p, BLACK); }); b.setToMove(WHITE); }
    for (var i = 0; i < moves.length; i++) b.play(moves[i]);
    b.lastCaptured = [];
    return b;
  }
  function saveGame() {
    if (!S.game || S.game.ts) return; // puzzles are not saved as a game
    store('weiqi.game', { size: S.game.size, human: S.game.human, kyu: S.game.kyu, rules: S.game.rules, moves: S.game.moves, finished: !!S.result });
  }
  function savedGame() {
    var g = load('weiqi.game', null);
    return g && !g.finished && g.moves && g.moves.length > 0 ? g : null;
  }
  function humansTurn() {
    return S.game && S.game.board.toMove === S.game.human && !S.result && !S.thinking && (!S.game.ts || S.game.ts.state === 'play');
  }
  function difficulty() { return Go.strength(S.game ? S.game.kyu : settings.kyu); }

  function enterGame(g) {
    ai.cancel();
    var rules = g.rules || DEFAULT_RULES;
    var kyu = typeof g.kyu === 'number' ? g.kyu : OLD_DIFF_KYU[g.diff] || 25;
    S.game = { size: g.size, human: g.human, kyu: kyu, rules: rules, moves: g.moves.slice(), board: replay(g.size, g.moves, rules.handicap) };
    ai.komi = rules.komi;
    ai.allowPass = rules.allowPass;
    KOMI = rules.komi;
    var b = S.game.board;
    S.cursor = b.lastMove !== PASS ? b.lastMove : b.point((g.size / 2) | 0, (g.size / 2) | 0);
    var geo = gameGeom();
    S.cursorX = geo.px(S.cursor); S.cursorY = geo.py(S.cursor);
    S.thinking = false; S.hint = null; S.blackProb = null; S.result = null; S.overlay = null;
    S.drops = []; S.ripples = []; S.flyers = []; S.pops = {};
    S.screen = 'game';
    saveGame();
    if (b.toMove !== S.game.human && !b.isOver()) runAi(b.lastMove === PASS && b.moveCount > 0);
  }
  function newGame() {
    var r = settings.rules;
    enterGame({ size: settings.size, human: settings.human, kyu: settings.kyu, rules: { allowPass: r.allowPass, autoJudge: r.autoJudge, komi: r.komi, handicap: r.handicap }, moves: [] });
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

  function place() {
    if (S.game.ts) { tsPlace(); return; }
    if (!humansTurn()) return;
    var b = S.game.board;
    if (!b.isLegal(S.cursor)) {
      S.shake = now();
      Sound.illegal();
      toast(b.cells[S.cursor] !== EMPTY ? '這裡已經有棋子了' : S.cursor === b.ko ? '打劫！要先下別的地方' : '這裡不能下喔');
      return;
    }
    applyMove(S.cursor);
    if (S.game.board.isOver()) finish(); else autoJudge(function () { runAi(false); });
  }

  function canPass() {
    return S.game.rules.allowPass || !Go.hasUsefulMove(S.game.board, S.game.board.toMove);
  }

  /** Ends the game by itself when the result is clear (rule "自動判斷輸贏"). */
  function autoJudge(next) {
    var g = S.game, b = g.board, mode = g.rules.autoJudge;
    if (mode === 'off' || b.moveCount < b.area * (mode === 'end' ? 0.35 : 0.3)) { next(); return; }
    S.thinking = true;
    var snap = b.copy();
    ai.score(snap, 160).then(function (est) {
      if (S.game !== g || S.game.board.moveCount !== snap.moveCount) return;
      S.thinking = false;
      var j = Go.judge(est, g.rules.komi, mode, snap);
      if (!j.decided) { next(); return; }
      var margin = est.winner === j.winner ? Math.abs(est.score) : Math.abs(j.expectedLead);
      var who = j.winner === g.human ? '你' : '電腦';
      endWith(j.winner === g.human, (j.winner === BLACK ? '黑棋' : '白棋') + '贏 ' + margin + ' 目', est,
        mode === 'end' ? '下完了，系統自動算輸贏' : who + '領先很多，系統判斷結束');
    }).catch(function () { /* cancelled */ });
  }

  function humanPass() {
    if (!humansTurn()) return;
    if (!canPass()) { S.overlay = null; toast('這個規則不能跳過喔'); return; }
    S.overlay = null;
    applyMove(PASS);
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
          endWith(true, '電腦認輸了', null);
          return;
        }
        if (S.game.board.isOver()) finish(); else if (d.type === 'play') autoJudge(function () {});
      }, wait);
    }).catch(function () { /* cancelled */ });
  }

  function finish() {
    S.thinking = true;
    var game = S.game, snap = game.board.copy();
    ai.score(snap, 400).then(function (est) {
      if (S.game !== game) return;
      S.thinking = false;
      var margin = Math.abs(est.score), win = est.winner === S.game.human;
      endWith(win, (est.winner === BLACK ? '黑棋' : '白棋') + '贏 ' + margin + ' 目', est, '雙方都跳過，開始算輸贏');
    }).catch(function () { /* cancelled */ });
  }

  function endWith(humanWon, detail, est, reason) {
    S.result = { title: humanWon ? '你贏了！' : '電腦贏了', detail: detail, est: est, won: humanWon, reason: reason || '' };
    S.resultT0 = now();
    S.overlay = resultList();
    saveGame();
    if (humanWon) Sound.win(); else Sound.lose();
  }

  function resign() {
    if (S.result) return;
    ai.cancel(); S.thinking = false;
    endWith(false, '你認輸了', null);
  }

  function undo() {
    ai.cancel();
    S.thinking = false; S.result = null; S.hint = null; S.overlay = null;
    var g = S.game, moves = g.moves;
    if (!moves.length) return;
    do { moves.pop(); } while (moves.length && replay(g.size, moves, g.rules.handicap).toMove !== g.human);
    g.board = replay(g.size, moves, g.rules.handicap);
    S.drops = []; S.ripples = []; S.flyers = [];
    saveGame();
    toast('退回一步了');
    if (g.board.toMove !== g.human) runAi(false);
  }

  function requestHint() {
    S.overlay = null;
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
      items.push({ label: '開始下棋', primary: true, sub: '跟電腦下一盤圍棋', ok: function () { Sound.select(); buildMainMenu('play'); } });
      items.push({ label: '教學關卡', primary: true, sub: '一關一關學死活題', ok: openChapters });
      items.push({ label: '畫面和聲音', ok: function () { S.overlay = avList(); } });
      mainMenu = new List(items, mainMenu ? Math.min(mainMenu.index, items.length - 1) : 0);
      mainMenu.big = true;
      return;
    }
    if (saved) items.push({ label: '繼續上一盤', primary: true, ok: function () { transition(function () { enterGame(saved); }); } });
    items.push({ label: '開始新的一盤', primary: !saved, ok: function () { transition(newGame); } });
    items.push({
      label: '棋盤大小', value: function () { return settings.size + ' 路'; },
      change: function (d) { settings.size = SIZES[(SIZES.indexOf(settings.size) + d + SIZES.length) % SIZES.length]; saveSettings(); restartDemo(); },
    });
    items.push({
      label: '我的棋子', value: function () { return settings.human === BLACK ? '黑棋・先下' : '白棋・後下'; },
      change: function () { settings.human = Go.opponent(settings.human); saveSettings(); },
    });
    items.push({
      // Right = stronger (fewer kyu). International kyu ranks, 30 = beginner.
      label: '電腦棋力', value: function () { return Go.strength(settings.kyu).label; },
      change: function (d) { settings.kyu = Math.max(Go.MIN_KYU, Math.min(Go.MAX_KYU, settings.kyu - d)); saveSettings(); },
    });
    items.push({ label: '規則設定', ok: function () { S.overlay = rulesList(); } });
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
  function avList() {
    var l = new List([themeItem(), musicItem(), soundItem(), { label: '完成', primary: true, ok: function () { S.overlay = null; } }]);
    l.kind = 'av';
    return l;
  }
  function rulesList() {
    var r = settings.rules;
    var l = new List([
      {
        label: '可以跳過', value: function () { return r.allowPass ? '可以' : '不行'; },
        change: function () { r.allowPass = !r.allowPass; if (!r.allowPass && r.autoJudge === 'off') r.autoJudge = 'end'; saveSettings(); },
      },
      {
        label: '自動判斷輸贏', value: function () { return JUDGE_MODES.filter(function (m) { return m[0] === r.autoJudge; })[0][1]; },
        change: function (d) {
          var modes = JUDGE_MODES.filter(function (m) { return r.allowPass || m[0] !== 'off'; }).map(function (m) { return m[0]; });
          var i = modes.indexOf(r.autoJudge);
          r.autoJudge = modes[(i + d + modes.length) % modes.length];
          saveSettings();
        },
      },
      {
        label: '貼目', value: function () { return r.komi ? r.komi + ' 目' : '不貼目'; },
        change: function (d) { var i = KOMIS.indexOf(r.komi); r.komi = KOMIS[((i < 0 ? 0 : i) + d + KOMIS.length) % KOMIS.length]; saveSettings(); },
      },
      {
        label: '讓子', value: function () { return r.handicap ? '讓 ' + r.handicap + ' 子' : '不讓子'; },
        change: function (d) {
          var opts = [0, 2, 3, 4, 5].concat(settings.size >= 13 ? [6, 7, 8, 9] : []);
          var i = opts.indexOf(r.handicap);
          r.handicap = opts[((i < 0 ? 0 : i) + d + opts.length) % opts.length];
          r.komi = r.handicap ? 0.5 : 7.5;
          saveSettings();
        },
      },
      { label: '完成', primary: true, ok: function () { S.overlay = null; } },
    ]);
    l.kind = 'rules';
    return l;
  }
  function gameMenu() {
    var items = [{ label: '繼續下棋', primary: true, ok: function () { S.overlay = null; } }];
    if (canPass()) items.push({ label: S.game.rules.allowPass ? '跳過這一手' : '沒地方下，跳過', ok: humanPass });
    var l = new List(items.concat([
      { label: '退回一步', ok: undo },
      { label: '給我提示', ok: requestHint },
      themeItem(),
      musicItem(),
      soundItem(),
      { label: '認輸', ok: resign },
      { label: '回到主畫面', ok: toMenu },
    ]));
    l.kind = 'game';
    return l;
  }
  function resultList() {
    var l = new List([
      { label: '再下一盤', primary: true, ok: function () { transition(newGame); } },
      { label: '退回一步', ok: undo },
      { label: '回到主畫面', ok: toMenu },
    ]);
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

  // ------------------------------------------------------------ 死活題
  var TS = window.TSUMEGO || { chapters: [], problems: [] };
  var tsProgress = load('weiqi.tsumego', null) || { solved: {} };
  var TS_UNLOCK = 7, TS_COLS = 5;
  var GOALS = {
    capture: { text: '吃掉白棋！', color: WHITE, tip: '把有記號的白棋吃掉。', fail: '白棋跑掉了' },
    escape: { text: '救出黑棋！', color: BLACK, tip: '讓有記號的黑棋逃出來，有三口氣就安全了。', fail: '黑棋逃不掉了' },
    kill: { text: '殺死白棋！', color: WHITE, tip: '不要讓有記號的白棋做出兩個眼。', fail: '白棋活起來了' },
    live: { text: '讓黑棋活！', color: BLACK, tip: '幫有記號的黑棋做出兩個眼。', fail: '黑棋活不了了' },
  };
  function tsChapter(ch) { return TS.problems.filter(function (p) { return p.ch === ch + 1; }); }
  function tsSolvedCount(ch) { return tsChapter(ch).filter(function (p) { return tsProgress.solved[p.id]; }).length; }
  function tsUnlocked(ch) { return ch === 0 || tsSolvedCount(ch - 1) >= TS_UNLOCK; }
  function tsTotalSolved() { return TS.problems.filter(function (p) { return tsProgress.solved[p.id]; }).length; }
  function tsSpec(prob, left) {
    return { size: prob.size, stones: prob.stones.split('').map(Number), goal: prob.goal, target: prob.target, region: prob.region, left: left };
  }
  /** Splits text into lines no wider than maxW, preferably after punctuation. */
  function wrapText(c, text, maxW, F, opt) {
    var parts = text.match(/[^，。！？、；]+[，。！？、；]*/g) || [text], lines = [], cur = '';
    parts.forEach(function (seg) {
      if (ZH.measure(c, cur + seg, F, opt) <= maxW) { cur += seg; return; }
      if (cur) { lines.push(cur); cur = ''; }
      while (ZH.measure(c, seg, F, opt) > maxW) {
        var k = seg.length - 1;
        while (k > 1 && ZH.measure(c, seg.slice(0, k), F, opt) > maxW) k--;
        lines.push(seg.slice(0, k)); seg = seg.slice(k);
      }
      cur = seg;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function openChapters() {
    transition(function () {
      ai.cancel(); S.game = null; S.overlay = null; S.toast = null;
      var ch = 0;
      while (ch < TS.chapters.length - 1 && tsUnlocked(ch + 1) && tsSolvedCount(ch) === tsChapter(ch).length) ch++;
      if (!S.tsSel) S.tsSel = { ch: ch, lv: 0 };
      S.screen = 'tsChapters'; S.tsT0 = now();
    });
  }
  function openLevels(ch, lv) {
    transition(function () {
      ai.cancel(); S.game = null; S.overlay = null; S.toast = null;
      if (lv === undefined) {
        var probs = tsChapter(ch);
        lv = 0;
        while (lv < probs.length - 1 && tsProgress.solved[probs[lv].id]) lv++;
      }
      S.tsSel = { ch: ch, lv: lv };
      S.screen = 'tsLevels'; S.tsT0 = now();
    });
  }
  function startPuzzle(ch, lv) {
    ai.cancel();
    var prob = tsChapter(ch)[lv], b = new Go.Board(prob.size);
    for (var p = 0; p < b.area; p++) { var col = +prob.stones[p]; if (col) b.setup(p, col); }
    b.setToMove(BLACK);
    S.tsSel = { ch: ch, lv: lv };
    S.game = { size: prob.size, human: BLACK, kyu: TS.chapters[ch].kyu, rules: DEFAULT_RULES, moves: [], board: b,
      ts: { prob: prob, ch: ch, lv: lv, left: prob.moves || null, state: 'play', t0: now() } };
    var mid = b.point((prob.size / 2) | 0, (prob.size / 2) | 0);
    S.cursor = b.cells[mid] === EMPTY ? mid : prob.target;
    var geo = gameGeom();
    S.cursorX = geo.px(S.cursor); S.cursorY = geo.py(S.cursor);
    S.thinking = false; S.hint = null; S.blackProb = null; S.result = null; S.overlay = null; S.toast = null;
    S.drops = []; S.ripples = []; S.flyers = []; S.pops = {}; S.burst = null;
    S.screen = 'game';
  }
  function tsRetry() { var ts = S.game.ts; startPuzzle(ts.ch, ts.lv); }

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
  function tsEnd(won) {
    var g = S.game, ts = g.ts, wasUnlocked = tsUnlocked(ts.ch + 1);
    ts.state = won ? 'won' : 'lost';
    S.resultT0 = now();
    if (won) {
      tsProgress.solved[ts.prob.id] = 1;
      store('weiqi.tsumego', tsProgress);
      ts.newChapter = !wasUnlocked && ts.ch + 1 < TS.chapters.length && tsUnlocked(ts.ch + 1);
      var pieces = [];
      for (var i = 0; i < 70; i++) {
        var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = 900 + Math.random() * 1300;
        pieces.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
          s: 14 + Math.random() * 18, color: ['#ffd23f', '#ff6b6b', '#4ecdc4', '#ffffff', '#a78bfa'][i % 5] });
      }
      S.burst = { t0: now(), pieces: pieces };
      Sound.win();
      S.overlay = tsWinList();
    } else {
      Sound.lose();
      S.overlay = tsFailList();
    }
  }
  function tsNext() {
    var ts = S.game.ts, n = tsChapter(ts.ch).length;
    if (ts.lv + 1 < n) transition(function () { startPuzzle(ts.ch, ts.lv + 1); });
    else if (ts.ch + 1 < TS.chapters.length && tsUnlocked(ts.ch + 1)) openLevels(ts.ch + 1, 0);
    else openLevels(ts.ch, ts.lv);
  }
  function tsWinList() {
    var ts = S.game.ts, last = ts.lv + 1 >= tsChapter(ts.ch).length;
    var nextLabel = !last ? '下一關' : ts.ch + 1 < TS.chapters.length && tsUnlocked(ts.ch + 1) ? '下一章' : '回到選關';
    var items = [{ label: nextLabel, primary: true, ok: tsNext }, { label: '再玩一次', ok: function () { transition(tsRetry); } }];
    if (nextLabel !== '回到選關') items.push({ label: '回到選關', ok: function () { openLevels(ts.ch, ts.lv); } });
    var l = new List(items);
    l.kind = 'tsWin'; l.side = true;
    return l;
  }
  function tsFailList() {
    var ts = S.game.ts;
    var l = new List([
      { label: '再試一次', primary: true, ok: function () { transition(tsRetry); } },
      { label: '給我提示', ok: function () { tsRetry(); tsHint(); } },
      { label: '回到選關', ok: function () { openLevels(ts.ch, ts.lv); } },
    ]);
    l.kind = 'tsFail'; l.side = true;
    return l;
  }
  function tsMenu() {
    var ts = S.game.ts;
    var l = new List([
      { label: '繼續', primary: true, ok: function () { S.overlay = null; } },
      { label: '再試一次', ok: function () { S.overlay = null; tsRetry(); } },
      { label: '給我提示', ok: tsHint },
      musicItem(),
      soundItem(),
      { label: '回到選關', ok: function () { openLevels(ts.ch, ts.lv); } },
      { label: '回到主畫面', ok: toMenu },
    ]);
    l.kind = 'game';
    return l;
  }

  // Grid of 5 x 2 cards used by both selection screens.
  // Levels: 5 x 2 tiles. Chapters: 4 columns of wide cards.
  var LEVEL_GRID = { x: 190, y: 560, cols: 5, cw: 640, ch: 600, gx: 65, gy: 70 };
  var CHAPTER_GRID = { x: 190, y: 560, cols: 4, cw: 815, ch: 300, gx: 66, gy: 46 };
  function gridRect(i, G) {
    G = G || LEVEL_GRID;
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
    if (!focusBox) focusBox = { x: rc.x, y: rc.y };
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
    var t = theme(), intro = ease.outCubic(prog(S.tsT0, 600));
    c.save(); c.globalAlpha = intro;
    var w = ZH.draw(c, title, 190, 250 - (1 - intro) * 50, 150, t.text, { weight: '900', serif: true });
    if (sub) ZH.draw(c, sub, 190 + w + 90, 270, 70, t.sub, { weight: '500' });
    c.fillStyle = t.accent; c.fillRect(196, 380, 260 * intro, 9);
    c.restore();
  }

  function drawChapters(c) {
    var t = theme(), sel = S.tsSel.ch;
    drawTsTitle(c, '教學關卡', '答對 ' + tsTotalSolved() + ' / ' + TS.problems.length + ' 題');
    ZH.draw(c, '每一章答對 ' + TS_UNLOCK + ' 題，就能打開下一章！', 196, 470, 62, t.sub, { weight: '500' });
    drawFocus(c, gridRect(sel, CHAPTER_GRID));
    TS.chapters.forEach(function (chap, i) {
      var rc = gridRect(i, CHAPTER_GRID), open = tsUnlocked(i), solved = tsSolvedCount(i), total = tsChapter(i).length;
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
      ZH.draw(c, chap.title, tx, rc.y + 78, 62, t.text, { weight: 'bold' });
      ZH.draw(c, '約 ' + chap.kyu + ' 級', tx, rc.y + 168, 48, t.sub, { weight: '500' });
      drawDots(c, tx + 14 + (total - 1) * 12 * 2.9 / 2, rc.y + 246, total, function (k) { return k < solved; }, 12);
      if (open && solved === total) drawCheck(c, rc.x + rc.w - 56, rc.y + 56, 32, t.accent);
      c.restore();
    });
    drawToast(c, W / 2, 1960, 'center');
    drawKeyGuide(c, 210, 2040, [['arrows', '選擇'], ['OK', '開始'], ['返回', '回到主畫面']]);
  }

  function drawMiniBoard(c, prob, x, y, s) {
    var t = theme(), n = prob.size, m = s * 0.07, cell = (s - 2 * m) / (n - 1), i;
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
  }

  function drawLevels(c) {
    var t = theme(), ch = S.tsSel.ch, chap = TS.chapters[ch], probs = tsChapter(ch), sel = S.tsSel.lv;
    drawTsTitle(c, '第 ' + (ch + 1) + ' 章　' + chap.title, '答對 ' + tsSolvedCount(ch) + ' / ' + probs.length + ' 題');
    ZH.draw(c, chap.intro, 196, 470, 62, t.sub, { weight: '500' });
    drawFocus(c, gridRect(sel));
    probs.forEach(function (prob, i) {
      var rc = gridRect(i), done = tsProgress.solved[prob.id], cx = rc.x + rc.w / 2;
      c.save();
      drawCardBg(c, rc, i === sel, i);
      var bs = 420;
      drawMiniBoard(c, prob, cx - bs / 2, rc.y + 40, bs);
      var lw = ZH.measure(c, '第 ' + (i + 1) + ' 關', 68, { weight: 'bold' });
      ZH.draw(c, '第 ' + (i + 1) + ' 關', cx - (done ? 40 : 0), rc.y + 530, 68, i === sel ? t.text : t.sub, { weight: 'bold', align: 'center' });
      if (done) drawCheck(c, cx - 40 + lw / 2 + 60, rc.y + 528, 32, t.accent);
      c.restore();
    });
    drawKeyGuide(c, 210, 2040, [['arrows', '選擇'], ['OK', '開始'], ['返回', '選章節']]);
  }

  function tsGridKey(k) {
    if (S.screen === 'tsChapters') {
      if (k === 'back') { Sound.back(); toMenu(); return; }
      if (k === 'ok') {
        var ch = S.tsSel.ch;
        if (tsUnlocked(ch)) { Sound.select(); openLevels(ch); } else { Sound.illegal(); toast('先在第 ' + ch + ' 章答對 ' + TS_UNLOCK + ' 題，才能玩這一章'); }
        return;
      }
      S.tsSel.ch = gridKey(k, S.tsSel.ch, TS.chapters.length, CHAPTER_GRID.cols);
    } else {
      if (k === 'back') { Sound.back(); transition(function () { S.screen = 'tsChapters'; S.tsT0 = now(); }); return; }
      if (k === 'ok') { Sound.select(); var sel = S.tsSel; transition(function () { startPuzzle(sel.ch, sel.lv); }); return; }
      S.tsSel.lv = gridKey(k, S.tsSel.lv, tsChapter(S.tsSel.ch).length, LEVEL_GRID.cols);
    }
  }

  /** Pulsing rings around the stones the problem is about. */
  function drawTargetMarks(c, g) {
    var ts = S.game.ts, b = S.game.board, t = theme(), tm = now(), color = +ts.prob.stones[ts.prob.target];
    if (b.cells[ts.prob.target] !== color) return;
    var r = g.cell * 0.48, pulse = 0.5 + 0.5 * Math.sin(tm / 260);
    c.save();
    c.strokeStyle = t.accent; c.lineWidth = r * 0.12;
    c.shadowColor = t.accent; c.shadowBlur = 20 + 20 * pulse;
    c.globalAlpha = 0.55 + 0.45 * pulse;
    b.groupOf(ts.prob.target).forEach(function (p) {
      c.beginPath(); c.arc(g.px(p), g.py(p), r * (1.08 + 0.06 * pulse), 0, 6.28); c.stroke();
    });
    c.restore();
  }

  function drawTsPanel(c) {
    var t = theme(), g = S.game, ts = g.ts, tm = now(), X = PANEL_X + 10, chap = TS.chapters[ts.ch], goal = GOALS[ts.prob.goal];
    ZH.draw(c, '第 ' + (ts.ch + 1) + ' 章　' + chap.title, X, 215, 64, t.sub, { weight: '500' });
    var rc = cardRect(), pulse = 0.5 + 0.5 * Math.sin(tm / 400);
    c.save();
    c.shadowColor = t.accent; c.shadowBlur = 30 + 30 * pulse;
    rrect(c, rc.x, rc.y, rc.w, rc.h, 54); c.fillStyle = t.panelHi; c.fill();
    c.shadowBlur = 0; c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.5 + 0.5 * pulse); c.stroke();
    c.restore();
    var popK = S.pops[BLACK] ? prog(S.pops[BLACK], 450) : 1, iconS = popK < 1 ? 1 + 0.25 * Math.sin(Math.PI * popK) : 1;
    drawStone(c, goal.color, rc.x + 170, rc.y + rc.h / 2, 96 * iconS, 1, 0);
    c.save(); c.strokeStyle = t.accent; c.lineWidth = 10; c.globalAlpha = 0.55 + 0.45 * pulse;
    c.beginPath(); c.arc(rc.x + 170, rc.y + rc.h / 2, 120 + 6 * pulse, 0, 6.28); c.stroke(); c.restore();
    ZH.draw(c, goal.text, rc.x + 340, rc.y + 135, 120, t.text, { weight: 'bold' });
    var lw = ZH.draw(c, '第 ' + (ts.lv + 1) + ' 關', rc.x + 340, rc.y + 280, 72, t.accent, { weight: 'bold' });
    ZH.draw(c, '約 ' + chap.kyu + ' 級', rc.x + 340 + lw + 60, rc.y + 280, 60, t.sub, { weight: '500' });

    // What to do (bright), then the chapter's explanation (dim), with room between lines.
    var y = 810, LH = 128, F = 64;
    wrapText(c, goal.tip, PANEL_W - 40, F, { weight: 'bold' }).slice(0, 2).forEach(function (ln) { ZH.draw(c, ln, X, y, F, t.text, { weight: 'bold' }); y += LH; });
    y += 30;
    wrapText(c, chap.intro, PANEL_W - 40, 58, { weight: '500' }).slice(0, 3).forEach(function (ln) { ZH.draw(c, ln, X, y, 58, t.sub, { weight: '500' }); y += 118; });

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
    var probs = tsChapter(ts.ch);
    drawDots(c, X + 30 + (probs.length - 1) * 16 * 2.9 / 2, 1590, probs.length, function (k) { return tsProgress.solved[probs[k].id]; }, 16, ts.lv);
    drawToast(c, X, 1735, 'left');
    drawKeyGuide(c, X, 1930, [['arrows', '移動'], ['OK', '下棋'], ['返回', '選單']]);
  }

  function drawTsResult(c, l, k) {
    var t = theme(), ts = S.game.ts, won = l.kind === 'tsWin';
    var x = PANEL_X - 20 + (1 - k) * 600, y = 150, w = PANEL_W + 40, h = 1860, cx = x + w / 2;
    c.save();
    c.globalAlpha = k;
    rrect(c, x, y, w, h, 64); c.fillStyle = t.bg[1]; c.fill();
    c.lineWidth = 7; c.strokeStyle = hexToRgba(t.accent, 0.6); c.stroke();
    var tk = ease.outBack(prog(S.resultT0, 600, 150)), tm = now();
    if (won) {
      // Rays turning slowly behind the title.
      c.save(); c.translate(cx, y + 300); c.rotate(tm / 3000);
      for (var i = 0; i < 12; i++) {
        c.rotate(Math.PI / 6);
        c.beginPath(); c.moveTo(0, 0); c.lineTo(-60 * tk, -520 * tk); c.lineTo(60 * tk, -520 * tk); c.closePath();
        c.fillStyle = hexToRgba(t.accent, 0.08); c.fill();
      }
      c.restore();
    }
    c.save(); c.translate(cx, y + 300); c.scale(tk, tk);
    ZH.draw(c, won ? '答對了！' : '再想想看', 0, 0, 180, won ? t.accent : t.text, { weight: '900', serif: true, align: 'center' });
    c.restore();
    var probs = tsChapter(ts.ch);
    if (won) {
      ZH.draw(c, '第 ' + (ts.ch + 1) + ' 章　第 ' + (ts.lv + 1) + ' 關', cx, y + 540, 80, t.text, { weight: 'bold', align: 'center' });
      ZH.draw(c, '這一章答對 ' + tsSolvedCount(ts.ch) + ' / ' + probs.length + ' 題', cx, y + 670, 60, t.sub, { weight: '500', align: 'center' });
      if (ts.seki) ZH.draw(c, '這是雙活，黑棋和白棋都活了！', cx, y + 780, 60, t.accent, { weight: 'bold', align: 'center' });
      if (ts.newChapter) {
        var nk = ease.outBack(prog(S.resultT0, 600, 900));
        c.save(); c.translate(cx, y + (ts.seki ? 870 : 820)); c.scale(nk, nk);
        ZH.draw(c, '第 ' + (ts.ch + 2) + ' 章打開了！', 0, 0, 76, t.accent, { weight: 'bold', align: 'center' });
        c.restore();
      }
    } else {
      ZH.draw(c, GOALS[ts.prob.goal].fail, cx, y + 540, 90, t.text, { weight: 'bold', align: 'center' });
      ZH.draw(c, '沒關係，再試一次！', cx, y + 680, 64, t.sub, { weight: '500', align: 'center' });
    }
    drawDots(c, cx, y + 940, probs.length, function (q) { return tsProgress.solved[probs[q].id]; }, 16, ts.lv);
    c.restore();
    l.draw(c, x + 130, y + 1080, w - 260, 170, 34, { center: true, fontSize: 76 });
    // Confetti.
    if (won && S.burst) {
      var age = (tm - S.burst.t0) / 1000;
      if (age > 3) { S.burst = null; return; }
      c.save();
      S.burst.pieces.forEach(function (p) {
        var px = cx + p.vx * age, py = y + 300 + p.vy * age + 1400 * age * age;
        c.save(); c.translate(px, py); c.rotate(p.rot + p.vr * age);
        c.globalAlpha = clamp(3 - age, 0, 1); c.fillStyle = p.color; c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        c.restore();
      });
      c.restore();
    }
  }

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
    if (game.ts) drawTargetMarks(c, g);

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
    if (!S.result && !(game.ts && game.ts.state !== 'play')) {
      S.cursorX = lerp(S.cursorX, g.px(S.cursor), 0.35);
      S.cursorY = lerp(S.cursorY, g.py(S.cursor), 0.35);
      var sk = prog(S.shake, 320), shakeX = sk < 1 ? Math.sin(sk * 40) * 26 * (1 - sk) : 0;
      var cx2 = S.cursorX + shakeX, cy2 = S.cursorY;
      var legal = b.isLegal(S.cursor), my = humansTurn();
      if (my && legal) drawStone(c, game.human, cx2, cy2, r, 0.42 + 0.1 * Math.sin(tm / 300), 0);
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

    if (!(S.overlay && S.overlay.side)) { if (game.ts) drawTsPanel(c); else drawPanel(c); }
  }

  function cardRect(color) {
    if (S.game && S.game.ts) return { x: PANEL_X, y: 300, w: PANEL_W, h: 400 };
    return { x: PANEL_X, y: color === BLACK ? 320 : 620, w: PANEL_W, h: 270 };
  }

  function drawPanel(c) {
    var t = theme(), game = S.game, b = game.board, tm = now(), X = PANEL_X + 10;
    ZH.draw(c, game.size + ' 路　電腦 ' + difficulty().label, X, 215, 64, t.sub, { weight: '500' });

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
      ZH.draw(c, human ? '你' : '電腦', rc.x + 300 + nw + 70, rc.y + 100, 100, human ? t.accent : t.text, { weight: 'bold' });
      var caps = color === BLACK ? b.capB : b.capW;
      ZH.draw(c, '吃掉 ' + caps + ' 顆', rc.x + 300, rc.y + 210, 66, t.sub, { weight: '500' });
      if (active) {
        c.fillStyle = t.accent; c.beginPath(); c.arc(rc.x + rc.w - 90, rc.y + rc.h / 2, 24 + 6 * Math.sin(tm / 250), 0, 6.28); c.fill();
      }
    });

    // Status line.
    var status = S.result ? '下完了'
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

    // Balance bar: black vs white chances (from the computer's search).
    if (S.blackProb !== null) {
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

    ZH.draw(c, '第 ' + b.moveCount + ' 手', X, 1470, 68, t.sub, { weight: '500' });
    var rl = game.rules, rtext = (rl.komi ? '貼目 ' + rl.komi : '不貼目') + (rl.handicap ? '　讓 ' + rl.handicap + ' 子' : '') + (rl.allowPass ? '' : '　不能跳過');
    ZH.draw(c, rtext, X, 1570, 56, hexToRgba(t.sub, 0.85), { weight: '500' });

    drawToast(c, X, 1740, 'left');

    drawKeyGuide(c, X, 1930, [['arrows', '移動'], ['OK', '下棋'], ['返回', '選單']]);
  }

  function drawKeyGuide(c, x, y, pairs) {
    var t = theme(), F = 60;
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
      x += kw + 26 + lw + 70;
    });
  }

  function drawToast(c, x, y, align) {
    if (!S.toast) return;
    var t = theme(), age = now() - S.toast.t0;
    if (age > 3600) { S.toast = null; return; }
    var a = age < 250 ? age / 250 : age > 3200 ? (3600 - age) / 400 : 1, F = 70;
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
    var t = theme(), tm = now();
    var intro = ease.outCubic(prog(menuT0, 700));
    c.save();
    c.globalAlpha = intro;
    var main = menuPage === 'main';
    ZH.draw(c, main ? '圍棋' : '開始下棋', 190, 300 - (1 - intro) * 60, main ? 230 : 180, t.text, { weight: '900', serif: true });
    ZH.draw(c, main ? '拿遙控器，跟電腦下圍棋' : '選好設定，就可以開始了', 210, 500, 70, t.sub, { weight: '500' });
    c.fillStyle = t.accent; c.fillRect(214, 580, 300 * intro, 9);
    c.restore();
    if (main) {
      mainMenu.draw(c, 200, 720, 1640, 300, 50, { fontSize: 110 });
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
    if (tm > 2100 && !S.fade) transition(function () { S.screen = 'menu'; menuT0 = now(); buildMainMenu('main'); });
  }

  function drawOverlay(c) {
    var t = theme(), l = S.overlay, k = ease.outCubic(prog(l.t0, 350));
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
    var n = l.items.length, itemH = 150, gap = 18;
    var cw2 = l.kind === 'rules' ? 2100 : l.kind === 'av' ? 1700 : 1500, chh = 300 + n * (itemH + gap), cx = (W - cw2) / 2, cy = (H - chh) / 2 + (1 - k) * 120;
    c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 80;
    rrect(c, cx, cy, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = hexToRgba(t.accent, 0.5); c.stroke();
    ZH.draw(c, l.kind === 'exit' ? '要離開遊戲嗎？' : l.kind === 'rules' ? '規則設定' : l.kind === 'av' ? '畫面和聲音' : '選單', W / 2, cy + 150, 100, t.text, { weight: 'bold', serif: true, align: 'center' });
    c.restore();
    c.save(); c.globalAlpha = k;
    l.draw(c, cx + 100, cy + 250, cw2 - 200, itemH, gap, { center: l.kind !== 'rules' && !l.items.some(function (i) { return i.value; }), fontSize: 68 });
    c.restore();
  }

  // ------------------------------------------------------------- frame
  var lastFrame = now();
  function frame() {
    requestAnimationFrame(frame);
    var tm = now(), dt = Math.min(0.1, (tm - lastFrame) / 1000);
    lastFrame = tm;
    resize();
    ensureSprites();
    ensureBackground();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(scale, 0, 0, scale, offX, offY);
    updateParticles(dt);
    drawParticles(ctx);
    if (S.screen === 'splash') drawSplash(ctx);
    else if (S.screen === 'menu') drawMenu(ctx);
    else if (S.screen === 'game') drawGame(ctx);
    else if (S.screen === 'tsChapters') drawChapters(ctx);
    else if (S.screen === 'tsLevels') drawLevels(ctx);
    if (S.overlay) drawOverlay(ctx);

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
    if (S.overlay) {
      if (k === 'back') {
        if (S.overlay.kind === 'result') toMenu();
        else if (S.overlay.kind === 'tsWin' || S.overlay.kind === 'tsFail') openLevels(S.game.ts.ch, S.game.ts.lv);
        else { S.overlay = null; Sound.back(); }
        return;
      }
      S.overlay.key(k);
      return;
    }
    if (S.screen === 'menu') {
      if (k === 'back') {
        if (menuPage === 'play') { Sound.back(); buildMainMenu('main'); } else { S.overlay = exitList(); Sound.back(); }
        return;
      }
      mainMenu.key(k);
      return;
    }
    if (S.screen === 'tsChapters' || S.screen === 'tsLevels') { tsGridKey(k); return; }
    if (S.screen === 'game') {
      var g = S.game.board, n = g.size, x = g.x(S.cursor), y = g.y(S.cursor);
      switch (k) {
        case 'up': if (y > 0) { S.cursor -= n; Sound.tick(); } break;
        case 'down': if (y < n - 1) { S.cursor += n; Sound.tick(); } break;
        case 'left': if (x > 0) { S.cursor -= 1; Sound.tick(); } break;
        case 'right': if (x < n - 1) { S.cursor += 1; Sound.tick(); } break;
        case 'ok': place(); break;
        case 'back': case 'menu': S.overlay = S.game.ts ? tsMenu() : gameMenu(); Sound.select(); break;
      }
    }
  }

  var KEYMAP = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 23: 'ok', 66: 'ok', 32: 'ok', 27: 'back', 8: 'back', 4: 'back', 82: 'menu', 93: 'menu' };
  window.addEventListener('keydown', function (e) {
    var k = KEYMAP[e.keyCode];
    if (!k) return;
    e.preventDefault();
    onKey(k);
  });

  // ------------------------------------------------------- hot update
  function maybeApplyUpdate() {
    // Apply silently: only while idle on the main menu (state is saved, so nothing is lost).
    if (!S.pendingUpdate || S.screen !== 'menu' || S.overlay || S.fade) return;
    if (now() - S.lastInput < 4000) return;
    S.pendingUpdate = false;
    try { sessionStorage.setItem('weiqi.skipSplash', '1'); } catch (e) { /* ignore */ }
    // The shell picks the newest bundle when it reloads the page.
    if (Native && Native.reload) Native.reload(); else location.reload();
  }

  // Called by the native shell.
  window.WeiqiApp = {
    onBack: function () { onKey('back'); return true; },
    onPause: function () { Music.pause(); },
    onResume: function () { Music.resume(); },
    onUpdateReady: function () { S.pendingUpdate = true; },
    isInGame: function () { return S.screen === 'game' && !S.result && !S.game.ts; },
  };

  // -------------------------------------------------------------- boot
  function boot() {
    canvas = document.getElementById('c');
    ctx = canvas.getContext('2d');
    resize();
    ensureSprites();
    resetParticles();
    restartDemo();
    var skip = false;
    try { skip = sessionStorage.getItem('weiqi.skipSplash') === '1'; sessionStorage.removeItem('weiqi.skipSplash'); } catch (e) { /* ignore */ }
    if (skip || /nosplash/.test(location.search)) { S.screen = 'menu'; buildMainMenu(/page=play/.test(location.search) ? 'play' : 'main'); menuT0 = now(); }
    // Testing hooks (?demo=game shows a game in progress).
    var m = /demo=(\w+)/.exec(location.search);
    var tsm = /ts=(\w+)(?:-(\d+)-(\d+))?/.exec(location.search);
    if (tsm) {
      if (/all/.test(location.search)) TS.problems.forEach(function (p, i) { if (i % 3) tsProgress.solved[p.id] = 1; });
      var tch = +(tsm[2] || 1) - 1, tlv = +(tsm[3] || 1) - 1;
      S.tsSel = { ch: tch, lv: tlv }; S.tsT0 = now();
      if (tsm[1] === 'chapters') S.screen = 'tsChapters';
      else if (tsm[1] === 'levels') S.screen = 'tsLevels';
      else {
        startPuzzle(tch, tlv);
        if (tsm[1] === 'win') tsEnd(true);
        if (tsm[1] === 'fail') tsEnd(false);
      }
    }
    if (m) {
      var moves = [], b = new Go.Board(13), seq = [[9, 3], [3, 9], [9, 9], [3, 3], [9, 6], [6, 9], [2, 5], [4, 2], [10, 7], [7, 3], [3, 7], [5, 9], [8, 10], [10, 10], [6, 6], [2, 2], [10, 4], [5, 4], [4, 4], [3, 4]];
      seq.forEach(function (s) { var p = b.point(s[0], s[1]); if (b.play(p)) moves.push(p); });
      enterGame({ size: 13, human: BLACK, kyu: 25, rules: DEFAULT_RULES, moves: moves });
      if (m[1] === 'rules') { S.screen = 'menu'; buildMainMenu('play'); S.overlay = rulesList(); }
      S.blackProb = 0.58; S.blackProbShown = 0.58;
      if (m[1] === 'menu') S.overlay = gameMenu();
      if (m[1] === 'result') {
        ai.score(S.game.board, 200).then(function (est) { endWith(true, '黑棋贏 ' + Math.abs(est.score) + ' 目', est, '下完了，系統自動算輸贏'); });
      }
    }
    requestAnimationFrame(frame);
    // Tell the shell this bundle started fine (otherwise it rolls back).
    requestAnimationFrame(function () { requestAnimationFrame(function () { nativeCall('bootOk'); }); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
