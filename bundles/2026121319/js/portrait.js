/* Portrait phone/tablet layout (手機直式版面). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK, WHITE = Go.WHITE, PASS = Go.PASS;

  // A phone or tablet held upright gets its own layout: 1440 units wide and as
  // tall as the screen. The board sits under the players, the words and the
  // buttons under the board.
  var PM = 70, PW = 1440 - 2 * PM; // portrait margin and content width

  function setGrid(G, x, y, cols, cw, ch, gx, gy) { G.x = x; G.y = y; G.cols = cols; G.cw = cw; G.ch = ch; G.gx = gx; G.gy = gy; }

  function setLayout() {
    var iw = window.innerWidth, ih = window.innerHeight, port = ih > iw * 1.1;
    var w = port ? 1440 : 3840, h = port ? Math.round(WQ.clamp(1440 * ih / iw, 2700, 3600)) : 2160;
    if (w === WQ.W && h === WQ.H && WQ.CAT_GRID.cols) return;
    WQ.W = w; WQ.H = h; WQ.PORT = port;
    WQ.PANEL_X = port ? PM : 2250; WQ.PANEL_W = port ? PW : 1440;
    if (port) {
      var top = 685, avail = h - top - 290;
      setGrid(WQ.CAT_GRID, PM, top, 1, PW, Math.min(500, Math.floor(avail / 4) - 34), 0, 34);
      setGrid(WQ.CHAPTER_GRID, PM, 650, 1, PW, Math.min(260, Math.floor((h - 650 - 300) / 9) - 26), 0, 26);
      setGrid(WQ.LEVEL_GRID, PM, 650, 3, 410, Math.min(540, Math.floor((h - 650 - 300) / 4) - 36), 35, 36);
      setGrid(WQ.STK_GRID, PM, 560, 4, 307, Math.min(220, Math.floor((h - 560 - 520) / 10) - 12), 24, 12);
    } else {
      setGrid(WQ.CAT_GRID, 190, 560, 4, 815, 1290, 66, 0);
      setGrid(WQ.CHAPTER_GRID, 190, 560, 4, 815, 300, 66, 46);
      setGrid(WQ.LEVEL_GRID, 190, 560, 5, 640, 600, 65, 70);
      setGrid(WQ.STK_GRID, 190, 510, 8, 398, 240, 34, 18);
    }
    WQ.focusBox = null; WQ.S.recScroll = 0;
    WQ.resetParticles();
  }

  /** Top of the space under the board (portrait). */
  function belowBoard() { var g = WQ.gameGeom(); return g.y + g.S + 50; }
  /** Font size that makes text fit in maxW (never larger than F). */
  function fitF(c, text, F, maxW, opt) {
    var w = ZH.measure(c, text, F, opt);
    return w > maxW ? Math.floor(F * maxW / w) : F;
  }
  function drawFit(c, text, x, y, F, maxW, color, opt) { return ZH.draw(c, text, x, y, fitF(c, text, F, maxW, opt), color, opt); }

  function drawToastP(c, t, age, a) {
    var W = WQ.W, H = WQ.H, S = WQ.S;
    var F = 58, lines = WQ.wrapText(c, S.toast.text, PW - 120, F, { weight: 'bold' }), lh = 96;
    var w = 0;
    lines.forEach(function (ln) { w = Math.max(w, ZH.measure(c, ln, F, { weight: 'bold' })); });
    w += 110;
    var h = 70 + lines.length * lh, yy = H - 290 - h + (1 - WQ.ease.outCubic(Math.min(1, age / 300))) * 40;
    c.save(); c.globalAlpha = a;
    WQ.rrect(c, (W - w) / 2, yy, w, h, Math.min(70, h / 2)); c.fillStyle = t.bg[1]; c.fill();
    c.fillStyle = WQ.hexToRgba(t.accent, 0.18); c.fill();
    c.lineWidth = 5; c.strokeStyle = WQ.hexToRgba(t.accent, 0.75); c.stroke();
    lines.forEach(function (ln, i) { ZH.draw(c, ln, W / 2, yy + 35 + lh / 2 + i * lh, F, t.text, { weight: 'bold', align: 'center' }); });
    c.restore();
  }

  function drawMenuP(c) {
    var t = WQ.theme(), S = WQ.S, tm = WQ.now(), W = WQ.W, H = WQ.H;
    var main = WQ.menuPage === 'main', intro = WQ.ease.outCubic(WQ.prog(WQ.menuT0, 700));
    c.save(); c.globalAlpha = intro;
    ZH.draw(c, main ? '圍棋' : '開始下棋', PM, 200 - (1 - intro) * 50, main ? 150 : 130, t.text, { weight: '900', serif: true });
    var how = main ? (S.pointer === 'mouse' ? '用滑鼠點一點，一起來下圍棋' : '用手指點一點，一起來下圍棋') : '選好設定，就可以開始了';
    ZH.draw(c, how, PM + 4, 335, 56, t.sub, { weight: '500' });
    c.fillStyle = t.accent; c.fillRect(PM + 4, 395, 240 * intro, 8);
    c.restore();
    if (main && WQ.drawProfilePill) WQ.drawProfilePill(c);
    var L = menuListP(), g = WQ.menuGeom(), demo = WQ.demo;
    if (g.S >= 400) {
      WQ.updateDemo();
      var fadeAll = demo.clearT0 ? 1 - WQ.clamp((tm - demo.clearT0) / 700, 0, 1) : 1;
      WQ.drawStonesOn(c, g, demo.board, demo.drops, { fadeAll: fadeAll });
    }
    WQ.mainMenu.draw(c, PM, L.y, PW, L.h, L.gap, { fontSize: L.fs });
    WQ.drawToast(c);
    if (!main) WQ.drawKeyGuide(c, 0, 0, [['返回', '回到主畫面']]);
    c.save(); c.globalAlpha = 0.6;
    ZH.draw(c, '版本 ' + WQ.BUNDLE_VERSION + (S.pendingUpdate ? '　新版本下載好了' : ''), W - PM, H - 45, 34, t.sub, { align: 'right' });
    c.restore();
  }
  /** Main menu list in portrait: big items at the bottom, the demo board above. */
  function menuListP() {
    var main = WQ.menuPage === 'main', mm = WQ.mainMenu, n = mm ? mm.items.length : 6;
    var h = main ? 190 : 150, gap = main ? 20 : 16, bottom = main ? 110 : 290;
    var y = WQ.H - bottom - n * (h + gap) + gap;
    return { y: y, h: h, gap: gap, fs: main ? 88 : 64 };
  }
  function menuGeomP() {
    var L = menuListP(), top = 450, size = Math.min(PW, L.y - top - 60);
    return WQ.boardGeom(WQ.settings.size, (WQ.W - size) / 2, top, Math.max(size, 1), false);
  }

  function drawTsTitleP(c, title, sub) {
    var t = WQ.theme(), intro = WQ.ease.outCubic(WQ.prog(WQ.S.tsT0, 600));
    c.save(); c.globalAlpha = intro;
    drawFit(c, title, PM, 190 - (1 - intro) * 40, 120, PW, t.text, { weight: '900', serif: true });
    if (sub) ZH.draw(c, sub, PM + 4, 330, 60, t.sub, { weight: '500' });
    c.fillStyle = t.accent; c.fillRect(PM + 6, 400, 220 * intro, 8);
    c.restore();
  }
  /** The line under a title (portrait: up to three lines). */
  function drawIntro(c, text, y) {
    var t = WQ.theme();
    if (!WQ.PORT) { ZH.draw(c, text, 196, y, y < 460 ? 60 : 62, t.sub, { weight: '500' }); return; }
    var yy = 465;
    WQ.wrapText(c, text, PW, 48, { weight: '500' }).slice(0, 3).forEach(function (ln) { ZH.draw(c, ln, PM + 4, yy, 48, t.sub, { weight: '500' }); yy += 68; });
  }

  // ---- game screen
  function drawPanelTopP(c) {
    var t = WQ.theme(), S = WQ.S, game = S.game, b = game.board, tm = WQ.now();
    var capGoal = WQ.captureGoal ? WQ.captureGoal(game.rules) : 0;
    var head = game.ts ? '小對局任務　' + WQ.lvName('mission', game.ts.lv) + '　電腦 ' + WQ.difficulty().label
      : (game.isRank ? '升等挑戰　' : game.isPractice ? '覆盤試下　' : '') + game.size + ' 路　' + (game.pvp ? '兩個人下' : '電腦 ' + WQ.difficulty().label) + (capGoal ? '　先吃 ' + capGoal + ' 顆' : '');
    var hiHead = !!(game.isPractice || game.isRank);
    drawFit(c, head, PM, 92, 56, PW, hiHead ? t.accent : t.sub, { weight: hiHead ? 'bold' : '500' });
    [BLACK, WHITE].forEach(function (color) {
      var rc = WQ.cardRect(color), active = b.toMove === color && !S.result, human = color === game.human;
      c.save();
      WQ.rrect(c, rc.x, rc.y, rc.w, rc.h, 44);
      if (active) {
        var pulse = 0.5 + 0.5 * Math.sin(tm / 400);
        c.shadowColor = t.accent; c.shadowBlur = 24 + 24 * pulse; c.fillStyle = t.panelHi; c.fill();
        c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5 + 0.5 * pulse); c.stroke();
      } else { c.fillStyle = t.panel; c.fill(); }
      c.restore();
      var popK = S.pops[color] ? WQ.prog(S.pops[color], 450) : 1, iconS = popK < 1 ? 1 + 0.25 * Math.sin(Math.PI * popK) : 1;
      WQ.drawStone(c, color, rc.x + 105, rc.y + rc.h / 2, 64 * iconS, 1, 0);
      var name = color === BLACK ? '黑棋' : '白棋', who = game.pvp ? name : human ? '你' : '電腦';
      ZH.draw(c, who, rc.x + 205, rc.y + 82, 72, human && !game.pvp ? t.accent : t.text, { weight: 'bold' });
      var caps = color === BLACK ? b.capB : b.capW;
      var capTxt = capGoal ? (game.pvp ? '' : name + '・') + '吃 ' + caps + ' / ' + capGoal + ' 顆' : (game.pvp ? '' : name + '・') + '吃 ' + caps + ' 顆';
      drawFit(c, capTxt, rc.x + 205, rc.y + 172, 50, rc.w - 230, capGoal && caps > 0 ? t.accent : t.sub, { weight: capGoal ? 'bold' : '500' });
    });
  }
  function statusLineP(c, status, y) {
    var t = WQ.theme(), S = WQ.S, tm = WQ.now();
    var sw = status ? ZH.draw(c, status, PM, y, 92, t.text, { weight: 'bold' }) : 0;
    if (S.thinking) {
      for (var i = 0; i < 3; i++) {
        var k = 0.5 + 0.5 * Math.sin(tm / 160 - i * 0.9);
        WQ.drawStone(c, i % 2 ? WHITE : BLACK, PM + sw + 80 + i * 70, y + 8 - k * 24, 24, 0.5 + 0.5 * k, 0);
      }
    }
    return sw;
  }
  function drawPanelBottomP(c) {
    var t = WQ.theme(), S = WQ.S, game = S.game, b = game.board, Y = belowBoard(), W = WQ.W;
    var status = S.result ? '下完了'
      : game.pvp ? (S.thinking ? '正在計算' : '輪到' + (b.toMove === BLACK ? '黑棋' : '白棋'))
      : S.thinking && b.toMove === game.human ? '正在計算'
        : S.thinking ? '電腦在想'
          : b.toMove === game.human ? '輪到你了' : '';
    statusLineP(c, status, Y + 70);
    var rl = game.rules, capGoal = WQ.captureGoal ? WQ.captureGoal(rl) : 0;
    var info = game.isRank ? '第 ' + b.moveCount + ' 手　貼目 7.5'
      : '第 ' + b.moveCount + ' 手　' + (capGoal ? '吃子棋' : (rl.komi ? '貼目 ' + rl.komi : '不貼目')) + (rl.handicap ? '　讓 ' + rl.handicap + ' 子' : '');
    ZH.draw(c, info, W - PM, Y + 80, 48, t.sub, { weight: '500', align: 'right' });
    if (game.ts) WQ.drawMissionBox(c, PM + 10);
    else if (game.isRank && WQ.drawRankBox) WQ.drawRankBox(c, PM + 10);
    else if (capGoal) {
      var bx0 = PM, by0 = Y + 210, bw0 = PW;
      ZH.draw(c, '目標：先吃 ' + capGoal + ' 顆就贏', bx0, by0, 56, t.accent, { weight: 'bold' });
      WQ.drawBar(c, bx0, by0 + 68, bw0 / 2 - 25, 34, Math.min(1, b.capB / capGoal));
      WQ.drawBar(c, bx0 + bw0 / 2 + 25, by0 + 68, bw0 / 2 - 25, 34, Math.min(1, b.capW / capGoal));
      ZH.draw(c, '黑 ' + b.capB + ' / ' + capGoal, bx0, by0 + 135, 44, t.sub, { weight: '500' });
      ZH.draw(c, '白 ' + b.capW + ' / ' + capGoal, bx0 + bw0, by0 + 135, 44, t.sub, { weight: '500', align: 'right' });
    } else if (S.blackProb !== null) {
      S.blackProbShown = WQ.lerp(S.blackProbShown, S.blackProb, 0.06);
      var bx = PM, by = Y + 250, bw = PW, bh = 60, split = bx + bw * WQ.clamp(S.blackProbShown, 0.04, 0.96);
      ZH.draw(c, '目前局勢', bx, Y + 190, 52, t.sub, { weight: '500' });
      c.save(); WQ.rrect(c, bx, by, bw, bh, 30); c.clip();
      c.fillStyle = '#121212'; c.fillRect(bx, by, split - bx, bh);
      c.fillStyle = '#f2efe6'; c.fillRect(split, by, bx + bw - split, bh);
      c.restore();
      c.font = WQ.font(44, 'bold'); c.textBaseline = 'middle';
      c.fillStyle = '#f2efe6'; c.textAlign = 'left'; c.fillText(Math.round(S.blackProbShown * 100) + '%', bx + 28, by + bh / 2 + 2);
      c.fillStyle = '#121212'; c.textAlign = 'right'; c.fillText(Math.round((1 - S.blackProbShown) * 100) + '%', bx + bw - 28, by + bh / 2 + 2);
    }
    WQ.drawToast(c);
    WQ.drawKeyGuide(c, 0, 0, [['arrows', '移動'], ['OK', '下棋'], ['返回', '選單']]);
  }

  function drawTsPanelP(c) {
    var t = WQ.theme(), S = WQ.S, g = S.game, ts = g.ts, tm = WQ.now(), chap = ts.chap, it = ts.prob, head = WQ.levelHead(ts);
    var W = WQ.W, H = WQ.H, CATS = WQ.CATS;
    var prefix = ts.daily ? '每日一題　' : ts.reviewMode ? '錯題本　' : CATS[ts.cat].title + '　';
    var hiHead = ts.daily || ts.reviewMode;
    drawFit(c, prefix + chap.title, PM, 92, 56, PW, hiHead ? t.accent : t.sub, { weight: hiHead ? 'bold' : '500' });
    var rc = WQ.cardRect(), pulse = 0.5 + 0.5 * Math.sin(tm / 400);
    c.save();
    c.shadowColor = t.accent; c.shadowBlur = 24 + 24 * pulse;
    WQ.rrect(c, rc.x, rc.y, rc.w, rc.h, 44); c.fillStyle = t.panelHi; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5 + 0.5 * pulse); c.stroke();
    c.restore();
    var popK = S.pops[BLACK] ? WQ.prog(S.pops[BLACK], 450) : 1, iconS = popK < 1 ? 1 + 0.25 * Math.sin(Math.PI * popK) : 1;
    WQ.drawStone(c, head.color, rc.x + 120, rc.y + rc.h / 2, 68 * iconS, 1, 0);
    c.save(); c.strokeStyle = t.accent; c.lineWidth = 8; c.globalAlpha = 0.55 + 0.45 * pulse;
    c.beginPath(); c.arc(rc.x + 120, rc.y + rc.h / 2, 86 + 5 * pulse, 0, 6.28); c.stroke(); c.restore();
    drawFit(c, head.text, rc.x + 250, rc.y + 82, 88, rc.w - 280, t.text, { weight: 'bold' });
    var lw = ZH.draw(c, WQ.lvName(ts.kind, ts.lv), rc.x + 250, rc.y + 178, 58, t.accent, { weight: 'bold' });
    ZH.draw(c, '約 ' + (it.kyu || chap.kyu) + ' 級', rc.x + 250 + lw + 50, rc.y + 178, 50, t.sub, { weight: '500' });

    var Y = belowBoard(), y = Y + 60, keys, limit = H - 560;
    var dots = function (yy) {
      WQ.drawDots(c, W / 2, yy, chap.levels.length, function (k) { return WQ.tsProgress.solved[chap.levels[k].id]; }, 14, ts.lv);
    };
    if (ts.kind === 'puzzle') {
      WQ.wrapText(c, WQ.GOALS[it.goal].tip, PW, 58, { weight: 'bold' }).slice(0, 2).forEach(function (ln) { ZH.draw(c, ln, PM, y, 58, t.text, { weight: 'bold' }); y += 112; });
      y += 16;
      WQ.wrapText(c, chap.intro, PW, 50, { weight: '500' }).forEach(function (ln) { if (y > limit) return; ZH.draw(c, ln, PM, y, 50, t.sub, { weight: '500' }); y += 98; });
      var status = ts.state === 'won' ? '答對了' : ts.state !== 'play' ? '' : S.thinking ? '白棋在想' : '輪到你了';
      var sw = statusLineP(c, status, H - 455);
      if (!S.thinking && ts.left !== null && ts.state === 'play') ZH.draw(c, '還可以下 ' + ts.left + ' 手', PM + sw + 70, H - 448, 56, t.accent, { weight: 'bold' });
      dots(H - 330);
      keys = [['arrows', '移動'], ['OK', '下棋'], ['返回', '選單']];
    } else if (ts.kind === 'lesson') {
      var pg = WQ.lessonPage(), asking = WQ.lessonAsking(), pages = it.pages.length;
      var tk = WQ.ease.outCubic(WQ.prog(ts.pageT0 || ts.t0, 400));
      c.save(); c.globalAlpha = tk;
      WQ.wrapText(c, pg.text, PW, 64, { weight: 'bold' }).forEach(function (ln) { if (y > H - 520) return; ZH.draw(c, ln, PM + (1 - tk) * 50, y, 64, t.text, { weight: 'bold' }); y += 126; });
      c.restore();
      WQ.drawDots(c, W / 2, H - 450, pages, function (k) { return k < ts.page || (k === ts.page && (!pg.ask || ts.done)); }, 14, ts.page);
      var prompt = asking ? '點一下要選的點' : (ts.page + 1 < pages ? '點一下看下一頁' : '點一下完成這一課');
      ZH.draw(c, prompt, W / 2, H - 330 + (asking ? 0 : Math.sin(tm / 260) * 8), 64, t.accent, { weight: 'bold', align: 'center' });
      keys = asking ? [['arrows', '移動'], ['OK', '選這裡'], ['返回', '選單']] : [['OK', '下一頁'], ['返回', '選單']];
    } else {
      WQ.wrapText(c, it.ask, PW, 68, { weight: 'bold' }).slice(0, 2).forEach(function (ln) { ZH.draw(c, ln, PM, y, 68, t.text, { weight: 'bold' }); y += 132; });
      var vk = WQ.prog(ts.valT0, 260), pop = vk < 1 ? 1 + 0.12 * Math.sin(Math.PI * vk) : 1;
      var sk = WQ.prog(S.shake, 320), shakeX = sk < 1 ? Math.sin(sk * 40) * 26 * (1 - sk) : 0;
      var cy = Math.min(y + 110, H - 590), cx = W / 2;
      if (ts.kind === 'count') {
        var bw = 400, bh = 240, shown = ts.right ? it.answer : ts.num;
        c.save(); c.translate(cx + shakeX, cy); c.scale(pop, pop);
        WQ.rrect(c, -bw / 2, -bh / 2, bw, bh, 56); c.fillStyle = t.panelHi; c.fill();
        c.lineWidth = 8; c.strokeStyle = ts.right ? t.accent : WQ.hexToRgba(t.accent, 0.6 + 0.4 * pulse); c.stroke();
        c.font = WQ.font(170, '900'); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = sk < 1 ? '#ff3b30' : t.text; c.fillText(String(shown), 0, 8);
        c.restore();
        [-1, 1].forEach(function (s) {
          var can = ts.state === 'play' && (s < 0 ? ts.num > 0 : ts.num < (it.max || 9));
          var ax = cx + s * (bw / 2 + 140) + s * Math.sin(tm / 300) * 6 * (can ? 1 : 0);
          WQ.hit(ax - 130, cy - 130, 260, 260, function () { WQ.valueKey(s < 0 ? 'left' : 'right'); });
          c.save(); c.globalAlpha = can ? 1 : 0.25; c.fillStyle = t.accent;
          c.beginPath(); c.moveTo(ax + s * 56, cy); c.lineTo(ax - s * 34, cy - 66); c.lineTo(ax - s * 34, cy + 66); c.closePath(); c.fill();
          c.restore();
        });
        WQ.hit(cx - bw / 2, cy - bh / 2, bw, bh, function () { WQ.valueKey('ok'); });
        keys = [['arrows', '選數字'], ['OK', '確定'], ['返回', '選單']];
      } else {
        var n = it.options.length, ow = (PW - 50 * (n - 1)) / n, oh = 220;
        it.options.forEach(function (label, i) {
          var ox = PM + i * (ow + 50), oy = cy - oh / 2, on = i === ts.opt, right = ts.reveal && i === it.answer;
          WQ.hit(ox, oy, ow, oh, function () { if (ts.state !== 'play') return; ts.opt = i; WQ.valueKey('ok'); });
          c.save();
          if (on) { c.translate(ox + ow / 2 + shakeX, cy); c.scale(pop, pop); c.translate(-(ox + ow / 2), -cy); }
          WQ.rrect(c, ox, oy, ow, oh, 52); c.fillStyle = on ? t.panelHi : t.panel; c.fill();
          var bad = ts.reveal && on && !right;
          if (on || right) { c.lineWidth = 8; c.strokeStyle = right ? t.accent : bad ? '#ff5a4e' : WQ.hexToRgba(t.accent, 0.6 + 0.4 * pulse); c.stroke(); }
          if (label === '黑棋' || label === '白棋') {
            var lwd = ZH.measure(c, label, 76, { weight: 'bold' }), sx = ox + ow / 2 - (lwd + 120) / 2;
            WQ.drawStone(c, label === '黑棋' ? BLACK : WHITE, sx + 48, cy, 48, 1, 0);
            ZH.draw(c, label, sx + 120, cy, 76, on ? t.text : t.sub, { weight: 'bold' });
          } else drawFit(c, label, ox + ow / 2, cy, 76, ow - 40, on ? t.text : t.sub, { weight: 'bold', align: 'center' });
          if (right) WQ.drawCheck(c, ox + ow - 40, oy + 40, 30, t.accent);
          c.restore();
        });
        keys = [['arrows', '選擇'], ['OK', '確定'], ['返回', '選單']];
      }
      dots(H - 330);
    }
    WQ.drawToast(c);
    WQ.drawKeyGuide(c, 0, 0, keys);
  }

  /** Result card (portrait): a sheet that rises from the bottom. */
  function drawResultP(c, l, k) {
    var t = WQ.theme(), S = WQ.S, W = WQ.W, H = WQ.H, KOMI = WQ.KOMI;
    var est = S.result.est, h = 640 + (S.result.reason ? 100 : 0) + (est ? 160 : 0) + l.items.length * 156;
    var x = 30, w = W - 60, y = Math.max(200, H - h - 20) + (1 - k) * 500, cx = W / 2;
    c.save(); c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 60;
    WQ.rrect(c, x, y, w, H - y + 60, 64); c.fillStyle = t.bg[1]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.6); c.stroke();
    var tk = WQ.ease.outBack(WQ.prog(S.resultT0, 600, 150));
    c.save(); c.translate(cx, y + 190); c.scale(tk, tk);
    drawFit(c, S.result.title, 0, 0, 150, w - 120, t.accent, { weight: '900', serif: true, align: 'center' });
    c.restore();
    var yy = y + 380;
    drawFit(c, S.result.detail, cx, yy, 76, w - 120, t.text, { weight: 'bold', align: 'center' });
    if (S.result.reason) { yy += 100; drawFit(c, S.result.reason, cx, yy, 52, w - 120, t.sub, { weight: '500', align: 'center' }); }
    if (est) {
      var ck = WQ.ease.outCubic(WQ.prog(S.resultT0, 1500, 300));
      yy += 110;
      ZH.draw(c, '黑 ' + Math.round(est.black * ck) + '　白 ' + Math.round(est.white * ck) + (KOMI ? '＋' + KOMI : ''), cx, yy, 56, t.sub, { weight: '500', align: 'center' });
      var bx = x + 90, bw = w - 180, by = yy + 60, tot = est.black + est.white + KOMI, split = bx + bw * (est.black / tot) * ck + bw * 0.5 * (1 - ck);
      c.save(); WQ.rrect(c, bx, by, bw, 50, 25); c.clip();
      c.fillStyle = '#121212'; c.fillRect(bx, by, split - bx, 50);
      c.fillStyle = '#f2efe6'; c.fillRect(split, by, bx + bw - split, 50);
      c.restore();
      yy += 50;
    }
    c.restore();
    l.draw(c, x + 90, yy + 140, w - 180, 136, 20, { center: true, fontSize: 64 });
  }

  // ---- review
  function drawReviewPanelP(c, rv, b, i, m, verdict, mover, alt) {
    var t = WQ.theme(), n = rv.size, H = WQ.H;
    ZH.draw(c, '覆盤　' + n + ' 路' + (rv.pvp ? '　兩個人下' : ''), PM, 92, 56, t.sub, { weight: '500' });
    var rc = WQ.cardRect();
    c.save(); WQ.rrect(c, rc.x, rc.y, rc.w, rc.h, 44); c.fillStyle = t.panelHi; c.fill(); c.restore();
    if (i < 0) ZH.draw(c, '還沒開始下', rc.x + 60, rc.y + rc.h / 2, 84, t.text, { weight: 'bold' });
    else {
      WQ.drawStone(c, mover, rc.x + 115, rc.y + rc.h / 2, 66, 1, 0);
      var who = (mover === BLACK ? '黑棋' : '白棋') + (rv.pvp ? '' : mover === rv.human ? '（你）' : '（電腦）');
      ZH.draw(c, '第 ' + rv.idx + ' 手', rc.x + 230, rc.y + 82, 80, t.text, { weight: 'bold' });
      drawFit(c, who + (m === PASS ? '跳過' : '下在 ' + WQ.pointName(n, m)), rc.x + 230, rc.y + 178, 54, rc.w - 260, t.sub, { weight: '500' });
    }
    var Y = belowBoard(), vy = Y + 70;
    if (i >= 0 && m !== PASS) {
      if (verdict === null) ZH.draw(c, '電腦正在看這一手…', PM, vy, 64, t.sub, { weight: '500' });
      else if (verdict === 'bad') {
        ZH.draw(c, '這一手不太好', PM, vy, 80, '#ff7a6e', { weight: 'bold' });
        if (alt !== undefined && alt !== PASS) drawFit(c, '下在 ' + WQ.pointName(n, alt) + ' 會比較好（虛線圈的地方）', PM, vy + 110, 54, PW, t.text, { weight: '500' });
      } else if (verdict === 'best') ZH.draw(c, '好棋！跟電腦想的一樣', PM, vy, 72, t.accent, { weight: 'bold' });
      else ZH.draw(c, '這一手還不錯', PM, vy, 68, t.text, { weight: 'bold' });
    }
    var gx = PM, gy = Y + 275, gw = PW, gh = Math.max(140, Math.min(240, H - 680 - gy)), N = rv.moves.length;
    ZH.draw(c, '黑棋的機會', gx, gy - 46, 50, t.sub, { weight: '500' });
    c.save();
    WQ.rrect(c, gx, gy, gw, gh, 28); c.fillStyle = t.panel; c.fill(); c.clip();
    c.strokeStyle = WQ.hexToRgba(t.sub, 0.4); c.lineWidth = 3;
    if (c.setLineDash) c.setLineDash([12, 12]);
    c.beginPath(); c.moveTo(gx, gy + gh / 2); c.lineTo(gx + gw, gy + gh / 2); c.stroke();
    if (c.setLineDash) c.setLineDash([]);
    var px = function (j) { return gx + 20 + (gw - 40) * (N ? j / N : 0); };
    var py = function (j) { var w = rv.W[j], bp = WQ.rvToMoveBlack(rv, j) ? w : 1 - w; return gy + 16 + (gh - 32) * (1 - bp); };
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
        if (WQ.rvVerdict(rv, j) !== 'bad') continue;
        c.fillStyle = '#ff5a4e'; c.beginPath(); c.arc(px(j + 1), py(j + 1), 12, 0, 6.28); c.fill();
      }
    }
    c.strokeStyle = t.text; c.lineWidth = 5;
    c.beginPath(); c.moveTo(px(rv.idx), gy); c.lineTo(px(rv.idx), gy + gh); c.stroke();
    c.restore();
    var ty = gy + gh + 68;
    if (rv.done <= N) {
      var pk = rv.done / (N + 1);
      ZH.draw(c, '電腦分析中 ' + Math.round(pk * 100) + '%', gx, ty, 48, t.sub, { weight: '500' });
      WQ.drawBar(c, gx + 560, ty - 14, gw - 560, 28, pk);
    } else {
      var bads = 0;
      for (j = 0; j < N; j++) if (WQ.rvVerdict(rv, j) === 'bad') bads++;
      drawFit(c, bads ? '紅點是要注意的棋，共 ' + bads + ' 手' : '分析完了，沒有很差的棋，好棒！', gx, ty, 48, PW, t.sub, { weight: '500' });
    }
    // Action buttons: 從這裡試下 + 匯出 SGF (web).
    var btns = [{ label: '從這裡試下', accent: true, ok: function () { WQ.practiceFromReview(); } }];
    if (WQ.IS_WEB) btns.push({ label: '匯出 SGF', accent: false, ok: function () { WQ.exportSgf(rv); } });
    var by = ty + 62, bh = 128, bgap = 32, bw = (gw - bgap * (btns.length - 1)) / btns.length;
    btns.forEach(function (bt, bi) {
      var bx = gx + bi * (bw + bgap);
      c.save();
      WQ.rrect(c, bx, by, bw, bh, 36);
      c.fillStyle = bt.accent ? WQ.hexToRgba(t.accent, 0.2) : t.panel; c.fill();
      c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba(bt.accent ? t.accent : t.sub, 0.6); c.stroke();
      drawFit(c, bt.label, bx + bw / 2, by + bh / 2, 54, bw - 40, bt.accent ? t.text : t.sub, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(bx, by, bw, bh, bt.ok);
    });
    WQ.drawToast(c);
    WQ.drawKeyGuide(c, 0, 0, [['arrows', '看棋', 'lr'], ['OK', rv.auto ? '停' : '播放'], ['返回', '選單']]);
  }

  // ---- lesson selection
  function drawCatsP(c) {
    var t = WQ.theme(), S = WQ.S, CATS = WQ.CATS, CAT_GRID = WQ.CAT_GRID, sel = S.tsSel.cat;
    var topFocus = S.tsSel.top !== undefined && S.tsSel.top !== null;
    drawTsTitleP(c, '教學關卡', '答對 ' + WQ.solvedIn(WQ.ALL_LEVELS) + ' / ' + WQ.ALL_LEVELS.length + ' 題');
    drawIntro(c, '從「入門」開始，一步一步學圍棋！');
    if (WQ.drawCatsBar) WQ.drawCatsBar(c);
    if (!topFocus) WQ.drawFocus(c, WQ.gridRect(sel, CAT_GRID));
    CATS.forEach(function (cat, i) {
      var rc = WQ.gridRect(i, CAT_GRID), lvs = WQ.catLevels(i), solved = WQ.solvedIn(lvs), bs = rc.h - 90, tx = rc.x + bs + 100, tw = rc.x + rc.w - 50 - tx;
      c.save();
      WQ.drawCardBg(c, rc, !topFocus && i === sel, i);
      var bob = !topFocus && i === sel ? Math.sin(WQ.now() / 300) * 6 : 0;
      WQ.drawMiniBoard(c, { size: 5, stones: cat.stones }, rc.x + 45, rc.y + 45 + bob, bs);
      drawFit(c, cat.title, tx, rc.y + rc.h * 0.2, 88, tw, t.text, { weight: '900', serif: true });
      var y = rc.y + rc.h * 0.44;
      WQ.wrapText(c, cat.sub, tw, 46, { weight: '500' }).slice(0, 2).forEach(function (ln) { ZH.draw(c, ln, tx, y, 46, t.sub, { weight: '500' }); y += 78; });
      WQ.drawBar(c, tx, rc.y + rc.h - 70, tw - 300, 28, lvs.length ? solved / lvs.length : 0);
      ZH.draw(c, solved + ' / ' + lvs.length, rc.x + rc.w - 50, rc.y + rc.h - 56, 46, !topFocus && i === sel ? t.text : t.sub, { weight: 'bold', align: 'right' });
      if (solved === lvs.length && lvs.length) WQ.drawCheck(c, rc.x + rc.w - 56, rc.y + 56, 30, t.accent);
      c.restore();
    });
    WQ.drawToast(c);
    WQ.gridHits(CATS.length, CAT_GRID, function () { return topFocus ? -1 : S.tsSel.cat; }, function (i) { S.tsSel = { cat: i, ch: 0, lv: 0, top: null }; }, true);
    WQ.drawKeyGuide(c, 0, 0, [['arrows', '選擇'], ['OK', '進去'], ['返回', '回到主畫面']]);
  }
  function drawChaptersP(c) {
    var t = WQ.theme(), S = WQ.S, CATS = WQ.CATS, CHAPTER_GRID = WQ.CHAPTER_GRID, cat = S.tsSel.cat, sel = S.tsSel.ch, chs = CATS[cat].chapters, lvs = WQ.catLevels(cat);
    drawTsTitleP(c, CATS[cat].title, '答對 ' + WQ.solvedIn(lvs) + ' / ' + lvs.length + ' 題');
    drawIntro(c, '前一章答對大部分的關卡，就能打開下一章！');
    WQ.drawFocus(c, WQ.gridRect(sel, CHAPTER_GRID));
    chs.forEach(function (chap, i) {
      var rc = WQ.gridRect(i, CHAPTER_GRID), open = WQ.chapUnlocked(cat, i), solved = WQ.solvedIn(chap.levels), total = chap.levels.length;
      var R = Math.min(70, rc.h * 0.3), sx = rc.x + 40 + R, sy = rc.y + rc.h / 2, tx = sx + R + 50;
      c.save();
      WQ.drawCardBg(c, rc, i === sel, i);
      if (!open) c.globalAlpha *= 0.45;
      var bob = i === sel ? Math.sin(WQ.now() / 300) * 5 : 0;
      if (open) {
        WQ.drawStone(c, i % 2 ? WHITE : BLACK, sx, sy + bob, R, 1, 0);
        c.font = WQ.font(R * 0.95, 'bold'); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = i % 2 ? '#222222' : '#ffffff'; c.fillText(String(i + 1), sx, sy + 4 + bob);
      } else WQ.drawLock(c, sx, sy + 8, R * 1.2, t.sub);
      ZH.draw(c, chap.title, tx, rc.y + rc.h * 0.34, 58, t.text, { weight: 'bold' });
      var kw = ZH.draw(c, '約 ' + chap.kyu + ' 級', tx, rc.y + rc.h * 0.73, 44, t.sub, { weight: '500' });
      var dr = 11, step = dr * 2.9;
      WQ.drawDots(c, tx + kw + 50 + (total - 1) * step / 2 + dr, rc.y + rc.h * 0.73, total, function (k) { return k < solved; }, dr);
      if (open && solved === total) WQ.drawCheck(c, rc.x + rc.w - 60, sy, 30, t.accent);
      c.restore();
    });
    WQ.drawToast(c);
    WQ.gridHits(chs.length, CHAPTER_GRID, function () { return S.tsSel.ch; }, function (i) { S.tsSel.ch = i; }, true);
    WQ.drawKeyGuide(c, 0, 0, [['arrows', '選擇'], ['OK', '開始'], ['返回', '選類別']]);
  }

  // ---- records (portrait: one long column that scrolls)
  function drawRecordsP(c) {
    var t = WQ.theme(), S = WQ.S, stk = WQ.stk, rec = WQ.rec, CATS = WQ.CATS, W = WQ.W, H = WQ.H;
    var tot = WQ.recTotals(), k0 = WQ.ease.outCubic(WQ.prog(S.tsT0, 500)), L = PM;
    var viewH = H - 280, sc = S.recScroll = WQ.clamp(S.recScroll || 0, 0, Math.max(0, (S.recH || 0) - viewH));
    c.save();
    c.beginPath(); c.rect(0, 0, W, viewH); c.clip();
    c.translate(0, -sc);
    drawTsTitleP(c, '我的成績', '');
    var y = 300;
    var head = stk.bestKyu < 99 ? '你已經可以贏 ' + stk.bestKyu + ' 級的電腦了！' : tot.games ? '還沒贏過電腦，加油！' : '還沒跟電腦下過棋喔';
    drawFit(c, head, L, y + 220, 66, PW, t.accent, { weight: 'bold' });
    var goal = stk.bestKyu < 99 ? (stk.bestKyu > Go.MIN_KYU ? '下一個目標：贏 ' + (stk.bestKyu - 1) + ' 級的電腦' : '你是最厲害的了！') : '下一個目標：贏 30 級的電腦';
    drawFit(c, goal, L, y + 330, 52, PW, t.text, { weight: '500' });
    y += 430;
    var tiles = [['下了', tot.games + rec.pvp, '盤'], ['贏電腦', tot.wins, '盤'], ['跟家人', rec.pvp, '盤'], ['每日一題', WQ.dailyStreak(), '天']];
    var tw = (PW - 40) / 2;
    tiles.forEach(function (tl, i) {
      var x = L + (i % 2) * (tw + 40), ty = y + Math.floor(i / 2) * 270;
      c.save(); c.globalAlpha *= k0;
      WQ.rrect(c, x, ty, tw, 230, 40); c.fillStyle = t.panel; c.fill();
      ZH.draw(c, tl[0], x + tw / 2, ty + 65, 50, t.sub, { weight: '500', align: 'center' });
      var nw = ZH.measure(c, String(tl[1]), 100, { weight: 'bold' }), uw = ZH.measure(c, tl[2], 48, { weight: '500' }), sx = x + tw / 2 - (nw + 20 + uw) / 2;
      ZH.draw(c, String(tl[1]), sx, ty + 160, 100, t.text, { weight: 'bold' });
      ZH.draw(c, tl[2], sx + nw + 20, ty + 175, 48, t.sub, { weight: '500' });
      c.restore();
    });
    y += 600;
    // Rank certification growth section.
    if (WQ.rank) {
      var rk = WQ.rank;
      ZH.draw(c, '棋力成長紀錄', L, y, 54, t.sub, { weight: '500' });
      y += 66;
      c.save();
      WQ.rrect(c, L, y, PW, 220, 36); c.fillStyle = t.panelHi; c.fill();
      c.lineWidth = 5; c.strokeStyle = WQ.hexToRgba('#f5c542', 0.65); c.stroke();
      WQ.drawStarBadge(c, L + 96, y + 110, 68, rk.currentKyu + ' 級');
      drawFit(c, '目前認證：' + rk.currentKyu + ' 級', L + 190, y + 72, 54, 730, t.text, { weight: 'bold' });
      drawFit(c, WQ.rankStatusText(), L + 190, y + 150, 44, 730, t.accent, { weight: 'bold' });
      var bx2 = L + PW - 340, by2 = y + 54, bw2 = 316, bh2 = 112;
      WQ.rrect(c, bx2, by2, bw2, bh2, 32); c.fillStyle = WQ.hexToRgba(t.accent, 0.22); c.fill();
      c.lineWidth = 4; c.strokeStyle = t.accent; c.stroke();
      drawFit(c, '升等挑戰', bx2 + bw2 / 2, by2 + bh2 / 2, 46, bw2 - 28, t.text, { weight: 'bold', align: 'center' });
      c.restore();
      var rsy = by2 - sc, rTop = Math.max(0, rsy), rBot = Math.min(viewH, rsy + bh2);
      if (rBot > rTop) WQ.hit(bx2, rTop, bw2, rBot - rTop, function () { Sound.select(); WQ.startRankGame(); });
      y += 242;
      (rk.history || []).slice(0, 4).forEach(function (h, i) {
        WQ.rrect(c, L, y, PW, 92, 26); c.fillStyle = i % 2 ? t.panel : WQ.hexToRgba(t.sub, 0.08); c.fill();
        WQ.drawStarBadge(c, L + 44, y + 46, 24, '');
        ZH.draw(c, h.d || '', L + 92, y + 48, 40, t.sub, { weight: '500' });
        drawFit(c, '升等認證：' + h.kyu + ' 級', L + 410, y + 48, 44, 560, t.text, { weight: 'bold' });
        ZH.draw(c, '升等成功 ★', L + PW - 24, y + 48, 40, '#f5c542', { weight: 'bold', align: 'right' });
        y += 106;
      });
      y += 45;
    }
    ZH.draw(c, '跟每個級數的電腦下過的棋', L, y, 54, t.sub, { weight: '500' });
    var ks = Object.keys(rec.kyu).map(Number).sort(function (a, b) { return b - a; });
    if (ks.length > 6) ks = ks.slice(ks.length - 6);
    y += 120;
    if (!ks.length) { ZH.draw(c, '下完一盤，這裡就會有紀錄', L, y, 52, WQ.hexToRgba(t.sub, 0.8), { weight: '500' }); y += 120; }
    ks.forEach(function (kk, i) {
      var row = rec.kyu[kk];
      WQ.rrect(c, L, y - 52, PW, 104, 28); c.fillStyle = i % 2 ? t.panel : WQ.hexToRgba(t.sub, 0.08); c.fill();
      ZH.draw(c, kk + ' 級', L + 30, y, 54, t.text, { weight: 'bold' });
      ZH.draw(c, '下了 ' + row[0] + ' 盤', L + 250, y, 48, t.sub, { weight: '500' });
      ZH.draw(c, '贏了 ' + row[1] + ' 盤', L + 560, y, 48, row[1] ? t.accent : t.sub, { weight: 'bold' });
      WQ.drawBar(c, L + 880, y - 15, PW - 920, 30, row[0] ? row[1] / row[0] : 0);
      y += 120;
    });
    // Recent saved games (tap to review).
    var logs = WQ.gamesLog || [];
    y += 40;
    ZH.draw(c, logs.length ? '最近棋譜（點一下看覆盤）' : '最近棋譜', L, y, 54, t.sub, { weight: '500' });
    y += 110;
    if (!logs.length) {
      ZH.draw(c, '下完一盤，這裡就會保存棋譜', L, y, 52, WQ.hexToRgba(t.sub, 0.8), { weight: '500' });
      y += 110;
    } else {
      logs.slice(0, 8).forEach(function (g, i) {
        var rowTop = y - 52, rowH = 112;
        WQ.rrect(c, L, rowTop, PW, rowH, 28); c.fillStyle = i % 2 ? t.panel : WQ.hexToRgba(t.sub, 0.08); c.fill();
        var dt = (g.d || '').slice(5), opp = g.pvp ? '兩個人下' : g.kyu + ' 級', out = WQ.gameLogOutcome(g);
        ZH.draw(c, dt, L + 24, y + 4, 40, t.sub, { weight: '500' });
        drawFit(c, g.size + '路・' + opp, L + 165, y + 4, 44, 440, t.text, { weight: 'bold' });
        ZH.draw(c, g.moves.length + '手', L + 625, y + 4, 40, t.sub, { weight: '500' });
        drawFit(c, out.text, L + 785, y + 4, 44, 240, out.win ? t.accent : t.text, { weight: 'bold' });
        ZH.draw(c, '看覆盤 ▸', L + PW - 24, y + 4, 40, t.accent, { weight: 'bold', align: 'right' });
        var sy = rowTop - sc, visTop = Math.max(0, sy), visBot = Math.min(viewH, sy + rowH);
        if (visBot > visTop) {
          (function (entry) {
            WQ.hit(L, visTop, PW, visBot - visTop, function () { Sound.select(); WQ.openReview(entry); });
          })(g);
        }
        y += 126;
      });
    }
    // Learning report (for grown-ups).
    y += 40;
    var top = y;
    c.save(); WQ.rrect(c, L - 20, top, PW + 40, 1420, 50); c.fillStyle = WQ.hexToRgba(t.panel, 0.7); c.fill(); c.restore();
    var rx = L + 40, rw = PW - 80;
    y = top + 120;
    var hw = ZH.draw(c, '學習報告', rx, y, 76, t.text, { weight: 'bold', serif: true });
    ZH.draw(c, '給爸爸媽媽看', rx + hw + 40, y + 8, 46, t.sub, { weight: '500' });
    y += 140;
    CATS.forEach(function (cat) {
      var lv = WQ.catLevels(CATS.indexOf(cat)), n = WQ.solvedIn(lv);
      ZH.draw(c, cat.title, rx, y, 52, t.text, { weight: 'bold' });
      WQ.drawBar(c, rx + 440, y - 15, rw - 700, 30, lv.length ? n / lv.length : 0);
      ZH.draw(c, n + ' / ' + lv.length, rx + rw, y, 48, t.sub, { weight: '500', align: 'right' });
      y += 105;
    });
    var fails = WQ.tsProgress.fail || {}, byChap = [];
    CATS.forEach(function (cat) {
      cat.chapters.forEach(function (chap) {
        var f = 0;
        chap.levels.forEach(function (l) { f += fails[l.id] || 0; });
        if (f) byChap.push({ title: chap.title, f: f });
      });
    });
    byChap.sort(function (a, b) { return b.f - a.f; });
    y += 30;
    ZH.draw(c, '比較常答錯的', rx, y, 52, t.sub, { weight: '500' });
    drawFit(c, byChap.length ? byChap.slice(0, 3).map(function (x) { return x.title; }).join('、') : '還沒有', rx, y + 95, 56, rw, t.text, { weight: 'bold' });
    y += 230;
    var mins = [];
    for (var d = 6; d >= 0; d--) mins.push(WQ.minutesOn(WQ.dayOffset(-d)));
    ZH.draw(c, '最近 7 天，每天玩了幾分鐘', rx, y, 52, t.sub, { weight: '500' });
    var maxM = Math.max(30, Math.max.apply(null, mins)), bw = 120, gap = (rw - 7 * bw) / 6, base = y + 380;
    mins.forEach(function (m, i) {
      var bx = rx + i * (bw + gap), bh = 260 * Math.min(1, m / maxM) * k0, dd = new Date(); dd.setDate(dd.getDate() - (6 - i));
      WQ.rrect(c, bx, base - 260, bw, 260, 22); c.fillStyle = WQ.hexToRgba(t.sub, 0.12); c.fill();
      if (bh > 4) { WQ.rrect(c, bx, base - bh, bw, bh, 22); c.fillStyle = i === 6 ? t.accent : WQ.hexToRgba(t.accent, 0.6); c.fill(); }
      ZH.draw(c, String(m), bx + bw / 2, base - Math.max(bh, 0) - 40, 42, t.text, { weight: 'bold', align: 'center' });
      ZH.draw(c, i === 6 ? '今天' : WQ.WEEKDAYS.charAt(dd.getDay()), bx + bw / 2, base + 62, 44, t.sub, { weight: '500', align: 'center' });
    });
    var lim = WQ.settings.limit || 0;
    drawFit(c, '每天遊戲時間：' + (lim ? lim + ' 分鐘' : '不限制') + '（在「設定」裡改）', rx, base + 165, 46, rw, t.sub, { weight: '500' });
    S.recH = top + 1460;
    c.restore();
    // Scroll hint.
    var maxSc = Math.max(0, S.recH - viewH);
    if (maxSc > 0) {
      var th = viewH * viewH / S.recH, ty2 = (viewH - th) * (sc / maxSc);
      WQ.rrect(c, W - 22, ty2 + 10, 10, th - 20, 5); c.fillStyle = WQ.hexToRgba(t.sub, 0.4); c.fill();
    }
    WQ.drawKeyGuide(c, 0, 0, [['返回', '回到主畫面']]);
  }
  function scrollRecords(dy) { if (WQ.S.screen === 'records' && WQ.PORT) WQ.S.recScroll = (WQ.S.recScroll || 0) + dy; }

  // ---- overlays
  function drawBackupP(c, l, k) {
    var t = WQ.theme(), W = WQ.W, H = WQ.H, cx = 40, cy = 50 + (1 - k) * 120, cw2 = W - 80, chh = H - 100;
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.6 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    WQ.rrect(c, cx, cy, cw2, chh, 60); c.fillStyle = t.bg[0]; c.fill();
    c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5); c.stroke();
    ZH.draw(c, '進度備份碼', W / 2, cy + 150, 96, t.text, { weight: '900', serif: true, align: 'center' });
    var ih = 140, gap = 20, ly = cy + chh - 80 - l.items.length * (ih + gap) + gap;
    var y = cy + 280, rw = cw2 - 140;
    var msg = '用另一台手機或平板的相機，掃下面的圖案，就可以在那台裝置上接著玩。';
    WQ.wrapText(c, msg, rw, 52, { weight: '500' }).forEach(function (ln) { ZH.draw(c, ln, W / 2, y, 52, t.sub, { weight: '500', align: 'center' }); y += 96; });
    var sumLines = WQ.wrapText(c, l.summary, rw, 52, { weight: 'bold' });
    var qs = Math.min(W - 260, ly - 200 - sumLines.length * 92 - y), qx = (W - qs) / 2, qy = y;
    WQ.rrect(c, qx, qy, qs, qs, 36); c.fillStyle = '#ffffff'; c.fill();
    if (l.qr) {
      var n = l.qr.getModuleCount(), m = (qs - 100) / n;
      c.fillStyle = '#000000';
      for (var r = 0; r < n; r++) for (var q = 0; q < n; q++) if (l.qr.isDark(r, q)) c.fillRect(qx + 50 + q * m, qy + 50 + r * m, m + 0.8, m + 0.8);
    } else ZH.draw(c, l.qrError ? '請用「複製備份碼」' : '準備中', W / 2, qy + qs / 2, 56, '#555555', { weight: 'bold', align: 'center' });
    y = qy + qs + 100;
    sumLines.forEach(function (ln) { ZH.draw(c, ln, W / 2, y, 52, t.accent, { weight: 'bold', align: 'center' }); y += 92; });
    c.restore();
    c.save(); c.globalAlpha = k;
    l.draw(c, cx + 70, ly, cw2 - 140, ih, gap, { center: true, fontSize: 62 });
    c.restore();
    WQ.drawToast(c);
  }
  function drawTapModeP(c, l, k) {
    var t = WQ.theme(), tm = WQ.now(), W = WQ.W, H = WQ.H, cw2 = W - 80, oh = 560, gap = 50, chh = 420 + 2 * oh + gap + 70, cx = 40, cy = Math.max(40, (H - chh) / 2) + (1 - k) * 120;
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.6 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    WQ.rrect(c, cx, cy, cw2, chh, 60); c.fillStyle = t.bg[0]; c.fill();
    c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5); c.stroke();
    drawFit(c, '下棋的時候，要怎麼點？', W / 2, cy + 140, 90, cw2 - 100, t.text, { weight: 'bold', serif: true, align: 'center' });
    var sy = cy + 270;
    WQ.wrapText(c, '選一個你喜歡的，以後也可以在「設定」裡改', cw2 - 120, 50, { weight: '500' }).forEach(function (ln) { ZH.draw(c, ln, W / 2, sy, 50, t.sub, { weight: '500', align: 'center' }); sy += 86; });
    var ow = cw2 - 100, ox = cx + 50;
    [0, 1].forEach(function (i) {
      var oy = cy + 420 + i * (oh + gap), on = l.index === i, two = i === 0;
      WQ.hit(ox, oy, ow, oh, function () { l.index = i; Sound.select(); l.items[i].ok(); });
      c.save();
      WQ.rrect(c, ox, oy, ow, oh, 52); c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      if (on) { c.lineWidth = 8; c.strokeStyle = WQ.hexToRgba(t.accent, 0.65 + 0.35 * Math.sin(tm / 260)); c.stroke(); }
      var bs = 420, bx = ox + 60, by = oy + (oh - bs) / 2, cell = bs / 4;
      WQ.rrect(c, bx, by, bs, bs, 26);
      var gr = c.createLinearGradient(bx, by, bx + bs, by + bs);
      gr.addColorStop(0, t.board[0]); gr.addColorStop(1, t.board[2]);
      c.fillStyle = gr; c.fill();
      c.strokeStyle = t.line; c.lineWidth = 4; c.beginPath();
      for (var j = 1; j < 4; j++) {
        c.moveTo(bx + cell * 0.5, by + j * cell); c.lineTo(bx + bs - cell * 0.5, by + j * cell);
        c.moveTo(bx + j * cell, by + cell * 0.5); c.lineTo(bx + j * cell, by + bs - cell * 0.5);
      }
      c.stroke();
      var ph = (tm % 2600) / 2600, sx = bx + bs / 2, sy2 = by + bs / 2, r = cell * 0.46, taps = two ? [0.22, 0.55] : [0.3];
      taps.forEach(function (at) {
        var d = ph - at;
        if (d >= 0 && d < 0.25) {
          c.save(); c.globalAlpha *= 1 - d / 0.25; c.strokeStyle = t.cursor; c.lineWidth = 8;
          c.beginPath(); c.arc(sx, sy2, r * (0.6 + d * 5), 0, 6.28); c.stroke(); c.restore();
        }
      });
      var played = ph >= taps[taps.length - 1];
      if (two && ph >= taps[0] && !played) WQ.drawStone(c, BLACK, sx, sy2, r, 0.45, 0);
      if (played) WQ.drawStone(c, BLACK, sx, sy2, r * WQ.ease.outBack(WQ.clamp((ph - taps[taps.length - 1]) * 8, 0, 1)), 1, 0);
      var tx = bx + bs + 60, tw = ox + ow - 40 - tx, ty = oy + 140;
      ZH.draw(c, two ? '點兩下' : '點一下', tx, ty, 90, on ? t.text : t.sub, { weight: '900' });
      ty += 140;
      WQ.wrapText(c, two ? '第一下看位置，第二下才下' : '點一下，馬上就下好了', tw, 50, { weight: '500' }).forEach(function (ln) { ZH.draw(c, ln, tx, ty, 50, on ? t.text : t.sub, { weight: '500' }); ty += 88; });
      ty += 20;
      drawFit(c, two ? '比較不會點錯' : '適合大一點的小朋友', tx, ty, 48, tw, t.accent, { weight: 'bold' });
      c.restore();
    });
    c.restore();
  }

  // Dragging a finger or turning the mouse wheel scrolls the records page.
  var dragY = null;
  function setupScroll() {
    var canvas = WQ.canvas;
    canvas.addEventListener('pointerdown', function (e) { dragY = e.clientY; });
    canvas.addEventListener('pointermove', function (e) {
      if (dragY === null || !(e.buttons || e.pointerType !== 'mouse')) return;
      scrollRecords((dragY - e.clientY) * WQ.dpr / WQ.scale); dragY = e.clientY;
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) { canvas.addEventListener(ev, function () { dragY = null; }); });
    canvas.addEventListener('wheel', function (e) { scrollRecords(e.deltaY * WQ.dpr / WQ.scale); }, { passive: true });
  }

  WQ.PM = PM;
  WQ.PW = PW;
  WQ.setGrid = setGrid;
  WQ.setLayout = setLayout;
  WQ.belowBoard = belowBoard;
  WQ.fitF = fitF;
  WQ.drawFit = drawFit;
  WQ.drawToastP = drawToastP;
  WQ.drawMenuP = drawMenuP;
  WQ.menuListP = menuListP;
  WQ.menuGeomP = menuGeomP;
  WQ.drawTsTitleP = drawTsTitleP;
  WQ.drawIntro = drawIntro;
  WQ.drawPanelTopP = drawPanelTopP;
  WQ.statusLineP = statusLineP;
  WQ.drawPanelBottomP = drawPanelBottomP;
  WQ.drawTsPanelP = drawTsPanelP;
  WQ.drawResultP = drawResultP;
  WQ.drawReviewPanelP = drawReviewPanelP;
  WQ.drawCatsP = drawCatsP;
  WQ.drawChaptersP = drawChaptersP;
  WQ.drawRecordsP = drawRecordsP;
  WQ.scrollRecords = scrollRecords;
  WQ.drawBackupP = drawBackupP;
  WQ.drawTapModeP = drawTapModeP;
  WQ.setupScroll = setupScroll;

  if (document.readyState !== 'loading' && WQ.boot) WQ.boot();
})(window.WQ);
