/* Kyu rank promotion challenge system (棋力升等認證 30 級 → 10 級). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK;
  var MAX_RANK = 30, MIN_RANK = 10;

  var rank = {};
  function reloadRank() {
    var d = WQ.load('weiqi.rank', null) || {};
    Object.keys(rank).forEach(function (k) { delete rank[k]; });
    rank.currentKyu = (typeof d.currentKyu === 'number' && d.currentKyu >= MIN_RANK && d.currentKyu <= MAX_RANK) ? d.currentKyu : MAX_RANK;
    rank.recent = Array.isArray(d.recent) ? d.recent.slice() : [];
    rank.history = Array.isArray(d.history) ? d.history.slice() : [];
  }
  reloadRank();
  function saveRank() { WQ.store('weiqi.rank', rank); }

  /** Number of wins in the current rolling window (up to 3 games). */
  function rankWins() {
    var n = 0;
    for (var i = 0; i < rank.recent.length; i++) if (rank.recent[i] === 1) n++;
    return n;
  }

  /** Wins still needed to reach 2 wins out of the last 3 games at currentKyu. */
  function rankWinsNeeded() {
    if (rank.currentKyu <= MIN_RANK) return 0;
    var tail = rank.recent.slice(-2), w = 0;
    for (var i = 0; i < tail.length; i++) if (tail[i] === 1) w++;
    return w >= 1 ? 1 : 2;
  }

  function rankMenuLabel() {
    return rank.currentKyu > MIN_RANK
      ? '升等挑戰（目前 ' + rank.currentKyu + ' 級）'
      : '升等挑戰（已達 ' + MIN_RANK + ' 級）';
  }

  function rankStatusText() {
    if (rank.currentKyu <= MIN_RANK) return '已經拿到最高 ' + MIN_RANK + ' 級認證！';
    return '再贏 ' + rankWinsNeeded() + ' 盤就能升到 ' + (rank.currentKyu - 1) + ' 級！';
  }

  /** Starts an official rank promotion match against same-kyu AI (standard scoring, no handicap/undo/hints). */
  function startRankGame() {
    var sz = WQ.settings.size || 9;
    var rules = {
      allowPass: true,
      autoJudge: 'end',
      komi: 7.5,
      handicap: 0,
      winMode: 'score',
      atariAssist: 'off',
    };
    WQ.transition(function () {
      WQ.enterGame({
        size: sz,
        human: BLACK,
        kyu: rank.currentKyu,
        rules: rules,
        moves: [],
        pvp: false,
        isRank: true,
      });
    });
  }

  /** Records a finished rank match result; returns { promoted, newKyu }. */
  function recordRankResult(won) {
    if (rank.currentKyu <= MIN_RANK) return { promoted: false, newKyu: rank.currentKyu };
    rank.recent.push(won ? 1 : 0);
    if (rank.recent.length > 3) rank.recent = rank.recent.slice(rank.recent.length - 3);
    var wins = rankWins();
    if (wins >= 2) {
      rank.currentKyu--;
      rank.recent = [];
      var d = WQ.dayStr();
      rank.history.unshift({ kyu: rank.currentKyu, d: d });
      saveRank();
      showRankPop(rank.currentKyu, d);
      return { promoted: true, newKyu: rank.currentKyu };
    }
    saveRank();
    return { promoted: false, newKyu: rank.currentKyu };
  }

  function showRankPop(kyu, d) {
    var pieces = [];
    for (var i = 0; i < 80; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = 900 + Math.random() * 1400;
      pieces.push({
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        s: 16 + Math.random() * 20, color: ['#ffd23f', '#ff6b6b', '#4ecdc4', '#ffffff', '#c084fc'][i % 5],
      });
    }
    WQ.S.rankPop = { kyu: kyu, d: d || WQ.dayStr(), t0: WQ.now() + 450, pieces: pieces };
    setTimeout(function () {
      WQ.Speech.say('恭喜你升到 ' + kyu + ' 級了！');
    }, 650);
  }

  function rankShowing() { return !!(WQ.S.rankPop && WQ.now() >= WQ.S.rankPop.t0); }
  function dismissRankPop() {
    if (!WQ.S.rankPop) return;
    WQ.S.rankPop = null;
    Sound.select();
  }

  /** Draws a crisp vector 5-point golden star badge. */
  function drawStarBadge(c, cx, cy, R, label) {
    c.save();
    c.translate(cx, cy);
    // Outer medal circle
    c.shadowColor = 'rgba(255,200,40,0.55)'; c.shadowBlur = R * 0.45;
    c.beginPath(); c.arc(0, 0, R, 0, 6.28);
    var gr = c.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R);
    gr.addColorStop(0, '#fff7c2'); gr.addColorStop(0.45, '#f5c542'); gr.addColorStop(1, '#b87714');
    c.fillStyle = gr; c.fill();
    c.shadowBlur = 0;
    c.lineWidth = Math.max(4, R * 0.06); c.strokeStyle = '#fff3b0'; c.stroke();
    // 5-point star silhouette behind label
    c.beginPath();
    for (var i = 0; i < 10; i++) {
      var ang = -Math.PI / 2 + i * Math.PI / 5;
      var rad = i % 2 === 0 ? R * 0.78 : R * 0.38;
      if (i === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.28)'; c.fill();
    if (label) {
      ZH.draw(c, label, 0, R * 0.04, Math.round(R * 0.42), '#3b2100', { weight: '900', align: 'center' });
    }
    c.restore();
  }

  /** Draws the rank challenge progress box inside the game panel (landscape & portrait). */
  function drawRankBox(c, X, topY) {
    var t = WQ.theme(), PORT = WQ.PORT, W = WQ.PANEL_W;
    var bx = PORT ? X - 10 : WQ.PANEL_X, by = topY !== undefined ? topY : (PORT ? WQ.belowBoard() + 170 : 1150);
    var bw = W, bh = PORT ? 245 : 270;
    c.save();
    WQ.rrect(c, bx, by, bw, bh, PORT ? 42 : 50); c.fillStyle = t.panel; c.fill();
    c.lineWidth = 5; c.strokeStyle = WQ.hexToRgba(t.accent, 0.7); c.stroke();
    c.restore();

    var pad = PORT ? 36 : 44;
    var title = rank.currentKyu > MIN_RANK
      ? '升等戰：目標 ' + (rank.currentKyu - 1) + ' 級'
      : MIN_RANK + ' 級認證挑戰';
    WQ.drawFit(c, title, bx + pad, by + (PORT ? 62 : 70), PORT ? 56 : 64, bw - pad * 2, t.accent, { weight: 'bold' });
    WQ.drawFit(c, rankStatusText(), bx + pad, by + (PORT ? 132 : 148), PORT ? 44 : 52, bw - pad * 2, t.text, { weight: 'bold' });

    // Rolling 3-game window dots (wins vs remaining).
    var r = PORT ? 18 : 22, step = r * 2.8, dotY = by + (PORT ? 198 : 216);
    for (var i = 0; i < 3; i++) {
      var dx = bx + pad + r + i * step;
      var val = rank.recent[i];
      c.save();
      c.beginPath(); c.arc(dx, dotY, r, 0, 6.28);
      if (val === 1) { c.fillStyle = t.accent; c.fill(); }
      else if (val === 0) { c.fillStyle = 'rgba(255,90,78,0.45)'; c.fill(); c.lineWidth = 4; c.strokeStyle = '#ff7a6e'; c.stroke(); }
      else { c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba(t.sub, 0.65); c.stroke(); }
      c.restore();
    }
    var noteX = bx + pad + 3 * step + 20;
    WQ.drawFit(c, '近三盤贏兩盤就升級・不能悔棋', noteX, dotY, PORT ? 38 : 44, bx + bw - pad - noteX, t.sub, { weight: '500' });
  }

  /** Full-screen promotion certificate celebration overlay. */
  function drawRankPop(c) {
    var t = WQ.theme(), S = WQ.S, p = S.rankPop, tm = WQ.now(), W = WQ.W, H = WQ.H, PORT = WQ.PORT;
    var k = WQ.ease.outCubic(WQ.prog(p.t0, 400)), sk = WQ.ease.outBack(WQ.prog(p.t0, 650, 150));
    var cx = W / 2, cy = PORT ? H / 2 : H / 2;
    var cw2 = PORT ? W - 100 : 2100, chh = PORT ? 1960 : 1680;
    var x = cx - cw2 / 2, y = cy - chh / 2 + (1 - k) * 120;

    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.76 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;

    // Certificate background card with double gold frame
    c.shadowColor = 'rgba(0,0,0,0.65)'; c.shadowBlur = 90;
    WQ.rrect(c, x, y, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 10; c.strokeStyle = '#f5c542'; c.stroke();
    WQ.rrect(c, x + 28, y + 28, cw2 - 56, chh - 56, 48);
    c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba('#f5c542', 0.45); c.stroke();

    // Rotating golden rays behind badge
    var badgeY = y + (PORT ? 620 : 620);
    c.save(); c.translate(cx, badgeY); c.rotate(tm / 2800);
    for (var i = 0; i < 16; i++) {
      c.rotate(Math.PI / 8);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(-55 * sk, -(PORT ? 440 : 540) * sk); c.lineTo(55 * sk, -(PORT ? 440 : 540) * sk); c.closePath();
      c.fillStyle = 'rgba(245,197,66,0.12)'; c.fill();
    }
    c.restore();

    WQ.drawFit(c, '棋力升等證書', cx, y + (PORT ? 200 : 210), PORT ? 112 : 140, cw2 - 140, '#f5c542', { weight: '900', serif: true, align: 'center' });
    drawStarBadge(c, cx, badgeY, (PORT ? 230 : 250) * sk, p.kyu + ' 級');

    WQ.drawFit(c, '恭喜你升到 ' + p.kyu + ' 級了！', cx, y + (PORT ? 1050 : 1030), PORT ? 88 : 110, cw2 - 140, t.text, { weight: '900', align: 'center' });
    var sub = p.kyu <= MIN_RANK ? '你已經拿到最高 10 級認證，太厲害了！' : '繼續挑戰，下一個目標是 ' + (p.kyu - 1) + ' 級！';
    WQ.drawFit(c, sub, cx, y + (PORT ? 1230 : 1190), PORT ? 56 : 66, cw2 - 160, t.accent, { weight: 'bold', align: 'center' });
    ZH.draw(c, '認證日期：' + p.d, cx, y + (PORT ? 1390 : 1340), PORT ? 48 : 54, t.sub, { weight: '500', align: 'center' });

    ZH.draw(c, WQ.okWord('按 OK 繼續'), cx, y + chh - (PORT ? 180 : 150) + Math.sin(tm / 260) * 8, PORT ? 64 : 70, '#f5c542', { weight: 'bold', align: 'center' });

    // Confetti burst
    if (p.pieces) {
      var age = (tm - p.t0) / 1000;
      if (age >= 0 && age < 3.5) {
        p.pieces.forEach(function (q) {
          var px = cx + q.vx * age, py = badgeY + q.vy * age + 1350 * age * age;
          c.save(); c.translate(px, py); c.rotate(q.rot + q.vr * age);
          c.globalAlpha = WQ.clamp(3.5 - age, 0, 1) * k;
          c.fillStyle = q.color; c.fillRect(-q.s / 2, -q.s / 4, q.s, q.s / 2);
          c.restore();
        });
      }
    }
    c.restore();
  }

  WQ.MAX_RANK = MAX_RANK;
  WQ.MIN_RANK = MIN_RANK;
  WQ.rank = rank;
  WQ.reloadRank = reloadRank;
  WQ.saveRank = saveRank;
  WQ.rankWins = rankWins;
  WQ.rankWinsNeeded = rankWinsNeeded;
  WQ.rankMenuLabel = rankMenuLabel;
  WQ.rankStatusText = rankStatusText;
  WQ.startRankGame = startRankGame;
  WQ.recordRankResult = recordRankResult;
  WQ.showRankPop = showRankPop;
  WQ.rankShowing = rankShowing;
  WQ.dismissRankPop = dismissRankPop;
  WQ.drawStarBadge = drawStarBadge;
  WQ.drawRankBox = drawRankBox;
  WQ.drawRankPop = drawRankPop;
})(window.WQ);
