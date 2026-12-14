/* Practice modes: wrong-puzzle review notebook (錯題本) and 60s capture rush (吃子快打). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK, WHITE = Go.WHITE, EMPTY = Go.EMPTY, PASS = Go.PASS;

  // ------------------------------------------------------- 錯題本 (review notebook)
  function ensureNeedReview() {
    var tp = WQ.tsProgress;
    tp.fail = tp.fail || {};
    tp.needReview = tp.needReview || {};
    if (!tp.reviewInit) {
      Object.keys(tp.fail).forEach(function (id) {
        if (tp.fail[id] > 0) tp.needReview[id] = 1;
      });
      tp.reviewInit = 1;
      WQ.store('weiqi.tsumego', tp);
    }
  }

  /** Lists all puzzles/levels currently marked for review, most-missed first. */
  function reviewList() {
    ensureNeedReview();
    var tp = WQ.tsProgress, out = [];
    Object.keys(tp.needReview).forEach(function (id) {
      if (!tp.needReview[id]) return;
      var loc = WQ.findLevel(id);
      if (!loc) return;
      out.push({ cat: loc.cat, ch: loc.ch, lv: loc.lv, id: id, fails: tp.fail[id] || 1 });
    });
    out.sort(function (a, b) { return b.fails - a.fails; });
    return out;
  }

  function reviewCount() { return reviewList().length; }

  function openReviewBook() {
    var list = reviewList();
    if (!list.length) {
      Sound.select();
      WQ.toast('目前沒有錯題，好棒！');
      WQ.Speech.say('目前沒有錯題，好棒！');
      return;
    }
    Sound.select();
    var first = list[0];
    WQ.transition(function () {
      WQ.clearPlay();
      WQ.startLevel(first.cat, first.ch, first.lv);
      WQ.S.game.ts.reviewMode = true;
    });
  }

  function nextReviewPuzzle() {
    var cur = WQ.S.game && WQ.S.game.ts ? WQ.S.game.ts.prob.id : null;
    var list = reviewList().filter(function (x) { return x.id !== cur; });
    if (!list.length) {
      var remain = reviewList();
      if (remain.length) list = remain;
    }
    if (!list.length) {
      WQ.openCats();
      WQ.toast('錯題全部學會了！好厲害！');
      return;
    }
    var pick = list[0];
    WQ.transition(function () {
      WQ.startLevel(pick.cat, pick.ch, pick.lv);
      WQ.S.game.ts.reviewMode = true;
    });
  }

  // ------------------------------------------------------- top action bar on tsCats
  function catsBarRects() {
    if (WQ.PORT) {
      var w = (WQ.PW - 30) / 2;
      return [
        { x: WQ.PM, y: 530, w: w, h: 118 },
        { x: WQ.PM + w + 30, y: 530, w: w, h: 118 },
      ];
    }
    return [
      { x: 2040, y: 185, w: 780, h: 155 },
      { x: 2870, y: 185, w: 780, h: 155 },
    ];
  }

  function drawCatsBar(c) {
    var t = WQ.theme(), S = WQ.S, PORT = WQ.PORT, rects = catsBarRects(), tm = WQ.now();
    var rcN = reviewCount(), best = rushStats.best || 0;
    var btns = [
      {
        label: rcN ? '錯題本（' + rcN + ' 題）' : '錯題本（全對）',
        accent: rcN > 0,
        ok: openReviewBook,
      },
      {
        label: best ? '吃子快打（最高 ' + best + '）' : '60 秒吃子快打',
        accent: true,
        ok: openRush,
      },
    ];
    btns.forEach(function (btn, i) {
      var rc = rects[i], focused = S.tsSel && S.tsSel.top === i;
      if (focused) WQ.drawFocus(c, rc);
      c.save();
      WQ.rrect(c, rc.x, rc.y, rc.w, rc.h, PORT ? 36 : 46);
      c.fillStyle = focused ? t.panelHi : (btn.accent ? WQ.hexToRgba(t.accent, 0.14) : t.panel);
      c.fill();
      c.lineWidth = focused ? 6 : 4;
      c.strokeStyle = focused ? t.accent : WQ.hexToRgba(btn.accent ? t.accent : t.sub, 0.55);
      c.stroke();
      var pulse = focused ? Math.sin(tm / 280) * 4 : 0;
      WQ.drawFit(c, btn.label, rc.x + rc.w / 2, rc.y + rc.h / 2 + pulse, PORT ? 48 : 58, rc.w - 50,
        focused || btn.accent ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(rc.x, rc.y, rc.w, rc.h, function () {
        if (S.tsSel) S.tsSel.top = i;
        btn.ok();
      }, function () {
        if (S.tsSel && S.tsSel.top !== i) { S.tsSel.top = i; Sound.tick(0, 0.04); }
      });
    });
  }

  // ------------------------------------------------------- 60s 吃子快打 (Capture Rush)
  var RUSH_MS = 60000;
  var rushStats = {};
  function reloadPractice() {
    var d = WQ.load('weiqi.rush', null) || {};
    rushStats.best = d.best || 0;
    rushStats.bestCombo = d.bestCombo || 0;
    rushStats.games = d.games || 0;
    ensureNeedReview();
  }
  reloadPractice();

  function symPoint(n, p, sym) {
    var x = p % n, y = (p / n) | 0, rot = sym & 3, flip = sym >> 2;
    if (flip) x = n - 1 - x;
    for (var r = 0; r < rot; r++) {
      var nx = n - 1 - y, ny = x;
      x = nx; y = ny;
    }
    return y * n + x;
  }

  function transformProb(prob, sym) {
    var n = prob.size, b = new Go.Board(n);
    for (var p = 0; p < b.area; p++) {
      var col = +prob.stones[p];
      if (col) b.setup(symPoint(n, p, sym), col);
    }
    b.setToMove(BLACK);
    var wins = (prob.wins || []).map(function (w) { return symPoint(n, w, sym); });
    return {
      id: prob.id,
      size: n,
      goal: prob.goal,
      target: symPoint(n, prob.target, sym),
      wins: wins,
      board: b,
    };
  }

  function buildRushPool() {
    var CATS = WQ.CATS, capCat = CATS[1], fast = [], extra = [];
    if (!capCat) return [];
    capCat.chapters.forEach(function (chap, h) {
      // Always include chapters 0 & 1 (吃掉白棋 / 逃跑、長氣) so beginners can play immediately.
      if (h > 1 && !WQ.chapUnlocked(1, h)) return;
      chap.levels.forEach(function (lv) {
        if (lv.kind !== 'puzzle' || !lv.wins || !lv.wins.length) return;
        if (lv.goal !== 'capture' && lv.goal !== 'escape') return;
        if (lv.moves === 1 || h <= 1) fast.push(lv);
        else extra.push(lv);
      });
    });
    // Weight fast 1-move problems higher so the 60s rush feels snappy and rewarding.
    return fast.concat(fast).concat(extra);
  }

  function rushLoadNext(r) {
    if (!r.pool.length) return;
    var pick = r.pool[Math.floor(Math.random() * r.pool.length)];
    if (r.pool.length > 1 && r.lastId && pick.id === r.lastId) {
      pick = r.pool[(r.pool.indexOf(pick) + 1 + Math.floor(Math.random() * (r.pool.length - 1))) % r.pool.length];
    }
    r.lastId = pick.id;
    var sym = Math.floor(Math.random() * 8);
    var cur = transformProb(pick, sym);
    r.cur = cur;
    r.board = cur.board;
    r.drops = []; r.ripples = []; r.flyers = [];
    WQ.S.hint = null;
    WQ.S.armed = -1;
    // Place cursor on an empty neighbour of target so TV remote needs minimal clicks.
    var nb = cur.board.nb[cur.target], start = cur.target;
    for (var i = 0; i < nb.length; i++) if (cur.board.cells[nb[i]] === EMPTY) { start = nb[i]; break; }
    WQ.S.cursor = start;
    var geo = rushGeom(cur.size);
    WQ.S.cursorX = geo.px(start); WQ.S.cursorY = geo.py(start);
  }

  function rushGeom() {
    return WQ.gameGeom();
  }

  function openRush() {
    var pool = buildRushPool();
    if (!pool.length) { WQ.toast('先去教學關卡玩一下吧'); return; }
    Sound.select();
    WQ.transition(function () {
      WQ.clearPlay();
      var r = {
        pool: pool, cur: null, board: null, lastId: null,
        score: 0, combo: 0, maxCombo: 0,
        timeLeft: RUSH_MS, lastTick: WQ.now(), lastSec: 60,
        state: 'play', waitUntil: 0, pendingNext: null,
        flash: null, isNewBest: false, t0: WQ.now(),
        drops: [], ripples: [], flyers: [],
      };
      WQ.S.rush = r;
      WQ.S.screen = 'rush';
      rushLoadNext(r);
      WQ.Speech.say('六十秒吃子快打，開始！');
    });
  }

  function rushClearPending(r) {
    if (r && r.pendingNext) { clearTimeout(r.pendingNext); r.pendingNext = null; }
  }

  function rushPlace() {
    var S = WQ.S, r = S.rush;
    if (!r || r.state !== 'play' || r.waitUntil > WQ.now()) return;
    var b = r.board, pt = S.cursor;
    if (!b.isLegal(pt)) {
      S.shake = WQ.now();
      Sound.illegal();
      WQ.toast(b.cells[pt] !== EMPTY ? '這裡已經有棋子了' : '這裡不能下喔');
      return;
    }
    var ok = r.cur.wins.indexOf(pt) >= 0;
    var tm = WQ.now();
    if (ok) {
      var nb = b.copy();
      nb.play(pt, true);
      r.board = nb;
      r.drops.push({ p: pt, t0: tm });
      r.ripples.push({ p: pt, t0: tm + 180 });
      Sound.stone(0.12);
      if (nb.lastCaptured.length) {
        Sound.capture(nb.lastCaptured.length);
        nb.lastCaptured.forEach(function (q, i) {
          r.flyers.push({ p: q, color: WHITE, t0: tm + 180, delay: i * 40 });
        });
      } else Sound.select();
      r.score++;
      r.combo++;
      if (r.combo > r.maxCombo) r.maxCombo = r.combo;
      r.flash = { ok: true, text: r.combo >= 3 ? '連對 ' + r.combo + ' 題！' : '+1 答對了！', t0: tm };
      r.waitUntil = tm + 420;
      rushClearPending(r);
      r.pendingNext = setTimeout(function () {
        r.pendingNext = null;
        if (S.rush === r && r.state === 'play') rushLoadNext(r);
      }, 420);
    } else {
      S.shake = tm;
      Sound.illegal();
      r.combo = 0;
      r.timeLeft = Math.max(0, r.timeLeft - 3000);
      r.flash = { ok: false, text: '差一點！扣 3 秒', t0: tm };
      S.hint = { p: r.cur.wins[0], t0: tm };
      if (r.timeLeft <= 0) { finishRush(); return; }
      r.waitUntil = tm + 850;
      rushClearPending(r);
      r.pendingNext = setTimeout(function () {
        r.pendingNext = null;
        if (S.rush === r && r.state === 'play') rushLoadNext(r);
      }, 850);
    }
  }

  function finishRush() {
    var S = WQ.S, r = S.rush;
    if (!r || r.state === 'done') return;
    r.state = 'done';
    r.timeLeft = 0;
    rushClearPending(r);
    WQ.ai.cancel();
    S.hint = null;
    r.isNewBest = r.score > rushStats.best && r.score > 0;
    rushStats.games++;
    if (r.score > rushStats.best) rushStats.best = r.score;
    if (r.maxCombo > rushStats.bestCombo) rushStats.bestCombo = r.maxCombo;
    WQ.store('weiqi.rush', rushStats);
    S.resultT0 = WQ.now();
    if (r.isNewBest || r.score >= 5) Sound.win(); else Sound.select();
    WQ.Speech.say('時間到！答對 ' + r.score + ' 題' + (r.isNewBest ? '，破紀錄了！' : '！'));
    var l = new WQ.List([
      { label: '再玩一次', primary: true, ok: function () { S.overlay = null; openRush(); } },
      { label: '回到教學關卡', ok: function () { S.overlay = null; WQ.openCats(); } },
      { label: '回到主畫面', ok: function () { S.overlay = null; WQ.toMenu(); } },
    ]);
    l.kind = 'rushResult';
    l.title = r.isNewBest ? '新紀錄！' : '時間到！';
    l.firstAccent = true;
    l.lines = [
      '這次答對 ' + r.score + ' 題・最高連對 ' + r.maxCombo + ' 題',
      '歷史最高紀錄：' + rushStats.best + ' 題',
    ];
    S.overlay = l;
    WQ.checkStickers();
  }

  function rushMenu() {
    var S = WQ.S, l = new WQ.List([
      { label: '繼續挑戰', primary: true, ok: function () { S.overlay = null; if (S.rush) S.rush.lastTick = WQ.now(); } },
      { label: '重新開始', ok: function () { S.overlay = null; openRush(); } },
      { label: '回到教學關卡', ok: function () { rushClearPending(S.rush); S.overlay = null; WQ.openCats(); } },
      { label: '回到主畫面', ok: function () { rushClearPending(S.rush); S.overlay = null; WQ.toMenu(); } },
    ]);
    l.kind = 'game';
    return l;
  }

  function rushKey(k) {
    var S = WQ.S, r = S.rush;
    if (!r) return;
    if (k === 'back' || k === 'menu') {
      if (r.state === 'play') { S.overlay = rushMenu(); Sound.select(); }
      else { Sound.back(); WQ.openCats(); }
      return;
    }
    if (r.state !== 'play') return;
    var b = r.board, n = b.size, x = b.x(S.cursor), y = b.y(S.cursor);
    switch (k) {
      case 'up': if (y > 0) { S.cursor -= n; Sound.tick(); } break;
      case 'down': if (y < n - 1) { S.cursor += n; Sound.tick(); } break;
      case 'left': if (x > 0) { S.cursor -= 1; Sound.tick(); } break;
      case 'right': if (x < n - 1) { S.cursor += 1; Sound.tick(); } break;
      case 'ok': rushPlace(); break;
    }
  }

  function rushTick(tm) {
    var S = WQ.S, r = S.rush;
    if (!r || r.state !== 'play') return;
    if (S.overlay || S.paused || S.restPop || WQ.stickerShowing()) {
      r.lastTick = tm;
      return;
    }
    var dt = Math.min(250, Math.max(0, tm - r.lastTick));
    r.lastTick = tm;
    r.timeLeft = Math.max(0, r.timeLeft - dt);
    var sec = Math.ceil(r.timeLeft / 1000);
    if (sec < r.lastSec) {
      r.lastSec = sec;
      if (sec > 0 && sec <= 10) Sound.tick(0, 0.08);
    }
    if (r.timeLeft <= 0) finishRush();
  }

  function drawRush(c) {
    var S = WQ.S, r = S.rush;
    if (!r || !r.board) return;
    var tm = WQ.now();
    rushTick(tm);

    var t = WQ.theme(), b = r.board, g = rushGeom(b.size), sr = g.cell * 0.48, pulse = 0.5 + 0.5 * Math.sin(tm / 260);
    WQ.drawStonesOn(c, g, b, r.drops);

    // Highlight target group.
    if (r.cur && b.cells[r.cur.target] !== EMPTY) {
      b.groupOf(r.cur.target).forEach(function (p) { WQ.ringAt(c, g.px(p), g.py(p), sr, pulse, t.accent); });
    }

    // Brief flying captured stones.
    r.flyers = r.flyers.filter(function (f) {
      var k = (tm - f.t0 - f.delay) / 360;
      if (k > 1) return false;
      if (k < 0) { WQ.drawStone(c, f.color, g.px(f.p), g.py(f.p), sr, 1, 0); return true; }
      WQ.drawStone(c, f.color, g.px(f.p), g.py(f.p) - k * sr * 2.2, sr * (1 - 0.5 * k), 1 - k, 0);
      return true;
    });
    r.ripples = r.ripples.filter(function (rp) {
      var k = (tm - rp.t0) / 500;
      if (k < 0) return true;
      if (k > 1) return false;
      c.save(); c.strokeStyle = WQ.hexToRgba(t.accent, 0.6 * (1 - k)); c.lineWidth = 6 * (1 - k) + 2;
      c.beginPath(); c.arc(g.px(rp.p), g.py(rp.p), sr * (1 + 1.4 * WQ.ease.outCubic(k)), 0, 6.28); c.stroke(); c.restore();
      return true;
    });
    r.drops = r.drops.filter(function (d) { return tm - d.t0 < 600; });

    // Hint ring (on wrong move).
    if (S.hint) {
      c.save(); c.strokeStyle = '#4ade80'; c.lineWidth = sr * 0.16;
      if (c.setLineDash) { c.setLineDash([sr * 0.35, sr * 0.22]); c.lineDashOffset = -tm / 20; }
      c.beginPath(); c.arc(g.px(S.hint.p), g.py(S.hint.p), sr * 0.98, 0, 6.28); c.stroke(); c.restore();
    }

    // Cursor.
    if (r.state === 'play') {
      S.cursorX = WQ.lerp(S.cursorX, g.px(S.cursor), 0.4);
      S.cursorY = WQ.lerp(S.cursorY, g.py(S.cursor), 0.4);
      var sk = WQ.prog(S.shake, 320), shakeX = sk < 1 ? Math.sin(sk * 40) * 26 * (1 - sk) : 0;
      var cx2 = S.cursorX + shakeX, cy2 = S.cursorY;
      if (b.isLegal(S.cursor) && r.waitUntil <= tm) WQ.drawStone(c, BLACK, cx2, cy2, sr, 0.42 + 0.1 * Math.sin(tm / 280), 0);
      var col = sk < 1 ? '#ff3b30' : t.cursor, h = g.cell * (0.56 + 0.05 * pulse), arm = g.cell * 0.24;
      c.save(); c.strokeStyle = col; c.lineWidth = Math.max(5, g.cell * 0.07); c.lineCap = 'round';
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
        var px = cx2 + s[0] * h, py = cy2 + s[1] * h;
        c.beginPath(); c.moveTo(px, py - s[1] * arm); c.lineTo(px, py); c.lineTo(px - s[0] * arm, py); c.stroke();
      });
      c.restore();

      WQ.hit(g.x, g.y, g.S, g.S, function (p) {
        var n = g.n, cIdx = Math.round((p.x - g.x - g.m) / g.cell), rIdx = Math.round((p.y - g.y - g.m) / g.cell);
        if (cIdx < 0 || rIdx < 0 || cIdx >= n || rIdx >= n) return;
        var pt = rIdx * n + cIdx;
        if (WQ.settings.tapMode === 'one' || (S.cursor === pt && S.armed === pt)) { S.cursor = pt; S.armed = -1; rushPlace(); }
        else { S.cursor = pt; S.armed = pt; Sound.tick(); }
      }, function (p) {
        var n = g.n, cIdx = Math.round((p.x - g.x - g.m) / g.cell), rIdx = Math.round((p.y - g.y - g.m) / g.cell);
        if (cIdx >= 0 && rIdx >= 0 && cIdx < n && rIdx < n) S.cursor = rIdx * n + cIdx;
      });
    }

    var sec = Math.ceil(r.timeLeft / 1000), low = sec <= 10, kTime = r.timeLeft / RUSH_MS;
    var goalInfo = WQ.GOALS[r.cur.goal];
    var flashAge = r.flash ? tm - r.flash.t0 : 9999;

    if (WQ.PORT) {
      // Portrait top card
      ZH.draw(c, '60 秒吃子快打', WQ.PM, 92, 56, t.accent, { weight: 'bold' });
      ZH.draw(c, '最高 ' + rushStats.best + ' 題', WQ.W - WQ.PM, 92, 50, t.sub, { weight: '500', align: 'right' });
      var rc = { x: WQ.PM, y: 150, w: WQ.PW, h: 240 };
      c.save(); WQ.rrect(c, rc.x, rc.y, rc.w, rc.h, 44); c.fillStyle = t.panelHi; c.fill(); c.restore();
      WQ.drawStone(c, goalInfo.color, rc.x + 110, rc.y + 120, 62, 1, 0);
      WQ.drawFit(c, goalInfo.text, rc.x + 220, rc.y + 84, 78, 560, t.text, { weight: 'bold' });
      ZH.draw(c, '答對 ' + r.score + ' 題' + (r.combo >= 2 ? '・連對 ' + r.combo : ''), rc.x + 220, rc.y + 178, 50, t.accent, { weight: 'bold' });
      // Timer on right of top card
      c.save();
      c.font = WQ.font(118, '900'); c.textAlign = 'right'; c.textBaseline = 'middle';
      c.fillStyle = low ? '#ff5252' : t.accent;
      c.fillText(String(sec), rc.x + rc.w - 95, rc.y + 122);
      ZH.draw(c, '秒', rc.x + rc.w - 40, rc.y + 148, 44, t.sub, { weight: '500', align: 'right' });
      c.restore();

      var Y = g.y + g.S + 55;
      // Time progress bar
      c.save();
      WQ.rrect(c, WQ.PM, Y, WQ.PW, 36, 18); c.fillStyle = WQ.hexToRgba(t.sub, 0.25); c.fill();
      if (kTime > 0) { WQ.rrect(c, WQ.PM, Y, Math.max(36, WQ.PW * kTime), 36, 18); c.fillStyle = low ? '#ff5252' : t.accent; c.fill(); }
      c.restore();

      WQ.drawFit(c, goalInfo.tip, WQ.PM, Y + 125, 56, WQ.PW, t.text, { weight: 'bold' });
      if (flashAge < 900) {
        c.save(); c.globalAlpha = 1 - flashAge / 900;
        ZH.draw(c, r.flash.text, WQ.W / 2, Y + 250 - flashAge * 0.05, 76, r.flash.ok ? '#4ade80' : '#ff5252', { weight: '900', align: 'center' });
        c.restore();
      }
      WQ.drawToast(c);
      WQ.drawKeyGuide(c, 0, 0, [['arrows', '移動'], ['OK', '下棋'], ['返回', '暫停']]);
      return;
    }

    // Landscape side panel
    var X = WQ.PANEL_X + 10;
    ZH.draw(c, '60 秒吃子快打', X, 215, 72, t.accent, { weight: 'bold' });
    // Goal card
    var gc = { x: WQ.PANEL_X, y: 310, w: WQ.PANEL_W, h: 320 };
    c.save(); WQ.rrect(c, gc.x, gc.y, gc.w, gc.h, 54); c.fillStyle = t.panelHi; c.fill();
    c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.6); c.stroke(); c.restore();
    WQ.drawStone(c, goalInfo.color, gc.x + 150, gc.y + 160, 88, 1, 0);
    ZH.draw(c, goalInfo.text, gc.x + 300, gc.y + 115, 110, t.text, { weight: '900' });
    WQ.drawFit(c, goalInfo.tip, gc.x + 300, gc.y + 235, 58, gc.w - 340, t.sub, { weight: '500' });

    // Countdown card
    var tc = { x: WQ.PANEL_X, y: 690, w: WQ.PANEL_W, h: 360 };
    c.save(); WQ.rrect(c, tc.x, tc.y, tc.w, tc.h, 54); c.fillStyle = t.panel; c.fill(); c.restore();
    ZH.draw(c, '剩下時間', tc.x + 60, tc.y + 85, 62, t.sub, { weight: '500' });
    c.save();
    c.font = WQ.font(170, '900'); c.textAlign = 'right'; c.textBaseline = 'middle';
    c.fillStyle = low ? '#ff5252' : t.accent;
    c.fillText(String(sec), tc.x + tc.w - 150, tc.y + 145);
    ZH.draw(c, '秒', tc.x + tc.w - 65, tc.y + 180, 64, t.sub, { weight: '500', align: 'right' });
    WQ.rrect(c, tc.x + 60, tc.y + 265, tc.w - 120, 44, 22); c.fillStyle = WQ.hexToRgba(t.sub, 0.25); c.fill();
    if (kTime > 0) {
      WQ.rrect(c, tc.x + 60, tc.y + 265, Math.max(44, (tc.w - 120) * kTime), 44, 22);
      c.fillStyle = low ? '#ff5252' : t.accent; c.fill();
    }
    c.restore();

    // Score tiles
    var sw = (WQ.PANEL_W - 40) / 2;
    [['答對題數', r.score, '題'], ['連續答對', r.combo, '題']].forEach(function (it, i) {
      var bx = WQ.PANEL_X + i * (sw + 40), by = 1110;
      c.save(); WQ.rrect(c, bx, by, sw, 260, 44); c.fillStyle = t.panel; c.fill(); c.restore();
      ZH.draw(c, it[0], bx + sw / 2, by + 70, 56, t.sub, { weight: '500', align: 'center' });
      c.save(); c.font = WQ.font(118, '900'); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = i === 1 && r.combo >= 3 ? '#4ade80' : t.text;
      c.fillText(String(it[1]), bx + sw / 2, by + 178); c.restore();
    });
    ZH.draw(c, '歷史最高紀錄：' + rushStats.best + ' 題（最高連對 ' + rushStats.bestCombo + ' 題）', X, 1470, 54, t.sub, { weight: '500' });

    if (flashAge < 900) {
      c.save(); c.globalAlpha = 1 - flashAge / 900;
      ZH.draw(c, r.flash.text, X, 1620 - flashAge * 0.05, 88, r.flash.ok ? '#4ade80' : '#ff5252', { weight: '900' });
      c.restore();
    }
    WQ.drawToast(c, X, 1740, 'left');
    WQ.drawKeyGuide(c, X, 1930, [['arrows', '移動'], ['OK', '下棋'], ['返回', '暫停']]);
  }

  WQ.rushStats = rushStats;
  WQ.reloadPractice = reloadPractice;
  WQ.ensureNeedReview = ensureNeedReview;
  WQ.reviewList = reviewList;
  WQ.reviewCount = reviewCount;
  WQ.openReviewBook = openReviewBook;
  WQ.nextReviewPuzzle = nextReviewPuzzle;
  WQ.drawCatsBar = drawCatsBar;
  WQ.openRush = openRush;
  WQ.rushPlace = rushPlace;
  WQ.finishRush = finishRush;
  WQ.rushKey = rushKey;
  WQ.drawRush = drawRush;
})(window.WQ);
