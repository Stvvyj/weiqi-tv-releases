/* Free-play Go whiteboard / sandbox (自由擺棋 / 客廳圍棋白板). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK, WHITE = Go.WHITE, EMPTY = Go.EMPTY, PASS = Go.PASS;
  var SIZES = [9, 13, 19];
  var MODES = [
    ['alt', '輪流下'],
    ['black', '只放黑棋'],
    ['white', '只放白棋'],
    ['erase', '擦掉棋子'],
  ];

  function modeLabel(m) {
    for (var i = 0; i < MODES.length; i++) if (MODES[i][0] === m) return MODES[i][1];
    return '輪流下';
  }

  function boardToString(b) {
    var s = '';
    for (var p = 0; p < b.area; p++) s += String(b.cells[p]);
    return s;
  }

  function openSandbox(size) {
    var sz = SIZES.indexOf(size) >= 0 ? size : (WQ.settings.size || 9);
    WQ.transition(function () {
      WQ.clearPlay();
      var b = new Go.Board(sz);
      var mid = b.point((sz / 2) | 0, (sz / 2) | 0);
      WQ.S.sandbox = {
        size: sz,
        board: b,
        mode: 'alt',
        cursor: mid,
        cursorX: 0,
        cursorY: 0,
        hint: null,
        est: null,
        thinking: false,
        drops: [],
        ripples: [],
        t0: WQ.now(),
      };
      WQ.S.screen = 'sandbox';
      var geo = WQ.gameGeom();
      WQ.S.sandbox.cursorX = geo.px(mid);
      WQ.S.sandbox.cursorY = geo.py(mid);
    });
  }

  function sandboxSetSize(sz) {
    var sb = WQ.S.sandbox;
    if (!sb || SIZES.indexOf(sz) < 0) return;
    WQ.ai.cancel();
    var b = new Go.Board(sz);
    var mid = b.point((sz / 2) | 0, (sz / 2) | 0);
    sb.size = sz; sb.board = b; sb.cursor = mid;
    sb.hint = null; sb.est = null; sb.thinking = false;
    sb.drops = []; sb.ripples = [];
    var geo = WQ.gameGeom();
    sb.cursorX = geo.px(mid); sb.cursorY = geo.py(mid);
    WQ.toast('換成 ' + sz + ' 路棋盤');
  }

  function sandboxClear() {
    var sb = WQ.S.sandbox;
    if (!sb) return;
    WQ.ai.cancel();
    sb.board = new Go.Board(sb.size);
    sb.hint = null; sb.est = null; sb.thinking = false;
    sb.drops = []; sb.ripples = [];
    Sound.back();
    WQ.toast('棋盤清空了');
  }

  function sandboxSetMode(m) {
    var sb = WQ.S.sandbox;
    if (!sb) return;
    sb.mode = m;
    if (m !== 'alt') {
      sb.board.ko = -1;
      sb.board.passes = 0;
    }
    Sound.tick(0, 0.06);
  }

  function sandboxAct(p) {
    var sb = WQ.S.sandbox;
    if (!sb) return;
    var b = sb.board, tm = WQ.now();
    WQ.ai.cancel();
    sb.thinking = false;
    sb.hint = null;
    sb.est = null;

    if (sb.mode === 'alt') {
      if (!b.isLegal(p)) {
        WQ.S.shake = tm;
        Sound.illegal();
        WQ.toast(b.cells[p] !== EMPTY ? '這裡已經有棋子了' : p === b.ko ? '打劫！要先下別的地方' : '這裡不能下喔');
        return;
      }
      b.play(p, true);
      sb.drops.push({ p: p, t0: tm });
      sb.ripples.push({ p: p, t0: tm + 180 });
      Sound.stone(0.2);
      if (b.lastCaptured && b.lastCaptured.length) Sound.capture(b.lastCaptured.length);
      return;
    }

    if (sb.mode === 'erase') {
      if (b.cells[p] !== EMPTY) {
        b.cells[p] = EMPTY;
        b.ko = -1; b.lastMove = PASS; b.passes = 0;
        Sound.tick(0, 0.08);
      } else {
        Sound.tick(0, 0.03);
      }
      return;
    }

    var col = sb.mode === 'black' ? BLACK : WHITE;
    if (b.cells[p] === col) {
      b.cells[p] = EMPTY;
      b.ko = -1; b.lastMove = PASS; b.passes = 0;
      Sound.tick(0, 0.08);
    } else {
      b.setup(p, col);
      b.ko = -1; b.lastMove = PASS; b.passes = 0;
      sb.drops.push({ p: p, t0: tm });
      Sound.stone(0.15);
    }
  }

  function sandboxAskHint() {
    var sb = WQ.S.sandbox;
    if (!sb || sb.thinking) return;
    WQ.S.overlay = null;
    sb.thinking = true;
    sb.est = null;
    var snap = sb.board.copy();
    WQ.ai.komi = WQ.settings.rules.komi !== undefined ? WQ.settings.rules.komi : 7.5;
    WQ.ai.hint(snap).then(function (p) {
      if (WQ.S.sandbox !== sb) return;
      sb.thinking = false;
      if (p === PASS || p === undefined) { WQ.toast('電腦建議跳過這一手'); return; }
      sb.hint = { p: p, t0: WQ.now() };
      sb.cursor = p;
      WQ.toast('電腦建議下在這裡');
    }).catch(function () { if (WQ.S.sandbox === sb) sb.thinking = false; });
  }

  function sandboxScore() {
    var sb = WQ.S.sandbox;
    if (!sb || sb.thinking) return;
    WQ.S.overlay = null;
    sb.thinking = true;
    sb.hint = null;
    var snap = sb.board.copy();
    WQ.ai.komi = WQ.settings.rules.komi !== undefined ? WQ.settings.rules.komi : 7.5;
    WQ.ai.score(snap, 260).then(function (est) {
      if (WQ.S.sandbox !== sb) return;
      sb.thinking = false;
      sb.est = est;
      var who = est.winner === BLACK ? '黑棋' : '白棋';
      WQ.toast('目前 ' + who + '領先約 ' + Math.abs(est.score) + ' 目');
    }).catch(function () { if (WQ.S.sandbox === sb) sb.thinking = false; });
  }

  function sandboxContinue(pvp) {
    var sb = WQ.S.sandbox;
    if (!sb) return;
    var b = sb.board;
    var r = WQ.settings.rules;
    var stones = boardToString(b);
    var toMove = b.toMove;
    WQ.S.overlay = null;
    WQ.transition(function () {
      WQ.S.sandbox = null;
      WQ.enterGame({
        size: sb.size,
        human: pvp ? BLACK : toMove,
        kyu: WQ.settings.kyu,
        rules: { allowPass: r.allowPass, autoJudge: r.autoJudge, komi: r.komi, handicap: 0, winMode: 'score', atariAssist: r.atariAssist },
        moves: [],
        pvp: !!pvp,
        setupStones: stones,
        setupToMove: toMove,
      });
    });
  }

  function sandboxMenu() {
    var sb = WQ.S.sandbox;
    var items = [
      { label: '繼續擺棋', primary: true, ok: function () { WQ.S.overlay = null; } },
      {
        label: '擺子模式',
        value: function () { return modeLabel(sb.mode); },
        change: function (d) {
          var ids = MODES.map(function (m) { return m[0]; });
          var i = ids.indexOf(sb.mode);
          sandboxSetMode(ids[(i + d + ids.length) % ids.length]);
        },
      },
      {
        label: '輪到誰下',
        value: function () { return sb.board.toMove === BLACK ? '黑棋先' : '白棋先'; },
        change: function () { sb.board.setToMove(Go.opponent(sb.board.toMove)); },
      },
      {
        label: '棋盤大小',
        value: function () { return sb.size + ' 路'; },
        change: function (d) {
          var i = SIZES.indexOf(sb.size);
          sandboxSetSize(SIZES[(i + d + SIZES.length) % SIZES.length]);
        },
      },
      { label: '問電腦建議', ok: sandboxAskHint },
      { label: '看目前領地', ok: sandboxScore },
      { label: '跟電腦繼續下', ok: function () { sandboxContinue(false); } },
      { label: '兩個人繼續下', ok: function () { sandboxContinue(true); } },
      { label: '清空棋盤', ok: function () { WQ.S.overlay = null; sandboxClear(); } },
      { label: '回到主畫面', ok: function () { WQ.S.sandbox = null; WQ.toMenu(); } },
    ];
    var l = new WQ.List(items);
    l.kind = 'sandboxMenu';
    l.title = '自由擺棋選單';
    return l;
  }

  function sandboxKey(k) {
    var sb = WQ.S.sandbox;
    if (!sb) return;
    if (k === 'back' || k === 'menu') { WQ.S.overlay = sandboxMenu(); Sound.select(); return; }
    var b = sb.board, n = b.size, x = b.x(sb.cursor), y = b.y(sb.cursor);
    if (k === 'up' && y > 0) { sb.cursor -= n; Sound.tick(); }
    else if (k === 'down' && y < n - 1) { sb.cursor += n; Sound.tick(); }
    else if (k === 'left' && x > 0) { sb.cursor -= 1; Sound.tick(); }
    else if (k === 'right' && x < n - 1) { sb.cursor += 1; Sound.tick(); }
    else if (k === 'ok') sandboxAct(sb.cursor);
  }

  function pointAt(g, p) {
    var n = g.n, col = Math.round((p.x - g.x - g.m) / g.cell), row = Math.round((p.y - g.y - g.m) / g.cell);
    if (col < 0 || row < 0 || col >= n || row >= n) return -1;
    var dx = p.x - g.px(row * n + col), dy = p.y - g.py(row * n + col);
    return dx * dx + dy * dy < g.cell * g.cell * 0.49 ? row * n + col : -1;
  }

  function drawSandbox(c) {
    var sb = WQ.S.sandbox;
    if (!sb) return;
    var t = WQ.theme(), b = sb.board, g = WQ.gameGeom(), tm = WQ.now(), r = g.cell * 0.48;

    // Optional territory squares from 看目前領地
    if (sb.est) {
      for (var p = 0; p < b.area; p++) {
        var o = sb.est.owner[p];
        if (o === EMPTY || (b.cells[p] === o && !sb.est.dead[p])) continue;
        var s = g.cell * 0.34;
        c.fillStyle = o === BLACK ? 'rgba(10,10,10,0.85)' : 'rgba(255,255,255,0.92)';
        WQ.rrect(c, g.px(p) - s / 2, g.py(p) - s / 2, s, s, s * 0.2); c.fill();
      }
    }

    WQ.drawStonesOn(c, g, b, sb.drops, { est: sb.est });
    sb.ripples = sb.ripples.filter(function (rp) {
      var k = (tm - rp.t0) / 550;
      if (k < 0) return true;
      if (k > 1) return false;
      c.save(); c.strokeStyle = WQ.hexToRgba(t.accent, 0.55 * (1 - k)); c.lineWidth = 6 * (1 - k) + 2;
      c.beginPath(); c.arc(g.px(rp.p), g.py(rp.p), r * (1 + 1.4 * WQ.ease.outCubic(k)), 0, 6.28); c.stroke(); c.restore();
      return true;
    });
    sb.drops = sb.drops.filter(function (d) { return tm - d.t0 < 600; });

    // Last move dot (in alt mode)
    if (sb.mode === 'alt' && b.lastMove !== PASS && b.cells[b.lastMove] !== EMPTY) {
      c.save();
      c.strokeStyle = b.cells[b.lastMove] === BLACK ? 'rgba(255,255,255,0.9)' : 'rgba(20,20,20,0.85)';
      c.lineWidth = r * 0.11;
      c.beginPath(); c.arc(g.px(b.lastMove), g.py(b.lastMove), r * 0.36, 0, 6.28); c.stroke();
      c.restore();
    }

    // AI hint ring
    if (sb.hint) {
      c.save();
      c.strokeStyle = t.accent; c.lineWidth = r * 0.14;
      if (c.setLineDash) { c.setLineDash([r * 0.35, r * 0.25]); c.lineDashOffset = -tm / 25; }
      c.globalAlpha = 0.65 + 0.35 * Math.sin(tm / 180);
      c.beginPath(); c.arc(g.px(sb.hint.p), g.py(sb.hint.p), r * 0.95, 0, 6.28); c.stroke();
      c.restore();
    }

    // Cursor
    sb.cursorX = WQ.lerp(sb.cursorX, g.px(sb.cursor), 0.35);
    sb.cursorY = WQ.lerp(sb.cursorY, g.py(sb.cursor), 0.35);
    var sk = WQ.prog(WQ.S.shake, 320), shakeX = sk < 1 ? Math.sin(sk * 40) * 26 * (1 - sk) : 0;
    var cx2 = sb.cursorX + shakeX, cy2 = sb.cursorY;
    var ghostCol = sb.mode === 'black' ? BLACK : sb.mode === 'white' ? WHITE : sb.mode === 'alt' ? b.toMove : 0;
    if (ghostCol && b.cells[sb.cursor] === EMPTY) WQ.drawStone(c, ghostCol, cx2, cy2, r, 0.4, 0);
    var col = sk < 1 ? '#ff3b30' : sb.mode === 'erase' ? '#ff7a6e' : t.cursor;
    var pulse = 0.5 + 0.5 * Math.sin(tm / 230), h = g.cell * (0.56 + 0.05 * pulse), arm = g.cell * 0.24;
    c.save();
    c.strokeStyle = col; c.lineWidth = Math.max(5, g.cell * 0.07); c.lineCap = 'round';
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
      var px = cx2 + s[0] * h, py = cy2 + s[1] * h;
      c.beginPath(); c.moveTo(px, py - s[1] * arm); c.lineTo(px, py); c.lineTo(px - s[0] * arm, py); c.stroke();
    });
    c.restore();

    // Board pointer hit
    WQ.hit(g.x, g.y, g.S, g.S, function (pt) {
      var idx = pointAt(g, pt);
      if (idx >= 0) { sb.cursor = idx; sandboxAct(idx); }
    }, function (pt) {
      var idx = pointAt(g, pt);
      if (idx >= 0) sb.cursor = idx;
    });

    if (WQ.PORT) { drawSandboxP(c, sb); return; }

    // Landscape right panel
    var X = WQ.PANEL_X + 10, PW = WQ.PANEL_W - 20;
    ZH.draw(c, '自由擺棋　' + b.size + ' 路', X, 215, 76, t.accent, { weight: '900', serif: true });

    // Size toggle pills
    SIZES.forEach(function (sz, si) {
      var sw = 180, sh = 78, sx = X + PW - (3 - si) * (sw + 18) + 18, sy = 178, on = sb.size === sz;
      c.save();
      WQ.rrect(c, sx, sy, sw, sh, 26);
      c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      if (on) { c.lineWidth = 4; c.strokeStyle = t.accent; c.stroke(); }
      ZH.draw(c, sz + ' 路', sx + sw / 2, sy + sh / 2, 44, on ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(sx, sy, sw, sh, function () { if (sb.size !== sz) { Sound.select(); sandboxSetSize(sz); } });
    });

    // 4 mode buttons (2x2)
    ZH.draw(c, '擺子模式', X, 330, 52, t.sub, { weight: '500' });
    var mgap = 28, mw = (PW - mgap) / 2, mh = 128;
    MODES.forEach(function (m, mi) {
      var mx = X + (mi % 2) * (mw + mgap), my = 385 + Math.floor(mi / 2) * (mh + mgap), on = sb.mode === m[0];
      c.save();
      WQ.rrect(c, mx, my, mw, mh, 34);
      c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      if (on) { c.lineWidth = 6; c.strokeStyle = t.accent; c.stroke(); }
      if (m[0] === 'black' || m[0] === 'white') WQ.drawStone(c, m[0] === 'black' ? BLACK : WHITE, mx + 72, my + mh / 2, 34, 1, 0);
      WQ.drawFit(c, m[1], mx + (m[0] === 'black' || m[0] === 'white' ? 126 : mw / 2), my + mh / 2, 56, mw - 140, on ? t.text : t.sub,
        { weight: 'bold', align: (m[0] === 'black' || m[0] === 'white') ? 'left' : 'center' });
      c.restore();
      WQ.hit(mx, my, mw, mh, function () { sandboxSetMode(m[0]); });
    });

    // Turn switcher card
    var ty = 695;
    c.save();
    WQ.rrect(c, X, ty, PW, 130, 36); c.fillStyle = t.panel; c.fill();
    WQ.drawStone(c, b.toMove, X + 85, ty + 65, 44, 1, 0);
    ZH.draw(c, '輪到' + (b.toMove === BLACK ? '黑棋' : '白棋') + '下', X + 160, ty + 65, 58, t.text, { weight: 'bold' });
    ZH.draw(c, '點一下換邊 ⇄', X + PW - 36, ty + 65, 46, t.accent, { weight: 'bold', align: 'right' });
    c.restore();
    WQ.hit(X, ty, PW, 130, function () { b.setToMove(Go.opponent(b.toMove)); sb.hint = null; Sound.tick(0, 0.08); });

    // Territory / status card
    var sy2 = 865, sh2 = 240;
    c.save();
    WQ.rrect(c, X, sy2, PW, sh2, 40); c.fillStyle = t.panel; c.fill();
    if (sb.thinking) {
      ZH.draw(c, '電腦正在算…', X + 44, sy2 + 120, 62, t.accent, { weight: 'bold' });
    } else if (sb.est) {
      var who = sb.est.winner === BLACK ? '黑棋' : '白棋';
      WQ.drawFit(c, who + '領先約 ' + Math.abs(sb.est.score) + ' 目', X + 44, sy2 + 80, 66, PW - 88, t.accent, { weight: 'bold' });
      WQ.drawFit(c, '黑 ' + Math.round(sb.est.black) + '　白 ' + Math.round(sb.est.white) + '（不含貼目差距）', X + 44, sy2 + 168, 48, PW - 88, t.sub, { weight: '500' });
    } else {
      WQ.drawFit(c, '自由擺出任何局面，讓電腦幫忙看！', X + 44, sy2 + 85, 52, PW - 88, t.text, { weight: 'bold' });
      WQ.drawFit(c, '也可以隨時從這盤接著跟電腦或家人下。', X + 44, sy2 + 165, 44, PW - 88, t.sub, { weight: '500' });
    }
    c.restore();

    // 4 action buttons (2x2)
    var acts = [
      { label: '問電腦建議', accent: true, ok: sandboxAskHint },
      { label: '看目前領地', accent: true, ok: sandboxScore },
      { label: '從這盤繼續下', accent: false, ok: function () { sandboxContinue(false); } },
      { label: '清空棋盤', accent: false, ok: sandboxClear },
    ];
    var ay0 = 1150, ah = 140, agap = 28, aw = (PW - agap) / 2;
    acts.forEach(function (a, ai) {
      var ax = X + (ai % 2) * (aw + agap), ay = ay0 + Math.floor(ai / 2) * (ah + agap);
      c.save();
      WQ.rrect(c, ax, ay, aw, ah, 36);
      c.fillStyle = a.accent ? WQ.hexToRgba(t.accent, 0.2) : t.panel; c.fill();
      c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba(a.accent ? t.accent : t.sub, 0.6); c.stroke();
      WQ.drawFit(c, a.label, ax + aw / 2, ay + ah / 2, 54, aw - 36, a.accent ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(ax, ay, aw, ah, a.ok);
    });

    WQ.drawToast(c, X, 1730, 'left');
    WQ.drawKeyGuide(c, X, 1930, [['arrows', '移動'], ['OK', sb.mode === 'erase' ? '擦掉' : '擺子'], ['返回', '選單']]);
  }

  function drawSandboxP(c, sb) {
    var t = WQ.theme(), b = sb.board, PM = 70, PW = WQ.W - 140, Y = WQ.belowBoard();
    // Top row: title + size pills
    ZH.draw(c, '自由擺棋', PM, 92, 64, t.accent, { weight: '900', serif: true });
    SIZES.forEach(function (sz, si) {
      var sw = 175, sh = 74, sx = WQ.W - PM - (3 - si) * (sw + 16) + 16, sy = 55, on = sb.size === sz;
      c.save();
      WQ.rrect(c, sx, sy, sw, sh, 24); c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      if (on) { c.lineWidth = 4; c.strokeStyle = t.accent; c.stroke(); }
      ZH.draw(c, sz + ' 路', sx + sw / 2, sy + sh / 2, 42, on ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(sx, sy, sw, sh, function () { if (sb.size !== sz) { Sound.select(); sandboxSetSize(sz); } });
    });

    // 4 mode pills in 1 row above the board
    var mgap = 18, mw = (PW - mgap * 3) / 4, mh = 110, my = 165;
    MODES.forEach(function (m, mi) {
      var mx = PM + mi * (mw + mgap), on = sb.mode === m[0];
      c.save();
      WQ.rrect(c, mx, my, mw, mh, 30); c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      if (on) { c.lineWidth = 5; c.strokeStyle = t.accent; c.stroke(); }
      WQ.drawFit(c, m[1], mx + mw / 2, my + mh / 2, 44, mw - 24, on ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(mx, my, mw, mh, function () { sandboxSetMode(m[0]); });
    });

    // Turn bar right above board
    c.save();
    WQ.rrect(c, PM, 295, PW, 96, 28); c.fillStyle = t.panel; c.fill();
    WQ.drawStone(c, b.toMove, PM + 64, 343, 32, 1, 0);
    ZH.draw(c, '輪到' + (b.toMove === BLACK ? '黑棋' : '白棋') + '下', PM + 120, 343, 46, t.text, { weight: 'bold' });
    ZH.draw(c, '點一下換邊 ⇄', PM + PW - 28, 343, 40, t.accent, { weight: 'bold', align: 'right' });
    c.restore();
    WQ.hit(PM, 295, PW, 96, function () { b.setToMove(Go.opponent(b.toMove)); sb.hint = null; Sound.tick(0, 0.08); });

    // Below board: score / status line + 2x2 action buttons
    var infoTxt = sb.thinking ? '電腦正在算…'
      : sb.est ? ((sb.est.winner === BLACK ? '黑棋' : '白棋') + '領先約 ' + Math.abs(sb.est.score) + ' 目（黑 ' + Math.round(sb.est.black) + '・白 ' + Math.round(sb.est.white) + '）')
        : '點棋盤直接擺棋，按下面讓電腦幫忙看！';
    WQ.drawFit(c, infoTxt, PM, Y + 56, 48, PW, sb.est || sb.thinking ? t.accent : t.sub, { weight: 'bold' });

    var acts = [
      { label: '問電腦建議', accent: true, ok: sandboxAskHint },
      { label: '看目前領地', accent: true, ok: sandboxScore },
      { label: '從這盤繼續下', accent: false, ok: function () { sandboxContinue(false); } },
      { label: '清空棋盤', accent: false, ok: sandboxClear },
    ];
    var agap = 24, aw = (PW - agap) / 2, ah = 122, ay0 = Y + 120;
    acts.forEach(function (a, ai) {
      var ax = PM + (ai % 2) * (aw + agap), ay = ay0 + Math.floor(ai / 2) * (ah + agap);
      c.save();
      WQ.rrect(c, ax, ay, aw, ah, 34);
      c.fillStyle = a.accent ? WQ.hexToRgba(t.accent, 0.2) : t.panel; c.fill();
      c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba(a.accent ? t.accent : t.sub, 0.6); c.stroke();
      WQ.drawFit(c, a.label, ax + aw / 2, ay + ah / 2, 48, aw - 32, a.accent ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(ax, ay, aw, ah, a.ok);
    });

    WQ.drawToast(c);
    WQ.drawKeyGuide(c, 0, 0, [['OK', sb.mode === 'erase' ? '擦掉' : '擺子'], ['返回', '選單']]);
  }

  WQ.openSandbox = openSandbox;
  WQ.sandboxSetSize = sandboxSetSize;
  WQ.sandboxClear = sandboxClear;
  WQ.sandboxSetMode = sandboxSetMode;
  WQ.sandboxAct = sandboxAct;
  WQ.sandboxAskHint = sandboxAskHint;
  WQ.sandboxScore = sandboxScore;
  WQ.sandboxContinue = sandboxContinue;
  WQ.sandboxMenu = sandboxMenu;
  WQ.sandboxKey = sandboxKey;
  WQ.drawSandbox = drawSandbox;
})(window.WQ);
