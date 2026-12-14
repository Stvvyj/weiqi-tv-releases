/* Post-game AI review (覆盤), practice branching (從這裡試下), and SGF export (匯出 SGF). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK, WHITE = Go.WHITE, EMPTY = Go.EMPTY, PASS = Go.PASS;

  var COORD_LETTERS = 'ABCDEFGHJKLMNOPQRST';
  var SGF_LETTERS = 'abcdefghijklmnopqrs';
  function pointName(n, p) { return COORD_LETTERS.charAt(p % n) + (n - Math.floor(p / n)); }
  function sgfPoint(n, p) {
    if (p === PASS || p < 0) return '';
    return SGF_LETTERS.charAt(p % n) + SGF_LETTERS.charAt((p / n) | 0);
  }
  function sgfEsc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\]/g, '\\]'); }

  /** Builds a standard FF[4] SGF string from a review object. */
  function buildSgf(rv) {
    var n = rv.size, hc = rv.handicap || 0, komi = rv.komi !== undefined ? rv.komi : 7.5;
    var pb = rv.pvp ? 'Black' : (rv.human === BLACK ? 'Player' : 'AI ' + (rv.kyu || 25) + 'k');
    var pw = rv.pvp ? 'White' : (rv.human === WHITE ? 'Player' : 'AI ' + (rv.kyu || 25) + 'k');
    var out = '(;GM[1]FF[4]CA[UTF-8]AP[WeiqiTV]SZ[' + n + ']KM[' + komi + ']';
    out += 'PB[' + sgfEsc(pb) + ']PW[' + sgfEsc(pw) + ']';
    if (rv.d) out += 'DT[' + sgfEsc(rv.d) + ']';
    if (rv.detail) out += 'RE[' + sgfEsc(rv.detail) + ']';
    if (hc >= 2) {
      var pts = Go.handicapPoints(n, hc);
      if (pts.length) {
        out += 'HA[' + pts.length + ']AB';
        pts.forEach(function (p) { out += '[' + sgfPoint(n, p) + ']'; });
      }
    }
    var toBlack = !(hc >= 2);
    for (var i = 0; i < rv.moves.length; i++) {
      out += ';' + (toBlack ? 'B' : 'W') + '[' + sgfPoint(n, rv.moves[i]) + ']';
      toBlack = !toBlack;
    }
    return out + ')';
  }

  function exportSgf(rv) {
    rv = rv || WQ.S.rv;
    if (!rv || !rv.moves || !rv.moves.length) { WQ.toast('沒有棋譜可以匯出'); return; }
    var sgf = buildSgf(rv);
    var fname = 'weiqi-' + (rv.d || WQ.dayStr()) + '-' + rv.size + 'x' + rv.size + '.sgf';
    var downloaded = false;
    try {
      var blob = new Blob([sgf], { type: 'application/x-go-sgf;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      downloaded = true;
    } catch (e) { /* fallback to clipboard */ }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(sgf).catch(function () { /* ignore */ });
    }
    WQ.toast(downloaded ? '棋譜 SGF 下載好了！' : '棋譜 SGF 複製好了！');
  }

  function openReview(saved) {
    var S = WQ.S, src = saved || S.game;
    if (!src || !src.moves || !src.moves.length) { WQ.toast('還沒有下棋喔'); return; }
    WQ.ai.cancel();
    WQ.stk.reviews++; WQ.store('weiqi.stickers', WQ.stk);
    var rules = src.rules || {};
    var rv = {
      moves: src.moves.slice(),
      size: src.size,
      handicap: saved ? (saved.handicap || 0) : (rules.handicap || 0),
      komi: saved ? (saved.komi !== undefined ? saved.komi : 7.5) : (rules.komi !== undefined ? rules.komi : 7.5),
      winMode: saved ? (saved.winMode || 'score') : (rules.winMode || 'score'),
      kyu: src.kyu || WQ.settings.kyu,
      human: src.human || BLACK,
      pvp: !!src.pvp,
      d: saved ? saved.d : WQ.dayStr(),
      detail: saved ? saved.detail : (S.result ? S.result.detail : ''),
      from: saved ? 'records' : 'game',
      origGame: saved ? null : S.game,
      origResult: saved ? null : S.result,
      setupStones: src.setupStones || null,
      setupToMove: src.setupToMove || BLACK,
      idx: src.moves.length, W: [], best: [], done: 0, auto: false, next: 0, t0: WQ.now(),
    };
    WQ.transition(function () {
      S.overlay = null; S.toast = null;
      S.rv = rv; S.screen = 'review'; S.tsT0 = WQ.now();
      rvAnalyse(rv, 0);
    });
    WQ.checkStickers();
  }

  function rvBoard(rv, i) { return WQ.replay(rv.size, rv.moves.slice(0, i), rv.handicap, rv.setupStones, rv.setupToMove); }

  function rvAnalyse(rv, i) {
    var S = WQ.S;
    if (S.rv !== rv || S.screen !== 'review' || i > rv.moves.length) return;
    var b = rvBoard(rv, i), n = rv.size;
    var playouts = n <= 9 ? 1500 : n <= 13 ? 1800 : 2200, millis = n <= 9 ? 500 : n <= 13 ? 800 : 1100;
    WQ.ai.analyse(b, playouts, millis).then(function (r) {
      if (S.rv !== rv || S.screen !== 'review') return;
      rv.W[i] = r.winRate; rv.best[i] = r.point; rv.done = i + 1;
      rvAnalyse(rv, i + 1);
    }).catch(function () { /* cancelled */ });
  }

  /** Verdict on move i (0-based): 'bad', 'best', 'ok', or null while unknown. */
  function rvVerdict(rv, i) {
    var m = rv.moves[i];
    if (m === undefined || m === PASS || rv.W[i] === undefined || rv.W[i + 1] === undefined) return null;
    var mover = rvBoard(rv, i).toMove;
    if (!rv.pvp && mover !== rv.human) return 'ok';
    if (m === rv.best[i]) return 'best';
    // The search is optimistic for whoever is to move, so every move seems to
    // lose a little. Measure that against the game's typical move.
    var loss = rv.W[i] - (1 - rv.W[i + 1]) - rvBias(rv);
    return loss >= 0.15 && rv.W[i] > 0.12 ? 'bad' : 'ok';
  }

  function rvBias(rv) {
    if (rv.biasAt === rv.done) return rv.bias;
    var ls = [];
    for (var j = 0; j + 1 < rv.W.length; j++) {
      if (rv.W[j] !== undefined && rv.W[j + 1] !== undefined && rv.moves[j] !== PASS) ls.push(rv.W[j] - (1 - rv.W[j + 1]));
    }
    ls.sort(function (a, b) { return a - b; });
    rv.bias = ls.length >= 4 ? Math.max(0, Math.min(0.15, ls[ls.length >> 1])) : 0.1;
    rv.biasAt = rv.done;
    return rv.bias;
  }

  function rvEdge(n, p) { var x = p % n, y = (p / n) | 0; return x === 0 || y === 0 || x === n - 1 || y === n - 1; }

  function rvJump(dir) {
    var rv = WQ.S.rv, i = rv.idx - 1 + dir;
    for (; i >= 0 && i < rv.moves.length; i += dir) {
      if (rvVerdict(rv, i) === 'bad') { rv.idx = i + 1; Sound.tick(); return; }
    }
    WQ.toast(dir > 0 ? '後面沒有要注意的棋了' : '前面沒有要注意的棋了');
  }

  function exitReview() {
    var S = WQ.S, rv = S.rv;
    Sound.back(); WQ.ai.cancel();
    S.overlay = null;
    if (rv && rv.from === 'records') {
      WQ.transition(function () { S.rv = null; S.screen = 'records'; S.tsT0 = WQ.now(); });
      return;
    }
    WQ.transition(function () {
      if (rv && rv.origGame) S.game = rv.origGame;
      if (rv && rv.origResult) S.result = rv.origResult;
      S.screen = 'game'; S.rv = null;
      S.overlay = S.result ? WQ.resultList() : null;
      if (S.overlay) S.overlay.t0 = WQ.now();
    });
  }

  /** Launches a practice branch from the current review position (before a bad move if stopped on one). */
  function practiceFromReview() {
    var S = WQ.S, rv = S.rv;
    if (!rv) return;
    rv.auto = false;
    S.overlay = null;
    WQ.ai.cancel();
    var startIdx = rv.idx, hintPt = null;
    if (rv.idx > 0 && rvVerdict(rv, rv.idx - 1) === 'bad') {
      startIdx = rv.idx - 1;
      var alt = rv.best[startIdx];
      if (alt !== undefined && alt !== PASS) hintPt = alt;
    }
    Sound.select();
    WQ.transition(function () { WQ.enterPractice(rv, startIdx, hintPt); });
  }

  /** Returns from a practice branch back to the saved review state. */
  function returnToReview() {
    var S = WQ.S, rv = S.returnRv;
    if (!rv) { WQ.toMenu(); return; }
    WQ.ai.cancel();
    S.thinking = false; S.overlay = null; S.result = null; S.hint = null;
    Sound.back();
    WQ.transition(function () {
      S.returnRv = null;
      S.game = rv.origGame || null;
      S.result = rv.origResult || null;
      S.rv = rv; S.screen = 'review'; S.tsT0 = WQ.now();
      if (rv.done <= rv.moves.length) rvAnalyse(rv, rv.done);
    });
  }

  function reviewMenu() {
    var S = WQ.S, rv = S.rv;
    if (rv) rv.auto = false;
    var items = [
      { label: '繼續看覆盤', primary: true, ok: function () { S.overlay = null; } },
      { label: '從這裡試下', ok: practiceFromReview },
    ];
    if (WQ.IS_WEB) items.push({ label: '匯出 SGF 棋譜', ok: function () { S.overlay = null; exportSgf(rv); } });
    items.push({ label: '結束覆盤', ok: exitReview });
    var l = new WQ.List(items);
    l.kind = 'reviewMenu';
    l.title = '覆盤選單';
    return l;
  }

  function reviewKey(k) {
    var S = WQ.S, rv = S.rv;
    if (k === 'back' || k === 'menu') {
      S.overlay = reviewMenu();
      Sound.select();
      return;
    }
    if (k === 'ok') { rv.auto = !rv.auto; if (rv.auto && rv.idx >= rv.moves.length) rv.idx = 0; rv.next = WQ.now() + 300; Sound.select(); return; }
    rv.auto = false;
    if (k === 'left' && rv.idx > 0) { rv.idx--; Sound.tick(); }
    else if (k === 'right' && rv.idx < rv.moves.length) { rv.idx++; Sound.tick(); }
    else if (k === 'up') rvJump(-1);
    else if (k === 'down') rvJump(1);
  }

  function drawReview(c) {
    var t = WQ.theme(), S = WQ.S, rv = S.rv, tm = WQ.now(), g = WQ.gameGeom(), r = g.cell * 0.48, n = rv.size;
    var PANEL_X = WQ.PANEL_X, PANEL_W = WQ.PANEL_W, X = PANEL_X + 10;
    if (rv.auto && !S.overlay && tm >= rv.next) {
      if (rv.idx < rv.moves.length) { rv.idx++; rv.next = tm + 900; Sound.stone(0.1); } else rv.auto = false;
    }
    var b = rvBoard(rv, rv.idx), i = rv.idx - 1, m = rv.moves[i], verdict = i >= 0 ? rvVerdict(rv, i) : null;
    WQ.drawStonesOn(c, g, b, []);
    // Number on the last stone.
    if (m !== undefined && m !== PASS && b.cells[m] !== EMPTY) {
      c.save();
      c.font = WQ.font(r * (rv.idx >= 100 ? 0.7 : 0.85), 'bold'); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = b.cells[m] === BLACK ? '#ffffff' : '#151515';
      c.fillText(String(rv.idx), g.px(m), g.py(m) + r * 0.05);
      c.restore();
      WQ.ringAt(c, g.px(m), g.py(m), r, 0.5 + 0.5 * Math.sin(tm / 260), verdict === 'bad' ? '#ff5a4e' : t.accent);
    }
    var mover = i >= 0 ? rvBoard(rv, i).toMove : BLACK, alt = verdict === 'bad' ? rv.best[i] : undefined;
    if (alt !== undefined && alt !== PASS && rvEdge(n, alt) && rv.moves.length > 12) alt = undefined; // first-line advice is usually noise
    if (alt !== undefined && alt !== PASS && b.cells[alt] === EMPTY) {
      WQ.drawStone(c, mover, g.px(alt), g.py(alt), r, 0.45 + 0.1 * Math.sin(tm / 300), 0);
      c.save();
      c.strokeStyle = t.accent; c.lineWidth = r * 0.14;
      if (c.setLineDash) { c.setLineDash([r * 0.35, r * 0.25]); c.lineDashOffset = -tm / 25; }
      c.beginPath(); c.arc(g.px(alt), g.py(alt), r * 1.05, 0, 6.28); c.stroke();
      c.restore();
    }

    if (WQ.PORT) { WQ.drawReviewPanelP(c, rv, b, i, m, verdict, mover, alt); return; }
    // Panel.
    ZH.draw(c, '覆盤　' + n + ' 路' + (rv.pvp ? '　兩個人下' : ''), X, 215, 64, t.sub, { weight: '500' });
    var rc = { x: PANEL_X, y: 300, w: PANEL_W, h: 330 };
    c.save(); WQ.rrect(c, rc.x, rc.y, rc.w, rc.h, 54); c.fillStyle = t.panelHi; c.fill(); c.restore();
    if (i < 0) {
      ZH.draw(c, '還沒開始下', rc.x + 60, rc.y + rc.h / 2, 100, t.text, { weight: 'bold' });
    } else {
      WQ.drawStone(c, mover, rc.x + 150, rc.y + rc.h / 2, 90, 1, 0);
      var who = (mover === BLACK ? '黑棋' : '白棋') + (rv.pvp ? '' : mover === rv.human ? '（你）' : '（電腦）');
      ZH.draw(c, '第 ' + rv.idx + ' 手', rc.x + 300, rc.y + 100, 92, t.text, { weight: 'bold' });
      ZH.draw(c, who + (m === PASS ? '跳過' : '下在 ' + pointName(n, m)), rc.x + 300, rc.y + 230, 64, t.sub, { weight: '500' });
    }
    // What the computer thinks of this move.
    var vy = 755;
    if (i >= 0 && m !== PASS) {
      if (verdict === null) ZH.draw(c, '電腦正在看這一手…', X, vy, 72, t.sub, { weight: '500' });
      else if (verdict === 'bad') {
        ZH.draw(c, '這一手不太好', X, vy, 92, '#ff7a6e', { weight: 'bold' });
        if (alt !== undefined && alt !== PASS) ZH.draw(c, '下在 ' + pointName(n, alt) + ' 會比較好（虛線圈的地方）', X, vy + 115, 60, t.text, { weight: '500' });
      } else if (verdict === 'best') ZH.draw(c, '好棋！跟電腦想的一樣', X, vy, 84, t.accent, { weight: 'bold' });
      else ZH.draw(c, '這一手還不錯', X, vy, 76, t.text, { weight: 'bold' });
    }
    // Black's chances over the game.
    var gx = X, gy = 1040, gw = PANEL_W - 20, gh = 360, N = rv.moves.length;
    ZH.draw(c, '黑棋的機會', gx, gy - 48, 56, t.sub, { weight: '500' });
    c.save();
    WQ.rrect(c, gx, gy, gw, gh, 30); c.fillStyle = t.panel; c.fill(); c.clip();
    c.strokeStyle = WQ.hexToRgba(t.sub, 0.4); c.lineWidth = 3;
    if (c.setLineDash) c.setLineDash([12, 12]);
    c.beginPath(); c.moveTo(gx, gy + gh / 2); c.lineTo(gx + gw, gy + gh / 2); c.stroke();
    if (c.setLineDash) c.setLineDash([]);
    var px = function (j) { return gx + 20 + (gw - 40) * (N ? j / N : 0); };
    var py = function (j) {
      var w = rv.W[j], toB = rvToMoveBlack(rv, j);
      var bp = toB ? w : 1 - w;
      return gy + 20 + (gh - 40) * (1 - bp);
    };
    var j;
    if (rv.done > 1) {
      c.beginPath(); c.moveTo(px(0), gy + gh);
      for (j = 0; j < rv.done; j++) c.lineTo(px(j), py(j));
      c.lineTo(px(rv.done - 1), gy + gh); c.closePath();
      c.fillStyle = 'rgba(15,15,15,0.55)'; c.fill();
      c.beginPath();
      for (j = 0; j < rv.done; j++) { if (j) c.lineTo(px(j), py(j)); else c.moveTo(px(j), py(j)); }
      c.strokeStyle = t.accent; c.lineWidth = 6; c.stroke();
      for (j = 0; j < N; j++) {
        if (rvVerdict(rv, j) !== 'bad') continue;
        c.fillStyle = '#ff5a4e'; c.beginPath(); c.arc(px(j + 1), py(j + 1), 13, 0, 6.28); c.fill();
      }
    }
    c.strokeStyle = t.text; c.lineWidth = 5;
    c.beginPath(); c.moveTo(px(rv.idx), gy); c.lineTo(px(rv.idx), gy + gh); c.stroke();
    c.restore();
    if (rv.done <= N) {
      var pk = rv.done / (N + 1);
      ZH.draw(c, '電腦分析中 ' + Math.round(pk * 100) + '%', gx, gy + gh + 72, 54, t.sub, { weight: '500' });
      WQ.drawBar(c, gx + 640, gy + gh + 56, gw - 640, 30, pk);
    } else {
      var bads = 0;
      for (j = 0; j < N; j++) if (rvVerdict(rv, j) === 'bad') bads++;
      ZH.draw(c, bads ? '紅點是要注意的棋，共 ' + bads + ' 手' : '分析完了，沒有很差的棋，好棒！', gx, gy + gh + 72, 54, t.sub, { weight: '500' });
    }

    // Action buttons: 從這裡試下 + 匯出 SGF (web)
    var btns = [{ label: '從這裡試下', accent: true, ok: practiceFromReview }];
    if (WQ.IS_WEB) btns.push({ label: '匯出 SGF', accent: false, ok: function () { exportSgf(rv); } });
    var by = 1580, bh = 122, bgap = 36, bw = (gw - bgap * (btns.length - 1)) / btns.length;
    btns.forEach(function (bt, bi) {
      var bx = gx + bi * (bw + bgap);
      c.save();
      WQ.rrect(c, bx, by, bw, bh, 36);
      c.fillStyle = bt.accent ? WQ.hexToRgba(t.accent, 0.2) : t.panel; c.fill();
      c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba(bt.accent ? t.accent : t.sub, 0.6); c.stroke();
      WQ.drawFit(c, bt.label, bx + bw / 2, by + bh / 2, 58, bw - 40, bt.accent ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(bx, by, bw, bh, bt.ok);
    });

    WQ.drawToast(c, X, 1790, 'left');
    WQ.drawKeyGuide(c, X, 1935, [['arrows', '看棋', 'lr'], ['OK', rv.auto ? '停' : '播放'], ['返回', '選單']]);
  }

  function rvToMoveBlack(rv, j) {
    // Black moves first without handicap; with handicap white starts.
    var first = rv.handicap >= 2 ? WHITE : BLACK;
    return (j % 2 === 0) === (first === BLACK);
  }

  WQ.pointName = pointName;
  WQ.buildSgf = buildSgf;
  WQ.exportSgf = exportSgf;
  WQ.openReview = openReview;
  WQ.practiceFromReview = practiceFromReview;
  WQ.returnToReview = returnToReview;
  WQ.exitReview = exitReview;
  WQ.reviewMenu = reviewMenu;
  WQ.rvBoard = rvBoard;
  WQ.rvAnalyse = rvAnalyse;
  WQ.rvVerdict = rvVerdict;
  WQ.rvBias = rvBias;
  WQ.rvEdge = rvEdge;
  WQ.rvJump = rvJump;
  WQ.reviewKey = reviewKey;
  WQ.drawReview = drawReview;
  WQ.rvToMoveBlack = rvToMoveBlack;
})(window.WQ);
