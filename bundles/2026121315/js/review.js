/* Post-game AI review (覆盤). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK, WHITE = Go.WHITE, EMPTY = Go.EMPTY, PASS = Go.PASS;

  // Steps through a finished game. In the background the computer looks at
  // every position; a move that loses a lot of winning chances is marked
  // "不太好" with the computer's choice shown beside it.
  var COORD_LETTERS = 'ABCDEFGHJKLMNOPQRST';
  function pointName(n, p) { return COORD_LETTERS.charAt(p % n) + (n - Math.floor(p / n)); }

  function openReview() {
    var S = WQ.S, g = S.game;
    if (!g || !g.moves.length) { WQ.toast('還沒有下棋喔'); return; }
    WQ.ai.cancel();
    WQ.stk.reviews++; WQ.store('weiqi.stickers', WQ.stk);
    var rv = {
      moves: g.moves.slice(), size: g.size, handicap: g.rules.handicap || 0, human: g.human, pvp: !!g.pvp,
      idx: g.moves.length, W: [], best: [], done: 0, auto: false, next: 0, t0: WQ.now(),
    };
    WQ.transition(function () {
      S.overlay = null; S.toast = null;
      S.rv = rv; S.screen = 'review'; S.tsT0 = WQ.now();
      rvAnalyse(rv, 0);
    });
    WQ.checkStickers();
  }

  function rvBoard(rv, i) { return WQ.replay(rv.size, rv.moves.slice(0, i), rv.handicap); }

  function rvAnalyse(rv, i) {
    var S = WQ.S;
    if (S.rv !== rv || S.screen !== 'review' || i > rv.moves.length) return;
    var b = rvBoard(rv, i), n = rv.size;
    var playouts = n <= 9 ? 1500 : n <= 13 ? 1800 : 2200, millis = n <= 9 ? 500 : n <= 13 ? 800 : 1100;
    WQ.ai.analyse(b, playouts, millis).then(function (r) {
      if (S.rv !== rv) return;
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

  function reviewKey(k) {
    var S = WQ.S, rv = S.rv;
    if (k === 'back') {
      Sound.back(); WQ.ai.cancel();
      WQ.transition(function () { S.screen = 'game'; S.rv = null; S.overlay = S.result ? WQ.resultList() : null; if (S.overlay) S.overlay.t0 = WQ.now(); });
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
    if (rv.auto && tm >= rv.next) {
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
    var vy = 760;
    if (i >= 0 && m !== PASS) {
      if (verdict === null) ZH.draw(c, '電腦正在看這一手…', X, vy, 72, t.sub, { weight: '500' });
      else if (verdict === 'bad') {
        ZH.draw(c, '這一手不太好', X, vy, 92, '#ff7a6e', { weight: 'bold' });
        if (alt !== undefined && alt !== PASS) ZH.draw(c, '下在 ' + pointName(n, alt) + ' 會比較好（虛線圈的地方）', X, vy + 120, 60, t.text, { weight: '500' });
      } else if (verdict === 'best') ZH.draw(c, '好棋！跟電腦想的一樣', X, vy, 84, t.accent, { weight: 'bold' });
      else ZH.draw(c, '這一手還不錯', X, vy, 76, t.text, { weight: 'bold' });
    }
    // Black's chances over the game.
    var gx = X, gy = 1060, gw = PANEL_W - 20, gh = 380, N = rv.moves.length;
    ZH.draw(c, '黑棋的機會', gx, gy - 50, 56, t.sub, { weight: '500' });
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
      ZH.draw(c, '電腦分析中 ' + Math.round(pk * 100) + '%', gx, gy + gh + 80, 54, t.sub, { weight: '500' });
      WQ.drawBar(c, gx + 520, gy + gh + 64, gw - 520, 30, pk);
    } else {
      var bads = 0;
      for (j = 0; j < N; j++) if (rvVerdict(rv, j) === 'bad') bads++;
      ZH.draw(c, bads ? '紅點是要注意的棋，共 ' + bads + ' 手' : '分析完了，沒有很差的棋，好棒！', gx, gy + gh + 80, 54, t.sub, { weight: '500' });
    }
    WQ.drawToast(c, X, 1740, 'left');
    WQ.drawKeyGuide(c, X, 1930, [['arrows', '看棋', 'lr'], ['OK', rv.auto ? '停' : '播放'], ['返回', '結束']]);
    ZH.draw(c, '左右鍵：一手一手看', X, 1620, 54, WQ.hexToRgba(t.sub, 0.85), { weight: '500' });
    ZH.draw(c, '上下鍵：跳到要注意的棋', X, 1710, 54, WQ.hexToRgba(t.sub, 0.85), { weight: '500' });
  }

  function rvToMoveBlack(rv, j) {
    // Black moves first without handicap; with handicap white starts.
    var first = rv.handicap ? WHITE : BLACK;
    return (j % 2 === 0) === (first === BLACK);
  }

  WQ.pointName = pointName;
  WQ.openReview = openReview;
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
