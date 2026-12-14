/* Stickers & achievements (貼紙簿). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK, WHITE = Go.WHITE;

  // Stickers are earned by solving levels, winning games, playing with family
  // and watching a review. The emoji are drawn by the system emoji font.
  var STICKERS = [
    { id: 'lv1', e: '🌱', name: '小芽', how: '第一次過關', bg: '#7ed957' },
    { id: 'lv10', e: '⭐', name: '星星', how: '過了 10 關', bg: '#ffd23f' },
    { id: 'lv30', e: '🌟', name: '亮晶晶', how: '過了 30 關', bg: '#ffb347' },
    { id: 'lv60', e: '🏅', name: '獎牌', how: '過了 60 關', bg: '#ff8c42' },
    { id: 'lv100', e: '🏆', name: '獎盃', how: '過了 100 關', bg: '#f4a259' },
    { id: 'lvall', e: '👑', name: '皇冠', how: '全部的關卡都過關', bg: '#c084fc' },
    { id: 'lesson', e: '📖', name: '小書本', how: '學完「認識圍棋」', bg: '#60a5fa' },
    { id: 'cat0', e: '🐣', name: '小雞', how: '「入門」全部過關', bg: '#fde047' },
    { id: 'cat1', e: '🦊', name: '狐狸', how: '「吃子」全部過關', bg: '#fb923c' },
    { id: 'cat2', e: '🐢', name: '烏龜', how: '「死活」全部過關', bg: '#4ade80' },
    { id: 'cat3', e: '🦉', name: '貓頭鷹', how: '「數地和下棋」全部過關', bg: '#a78bfa' },
    { id: 'game1', e: '🎈', name: '氣球', how: '下完第一盤棋', bg: '#f87171' },
    { id: 'games10', e: '🚀', name: '火箭', how: '下完 10 盤棋', bg: '#38bdf8' },
    { id: 'win1', e: '🍭', name: '棒棒糖', how: '第一次贏電腦', bg: '#f472b6' },
    { id: 'win28', e: '🐰', name: '兔子', how: '贏 28 級的電腦', bg: '#fbcfe8' },
    { id: 'win25', e: '🐼', name: '熊貓', how: '贏 25 級的電腦', bg: '#d1d5db' },
    { id: 'win20', e: '🐯', name: '老虎', how: '贏 20 級的電腦', bg: '#fdba74' },
    { id: 'win15', e: '🦁', name: '獅子', how: '贏 15 級的電腦', bg: '#fcd34d' },
    { id: 'win10', e: '🐉', name: '龍', how: '贏 10 級的電腦', bg: '#86efac' },
    { id: 'board13', e: '🍀', name: '幸運草', how: '在 13 路棋盤贏電腦', bg: '#6ee7b7' },
    { id: 'board19', e: '🌈', name: '彩虹', how: '在 19 路棋盤贏電腦', bg: '#93c5fd' },
    { id: 'caps10', e: '🍪', name: '餅乾', how: '一盤棋吃掉 10 顆子', bg: '#d6a26a' },
    { id: 'pvp', e: '🤝', name: '好朋友', how: '跟家人下完一盤棋', bg: '#fca5a5' },
    { id: 'review', e: '🔍', name: '放大鏡', how: '第一次看覆盤', bg: '#7dd3fc' },
    { id: 'daily1', e: '📅', name: '小日曆', how: '第一次做完每日一題', bg: '#fda4af' },
    { id: 'streak3', e: '🔥', name: '小火苗', how: '每日一題連續 3 天', bg: '#fb7185' },
    { id: 'streak7', e: '🌞', name: '太陽', how: '每日一題連續 7 天', bg: '#facc15' },
    { id: 'streak30', e: '🌙', name: '月亮', how: '每日一題連續 30 天', bg: '#818cf8' },
    { id: 'games30', e: '🛸', name: '飛碟', how: '下完 30 盤棋', bg: '#5eead4' },
    { id: 'wins10', e: '🦄', name: '獨角獸', how: '贏電腦 10 盤', bg: '#f0abfc' },
    { id: 'pvp10', e: '🧸', name: '小熊', how: '跟家人下完 10 盤棋', bg: '#e9b77c' },
    { id: 'compass', e: '🧭', name: '指南針', how: '「方向感」全部過關', bg: '#94a3b8' },
    { id: 'rush5', e: '⚡', name: '閃電手', how: '吃子快打單局答對 5 題', bg: '#fde047' },
    { id: 'rush12', e: '🦅', name: '極速王', how: '吃子快打單局答對 12 題', bg: '#f97316' },
    { id: 'rank1', e: '🎖️', name: '升等星', how: '第一次升等成功', bg: '#fbbf24' },
    { id: 'rank25', e: '🥉', name: '銅牌棋士', how: '升等認證到 25 級', bg: '#d97706' },
    { id: 'rank20', e: '🥈', name: '銀牌棋士', how: '升等認證到 20 級', bg: '#94a3b8' },
    { id: 'rank15', e: '🥇', name: '金牌棋士', how: '升等認證到 15 級', bg: '#facc15' },
    { id: 'rank10', e: '💎', name: '十級高手', how: '升等認證到 10 級', bg: '#38bdf8' },
  ];

  var stk = {};
  function reloadStickers() {
    var d = WQ.load('weiqi.stickers', null) || {};
    Object.keys(stk).forEach(function (k) { delete stk[k]; });
    stk.got = d.got || {};
    ['games', 'wins', 'pvp', 'reviews', 'maxCaps'].forEach(function (k) { stk[k] = d[k] || 0; });
    stk.bestKyu = d.bestKyu || 99;
    stk.winSizes = d.winSizes || {};
  }
  reloadStickers();

  function stickerCount() { return STICKERS.filter(function (s) { return stk.got[s.id]; }).length; }

  function stickerEarned(id) {
    var n = WQ.solvedIn(WQ.ALL_LEVELS), CATS = WQ.CATS, daily = WQ.daily;
    switch (id) {
      case 'lv1': return n >= 1;
      case 'lv10': return n >= 10;
      case 'lv30': return n >= 30;
      case 'lv60': return n >= 60;
      case 'lv100': return n >= 100;
      case 'lvall': return n >= WQ.ALL_LEVELS.length;
      case 'lesson': return CATS[0] && WQ.solvedIn(CATS[0].chapters[0].levels) === CATS[0].chapters[0].levels.length;
      case 'cat0': case 'cat1': case 'cat2': case 'cat3':
        var ci = +id.charAt(3), lv = CATS[ci] ? WQ.catLevels(ci) : [];
        return lv.length > 0 && WQ.solvedIn(lv) === lv.length;
      case 'game1': return stk.games >= 1;
      case 'games10': return stk.games >= 10;
      case 'win1': return stk.wins >= 1;
      case 'win28': return stk.bestKyu <= 28;
      case 'win25': return stk.bestKyu <= 25;
      case 'win20': return stk.bestKyu <= 20;
      case 'win15': return stk.bestKyu <= 15;
      case 'win10': return stk.bestKyu <= 10;
      case 'board13': return !!stk.winSizes[13];
      case 'board19': return !!stk.winSizes[19];
      case 'caps10': return stk.maxCaps >= 10;
      case 'pvp': return stk.pvp >= 1;
      case 'review': return stk.reviews >= 1;
      case 'daily1': return daily.total >= 1;
      case 'streak3': return daily.best >= 3;
      case 'streak7': return daily.best >= 7;
      case 'streak30': return daily.best >= 30;
      case 'games30': return stk.games >= 30;
      case 'wins10': return stk.wins >= 10;
      case 'pvp10': return stk.pvp >= 10;
      case 'compass':
        var cc = WQ.chapterByKey('dir');
        return !!cc && WQ.solvedIn(cc.levels) === cc.levels.length;
      case 'rush5': return !!(WQ.rushStats && WQ.rushStats.best >= 5);
      case 'rush12': return !!(WQ.rushStats && WQ.rushStats.best >= 12);
      case 'rank1': return !!(WQ.rank && WQ.rank.currentKyu <= 29);
      case 'rank25': return !!(WQ.rank && WQ.rank.currentKyu <= 25);
      case 'rank20': return !!(WQ.rank && WQ.rank.currentKyu <= 20);
      case 'rank15': return !!(WQ.rank && WQ.rank.currentKyu <= 15);
      case 'rank10': return !!(WQ.rank && WQ.rank.currentKyu <= 10);
    }
    return false;
  }

  /** Grants every sticker whose condition now holds; shows them unless quiet. */
  function checkStickers(quiet) {
    var S = WQ.S;
    var fresh = STICKERS.filter(function (s) { return !stk.got[s.id] && stickerEarned(s.id); });
    if (!fresh.length) return;
    fresh.forEach(function (s) { stk.got[s.id] = Date.now(); });
    WQ.store('weiqi.stickers', stk);
    if (quiet) return;
    S.stickerQueue = (S.stickerQueue || []).concat(fresh.map(function (s) { return s.id; }));
    if (!S.stickerPop) nextSticker(1300);
  }

  function nextSticker(delay) {
    var S = WQ.S, id = S.stickerQueue && S.stickerQueue.shift();
    if (id) {
      var sp = STICKERS.filter(function (x) { return x.id === id; })[0];
      setTimeout(function () { WQ.Speech.say('得到新貼紙！' + sp.name); }, (delay || 0) + 300);
    }
    S.stickerPop = id ? { id: id, t0: WQ.now() + (delay || 0) } : null;
  }

  function stickerShowing() { return WQ.S.stickerPop && WQ.now() >= WQ.S.stickerPop.t0; }

  /** Called once per finished game (not missions or practice). */
  function recordGame(winner, detail) {
    var g = WQ.S.game;
    if (!g || g.counted || g.isPractice) return;
    g.counted = true;
    WQ.recordResult(g, winner, detail);
    stk.games++;
    var b = g.board, caps = g.pvp ? Math.max(b.capB, b.capW) : g.human === BLACK ? b.capB : b.capW;
    stk.maxCaps = Math.max(stk.maxCaps, caps);
    if (g.pvp) stk.pvp++;
    else if (winner === g.human) {
      stk.wins++;
      stk.bestKyu = Math.min(stk.bestKyu, g.kyu);
      stk.winSizes[g.size] = 1;
    }
    WQ.store('weiqi.stickers', stk);
    if (g.isRank && WQ.recordRankResult) WQ.recordRankResult(winner === g.human);
    checkStickers();
  }

  function drawSticker(c, s, x, y, R, got, tilt) {
    c.save();
    c.translate(x, y); c.rotate(tilt || 0);
    c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = R * 0.25; c.shadowOffsetY = R * 0.08;
    c.beginPath(); c.arc(0, 0, R, 0, 6.28);
    c.fillStyle = got ? '#ffffff' : 'rgba(255,255,255,0.10)'; c.fill();
    c.shadowColor = 'transparent';
    c.beginPath(); c.arc(0, 0, R * 0.88, 0, 6.28);
    if (got) {
      var gr = c.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, s.bg); gr.addColorStop(1, WQ.hexToRgba(s.bg, 0.8));
      c.fillStyle = gr;
    } else c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fill();
    c.font = Math.round(R * 1.05) + 'px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (got) c.fillText(s.e, 0, R * 0.08);
    else {
      c.globalAlpha = 0.18; c.fillText(s.e, 0, R * 0.08);
      c.globalAlpha = 1; WQ.drawLock(c, 0, R * 0.05, R * 0.55, 'rgba(255,255,255,0.75)');
    }
    // Shine.
    if (got) {
      c.globalAlpha = 0.35; c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(-R * 0.38, -R * 0.5, R * 0.28, R * 0.13, -0.6, 0, 6.28); c.fill();
    }
    c.restore();
  }

  var STK_GRID = {};
  function openStickers() {
    WQ.transition(function () {
      WQ.S.screen = 'stickers'; WQ.S.tsT0 = WQ.now();
      if (WQ.S.stkSel === undefined) WQ.S.stkSel = 0;
    });
  }

  function drawStickers(c) {
    var t = WQ.theme(), S = WQ.S, sel = S.stkSel, tm = WQ.now(), PORT = WQ.PORT, W = WQ.W;
    WQ.drawTsTitle(c, '我的貼紙', '收集了 ' + stickerCount() + ' / ' + STICKERS.length + ' 張');
    if (!PORT) WQ.drawIntro(c, '過關、贏棋、每日一題、跟家人下棋，都可以得到貼紙喔！', 440);
    WQ.drawFocus(c, WQ.gridRect(sel, STK_GRID));
    STICKERS.forEach(function (s, i) {
      var rc = WQ.gridRect(i, STK_GRID), got = !!stk.got[s.id], cx = rc.x + rc.w / 2;
      c.save();
      WQ.drawCardBg(c, rc, i === sel, i * 0.4);
      var bob = i === sel ? Math.sin(tm / 300) * 8 : 0, tilt = got ? ((i * 37) % 11 - 5) * 0.02 : 0;
      var sk2 = rc.h / 300;
      drawSticker(c, s, cx, rc.y + 118 * sk2 + bob, 92 * sk2, got, tilt);
      ZH.draw(c, got ? s.name : '？', cx, rc.y + 252 * sk2, PORT ? 44 : 50, i === sel ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
    });
    var s = STICKERS[sel], got = !!stk.got[s.id];
    if (PORT) {
      var iy = WQ.gridRect(STICKERS.length - 1, STK_GRID);
      iy = iy.y + iy.h + 120;
      ZH.draw(c, got ? s.name : '還沒拿到', W / 2, iy, 72, got ? t.accent : t.sub, { weight: 'bold', align: 'center' });
      WQ.drawFit(c, (got ? '' : '怎麼拿：') + s.how, W / 2, iy + 110, 56, WQ.PW, t.text, { weight: '500', align: 'center' });
    } else {
      var w1 = ZH.draw(c, got ? s.name : '還沒拿到', 196, 1880, 80, got ? t.accent : t.sub, { weight: 'bold' });
      ZH.draw(c, (got ? '' : '怎麼拿：') + s.how, 196 + w1 + 80, 1886, 62, t.text, { weight: '500' });
    }
    WQ.gridHits(STICKERS.length, STK_GRID, function () { return S.stkSel; }, function (i) { S.stkSel = i; }, false);
    WQ.drawKeyGuide(c, 210, 2040, [['arrows', '選擇'], ['返回', '回到主畫面']]);
  }

  function stickersKey(k) {
    if (k === 'back') { Sound.back(); WQ.toMenu(); return; }
    if (k === 'ok') return;
    WQ.S.stkSel = WQ.gridKey(k, WQ.S.stkSel, STICKERS.length, STK_GRID.cols);
  }

  /** "You got a new sticker!" card on top of everything. */
  function drawStickerPop(c) {
    var t = WQ.theme(), S = WQ.S, p = S.stickerPop, s = STICKERS.filter(function (x) { return x.id === p.id; })[0], tm = WQ.now();
    var W = WQ.W, H = WQ.H, PORT = WQ.PORT;
    var k = WQ.ease.outCubic(WQ.prog(p.t0, 350)), sk = WQ.ease.outBack(WQ.prog(p.t0, 650, 150));
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.7 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    if (PORT) c.translate(0, (H - 2160) / 2);
    var cx = W / 2, cy = 900;
    c.save(); c.translate(cx, cy); c.rotate(tm / 2500);
    for (var i = 0; i < 16; i++) {
      c.rotate(Math.PI / 8);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(-70 * sk, -820 * sk); c.lineTo(70 * sk, -820 * sk); c.closePath();
      c.fillStyle = WQ.hexToRgba(s.bg, 0.16); c.fill();
    }
    c.restore();
    WQ.drawFit(c, '得到新貼紙！', cx, 300, 150, W - 120, t.accent, { weight: '900', serif: true, align: 'center' });
    drawSticker(c, s, cx, cy, 330 * sk, true, Math.sin(tm / 500) * 0.06);
    ZH.draw(c, s.name, cx, 1380, 120, '#ffffff', { weight: 'bold', align: 'center' });
    WQ.drawFit(c, s.how, cx, 1560, 70, W - 120, 'rgba(255,255,255,0.85)', { weight: '500', align: 'center' });
    var more = S.stickerQueue && S.stickerQueue.length;
    ZH.draw(c, WQ.okWord(more ? '按 OK 看下一張' : '按 OK 繼續'), cx, 1820 + Math.sin(tm / 260) * 8, 70, t.accent, { weight: 'bold', align: 'center' });
    c.restore();
  }

  WQ.STICKERS = STICKERS;
  WQ.stk = stk;
  WQ.reloadStickers = reloadStickers;
  WQ.STK_GRID = STK_GRID;
  WQ.stickerCount = stickerCount;
  WQ.stickerEarned = stickerEarned;
  WQ.checkStickers = checkStickers;
  WQ.nextSticker = nextSticker;
  WQ.stickerShowing = stickerShowing;
  WQ.recordGame = recordGame;
  WQ.drawSticker = drawSticker;
  WQ.openStickers = openStickers;
  WQ.drawStickers = drawStickers;
  WQ.stickersKey = stickersKey;
  WQ.drawStickerPop = drawStickerPop;
})(window.WQ);
