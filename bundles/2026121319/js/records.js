/* Game records, daily puzzle, play-time limit, and records screen (我的成績). */
(function (WQ) {
  'use strict';
  var BLACK = Go.BLACK;

  // ---------------------------------------------------------- dates
  function dayStr(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function dayOffset(n) { var d = new Date(); d.setDate(d.getDate() + n); return dayStr(d); }
  function dayNumber(s) { var p = s.split('-'); return Math.round(Date.UTC(+p[0], p[1] - 1, +p[2]) / 86400000); }

  // ---------------------------------------------------------- game records
  // rec.kyu[k] = [games, wins] against the computer; rec.recent = newest first.
  var rec = {};
  // Separate storage for full move histories (max 15 games) so QR backup stays tiny.
  var gamesLog = [];
  var daily = {};
  var playTime = {};
  var timeTick = { last: 0, saved: 0 };
  function reloadRecords() {
    var r = WQ.load('weiqi.records', null) || {};
    Object.keys(rec).forEach(function (k) { delete rec[k]; });
    rec.kyu = r.kyu || {}; rec.recent = r.recent || []; rec.pvp = r.pvp || 0;
    var gl = WQ.load('weiqi.gamesLog', null);
    gamesLog.length = 0;
    if (Array.isArray(gl)) gl.forEach(function (e) { gamesLog.push(e); });
    var d = WQ.load('weiqi.daily', null) || {};
    Object.keys(daily).forEach(function (k) { delete daily[k]; });
    daily.streak = d.streak || 0; daily.best = d.best || 0; daily.total = d.total || 0;
    if (d.last) daily.last = d.last;
    if (d.pick) daily.pick = d.pick;
    var pt = WQ.load('weiqi.time', null) || {};
    Object.keys(playTime).forEach(function (k) { delete playTime[k]; });
    playTime.days = pt.days || {};
    timeTick.last = 0; timeTick.saved = 0;
  }
  reloadRecords();
  function saveGameLog(g, winner, detail) {
    if (!g || g.isPractice || g.ts || !g.moves || !g.moves.length) return;
    var r = g.rules || {};
    var entry = {
      id: Date.now() + '-' + Math.floor(Math.random() * 10000),
      d: dayStr(),
      size: g.size,
      kyu: g.kyu,
      pvp: !!g.pvp,
      human: g.human,
      handicap: r.handicap || 0,
      komi: r.komi !== undefined ? r.komi : 7.5,
      winMode: r.winMode || 'score',
      winner: winner === undefined ? 0 : winner,
      detail: detail || '',
      moves: g.moves.slice(),
    };
    gamesLog.unshift(entry);
    if (gamesLog.length > 15) gamesLog.length = 15;
    WQ.store('weiqi.gamesLog', gamesLog);
  }
  function recordResult(g, winner, detail) {
    var e = { d: dayStr(), s: g.size };
    if (g.pvp) { rec.pvp++; e.p = 1; e.w = winner === BLACK ? 'B' : 'W'; }
    else {
      var row = rec.kyu[g.kyu] || [0, 0];
      row[0]++; if (winner === g.human) row[1]++;
      rec.kyu[g.kyu] = row; e.k = g.kyu; e.win = winner === g.human ? 1 : 0;
    }
    rec.recent.unshift(e);
    rec.recent.length = Math.min(rec.recent.length, 30);
    WQ.store('weiqi.records', rec);
    saveGameLog(g, winner, detail);
  }
  function recTotals() {
    var games = 0, wins = 0;
    Object.keys(rec.kyu).forEach(function (k) { games += rec.kyu[k][0]; wins += rec.kyu[k][1]; });
    return { games: games, wins: wins };
  }

  // ---------------------------------------------------------- daily puzzle
  function dailyStreak() { return daily.last === dayStr() || daily.last === dayOffset(-1) ? daily.streak : 0; }
  function dailyDone() { return daily.last === dayStr(); }
  function findLevel(id) {
    var CATS = WQ.CATS;
    for (var ci = 0; ci < CATS.length; ci++) {
      var chs = CATS[ci].chapters;
      for (var h = 0; h < chs.length; h++) {
        for (var l = 0; l < chs[h].levels.length; l++) if (chs[h].levels[l].id === id) return { cat: ci, ch: h, lv: l };
      }
    }
    return null;
  }
  /** Today's puzzle: from chapters the child can open, review (~30%) or unsolved ones first. Fixed for the day. */
  function dailyPick() {
    var today = dayStr();
    if (daily.pick && daily.pick.d === today && findLevel(daily.pick.id)) return findLevel(daily.pick.id);
    if (WQ.ensureNeedReview) WQ.ensureNeedReview();
    var open = [], fresh = [], review = [], need = WQ.tsProgress.needReview || {};
    WQ.CATS.forEach(function (cat, ci) {
      cat.chapters.forEach(function (chap, h) {
        if (!WQ.chapUnlocked(ci, h)) return;
        chap.levels.forEach(function (lv, l) {
          if (lv.kind !== 'puzzle') return;
          var at = { cat: ci, ch: h, lv: l, id: lv.id };
          open.push(at);
          if (need[lv.id]) review.push(at);
          if (!WQ.tsProgress.solved[lv.id]) fresh.push(at);
        });
      });
    });
    var n = dayNumber(today);
    var preferReview = review.length > 0 && ((n * 31) % 10) < 3;
    var pool = preferReview ? review : (fresh.length ? fresh.slice(0, 20) : open);
    if (!pool.length) return null;
    var pick = pool[(n * 7919) % pool.length];
    daily.pick = { d: today, id: pick.id };
    WQ.store('weiqi.daily', daily);
    return pick;
  }
  function openDaily() {
    var at = dailyPick();
    if (!at) { WQ.toast('先去教學關卡玩一下吧'); return; }
    Sound.select();
    WQ.transition(function () { WQ.clearPlay(); WQ.startLevel(at.cat, at.ch, at.lv); WQ.S.game.ts.daily = true; });
  }
  function dailySolved() {
    var today = dayStr();
    if (daily.last === today) return false;
    daily.streak = daily.last === dayOffset(-1) ? daily.streak + 1 : 1;
    daily.best = Math.max(daily.best, daily.streak);
    daily.total++;
    daily.last = today;
    WQ.store('weiqi.daily', daily);
    return true;
  }
  /** Where 回到選關 goes: the level list, the category screen (review book), or the main menu (daily). */
  function tsBack() {
    var ts = WQ.S.game.ts;
    if (ts.daily) WQ.toMenu(); else if (ts.reviewMode) WQ.openCats(); else WQ.openLevels(ts.cat, ts.ch, ts.lv);
  }

  // ---------------------------------------------------------- play time
  // Minutes on screen per day (only while someone pressed a key in the last 3 minutes).
  var LIMITS = [0, 20, 30, 45, 60, 90];
  function trackTime(tm) {
    var S = WQ.S, settings = WQ.settings;
    var dt = timeTick.last ? tm - timeTick.last : 0;
    timeTick.last = tm;
    if (dt <= 0 || dt > 2000 || S.paused || tm - (S.lastInput || 0) > 180000) return;
    var today = dayStr();
    playTime.days[today] = (playTime.days[today] || 0) + dt;
    if (tm - timeTick.saved > 30000) {
      timeTick.saved = tm;
      var keys = Object.keys(playTime.days).sort();
      while (keys.length > 21) delete playTime.days[keys.shift()];
      WQ.store('weiqi.time', playTime);
    }
    var lim = settings.limit || 0;
    if (lim && playTime.days[today] >= lim * 60000 && !S.restPop && !S.fade && S.screen !== 'splash' && tm >= (S.restNext || 0)) {
      S.restPop = { t0: tm, min: Math.round(playTime.days[today] / 60000) };
      WQ.Speech.say('今天玩了 ' + S.restPop.min + ' 分鐘囉，讓眼睛休息一下吧！');
      Sound.select();
    }
  }
  function minutesOn(day) { return Math.round((playTime.days[day] || 0) / 60000); }
  function limitItem() {
    var settings = WQ.settings;
    return {
      label: '每天遊戲時間', value: function () { var l = settings.limit || 0; return l ? l + ' 分鐘' : '不限制'; },
      change: function (d) {
        var i = LIMITS.indexOf(settings.limit || 0);
        settings.limit = LIMITS[(i + d + LIMITS.length) % LIMITS.length];
        WQ.S.restNext = 0; WQ.saveSettings();
      },
    };
  }
  function drawRestPop(c) {
    var t = WQ.theme(), S = WQ.S, p = S.restPop, tm = WQ.now(), W = WQ.W, H = WQ.H, PORT = WQ.PORT;
    var k = WQ.ease.outCubic(WQ.prog(p.t0, 400)), sk = WQ.ease.outBack(WQ.prog(p.t0, 600, 100));
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.75 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    if (PORT) c.translate(0, (H - 2160) / 2);
    var cx = W / 2;
    // A sleepy moon.
    c.save(); c.translate(cx, 760); c.scale(sk, sk); c.rotate(Math.sin(tm / 900) * 0.08);
    c.beginPath(); c.arc(0, 0, 260, 0, 6.29); c.clip();
    c.beginPath(); c.arc(0, 0, 260, 0, 6.29); c.moveTo(340, -70); c.arc(110, -70, 230, 0, 6.29);
    c.fillStyle = '#ffe28a'; c.fill('evenodd');
    c.restore();
    for (var i = 0; i < 3; i++) {
      var zt = (tm / 1400 + i / 3) % 1;
      c.save(); c.globalAlpha = k * (1 - zt);
      ZH.draw(c, 'Z', cx + 240 + zt * 160 + i * 20, 560 - zt * 260, 80 + i * 20, '#ffffff', { weight: 'bold' });
      c.restore();
    }
    WQ.drawFit(c, '今天玩了 ' + p.min + ' 分鐘囉', cx, 1230, 130, W - 120, t.accent, { weight: '900', serif: true, align: 'center' });
    WQ.drawFit(c, '讓眼睛休息一下，明天再來玩吧！', cx, 1440, 80, W - 120, '#ffffff', { weight: 'bold', align: 'center' });
    ZH.draw(c, WQ.okWord('按 OK 知道了'), cx, 1760 + Math.sin(tm / 260) * 8, 70, t.accent, { weight: 'bold', align: 'center' });
    c.restore();
  }

  function gameLogOutcome(e) {
    if (e.winner === 0) return { text: '平手', win: false };
    if (e.pvp) return { text: e.winner === BLACK ? '黑贏' : '白贏', win: true };
    var w = e.winner === e.human;
    return { text: w ? '你贏' : '電腦贏', win: w };
  }

  // ---------------------------------------------------------- records page
  function openRecords() {
    Sound.select();
    WQ.transition(function () {
      WQ.clearPlay();
      WQ.S.screen = 'records'; WQ.S.tsT0 = WQ.now();
      if (WQ.S.recTab === undefined) WQ.S.recTab = 0;
      WQ.S.recSel = 0;
    });
  }
  function recordsKey(k) {
    var S = WQ.S;
    if (WQ.PORT) {
      if (k === 'up' || k === 'down') { WQ.scrollRecords(k === 'up' ? -300 : 300); return; }
      if (k === 'back' || k === 'ok') { Sound.back(); WQ.toMenu(); }
      return;
    }
    if (k === 'back') { Sound.back(); WQ.toMenu(); return; }
    if (k === 'left' || k === 'right') {
      S.recTab = ((S.recTab || 0) + (k === 'right' ? 1 : 2)) % 3;
      S.recSel = 0;
      Sound.tick(0, 0.06);
      return;
    }
    if (S.recTab === 1 && gamesLog.length) {
      if (k === 'up' && S.recSel > 0) { S.recSel--; Sound.tick(0, 0.06); return; }
      if (k === 'down' && S.recSel < gamesLog.length - 1) { S.recSel++; Sound.tick(0, 0.06); return; }
      if (k === 'ok') { Sound.select(); WQ.openReview(gamesLog[S.recSel]); return; }
      return;
    }
    if (S.recTab === 2 && k === 'ok' && WQ.startRankGame) { Sound.select(); WQ.startRankGame(); return; }
    if (k === 'ok') { Sound.back(); WQ.toMenu(); }
  }
  var WEEKDAYS = '日一二三四五六';
  function drawRecords(c) {
    if (WQ.PORT) { WQ.drawRecordsP(c); return; }
    var t = WQ.theme(), S = WQ.S, stk = WQ.stk, CATS = WQ.CATS, W = WQ.W;
    var tot = recTotals(), L = 190, R = 2060, k0 = WQ.ease.outCubic(WQ.prog(S.tsT0, 500));
    WQ.drawTsTitle(c, '我的成績', '');
    // ---- Left: games.
    var y = 540;
    var head = stk.bestKyu < 99 ? '你已經可以贏 ' + stk.bestKyu + ' 級的電腦了！' : tot.games ? '還沒贏過電腦，加油！' : '還沒跟電腦下過棋喔';
    ZH.draw(c, head, L, y, 76, t.accent, { weight: 'bold' });
    var goal = stk.bestKyu < 99 ? (stk.bestKyu > Go.MIN_KYU ? '下一個目標：贏 ' + (stk.bestKyu - 1) + ' 級的電腦' : '你是最厲害的了！') : '下一個目標：贏 30 級的電腦';
    ZH.draw(c, goal, L, y + 120, 60, t.text, { weight: '500' });
    var tiles = [['下了', tot.games + rec.pvp, '盤'], ['贏電腦', tot.wins, '盤'], ['跟家人', rec.pvp, '盤'], ['每日一題', dailyStreak(), '天']];
    tiles.forEach(function (tl, i) {
      var x = L + i * 440, ty = 790;
      c.save(); c.globalAlpha *= k0;
      WQ.rrect(c, x, ty, 400, 250, 40); c.fillStyle = t.panel; c.fill();
      ZH.draw(c, tl[0], x + 200, ty + 70, 54, t.sub, { weight: '500', align: 'center' });
      var nw = ZH.measure(c, String(tl[1]), 110, { weight: 'bold' }), uw = ZH.measure(c, tl[2], 52, { weight: '500' });
      var sx = x + 200 - (nw + 20 + uw) / 2;
      ZH.draw(c, String(tl[1]), sx, ty + 170, 110, t.text, { weight: 'bold' });
      ZH.draw(c, tl[2], sx + nw + 20, ty + 185, 52, t.sub, { weight: '500' });
      c.restore();
    });

    // Left tab bar: 各級成績 | 歷史棋譜 | 棋力成長
    var tab = S.recTab === 1 ? 1 : S.recTab === 2 ? 2 : 0;
    var tabs = ['各級成績', '歷史棋譜（' + gamesLog.length + '）', '棋力成長'];
    tabs.forEach(function (label, ti) {
      var tx = L + ti * 575, ty = 1090, tw = 550, th = 96, on = tab === ti;
      c.save();
      WQ.rrect(c, tx, ty, tw, th, 32);
      c.fillStyle = on ? t.panelHi : t.panel; c.fill();
      if (on) { c.lineWidth = 5; c.strokeStyle = t.accent; c.stroke(); }
      WQ.drawFit(c, label, tx + tw / 2, ty + th / 2, 52, tw - 40, on ? t.text : t.sub, { weight: on ? 'bold' : '500', align: 'center' });
      c.restore();
      WQ.hit(tx, ty, tw, th, function () { if (S.recTab !== ti) { S.recTab = ti; S.recSel = 0; Sound.tick(0, 0.06); } });
    });

    if (tab === 0) {
      var ks = Object.keys(rec.kyu).map(Number).sort(function (a, b) { return b - a; });
      if (!ks.length) ZH.draw(c, '下完一盤，這裡就會有紀錄', L, 1290, 60, WQ.hexToRgba(t.sub, 0.8), { weight: '500' });
      if (ks.length > 5) ks = ks.slice(ks.length - 5);
      ks.forEach(function (kk, i) {
        var row = rec.kyu[kk], ry = 1280 + i * 130;
        c.save(); c.globalAlpha *= WQ.ease.outCubic(WQ.prog(S.tsT0, 420, 100 + i * 50));
        WQ.rrect(c, L, ry - 55, 1700, 110, 30); c.fillStyle = i % 2 ? t.panel : WQ.hexToRgba(t.sub, 0.08); c.fill();
        ZH.draw(c, kk + ' 級', L + 40, ry, 60, t.text, { weight: 'bold' });
        ZH.draw(c, '下了 ' + row[0] + ' 盤', L + 330, ry, 56, t.sub, { weight: '500' });
        ZH.draw(c, '贏了 ' + row[1] + ' 盤', L + 700, ry, 56, row[1] ? t.accent : t.sub, { weight: 'bold' });
        WQ.drawBar(c, L + 1100, ry - 18, 540, 36, row[0] ? row[1] / row[0] : 0);
        c.restore();
      });
    } else if (tab === 1) {
      if (!gamesLog.length) {
        ZH.draw(c, '下完一盤棋，就可以在這裡隨時看覆盤！', L, 1300, 58, WQ.hexToRgba(t.sub, 0.8), { weight: '500' });
      } else {
        var sel = WQ.clamp(S.recSel || 0, 0, gamesLog.length - 1);
        S.recSel = sel;
        var maxRows = 5, start = Math.max(0, Math.min(gamesLog.length - maxRows, sel - 2));
        var slice = gamesLog.slice(start, start + maxRows);
        slice.forEach(function (g, i) {
          var idx = start + i, ry = 1280 + i * 130, focused = idx === sel, oc = gameLogOutcome(g);
          c.save();
          WQ.rrect(c, L, ry - 55, 1700, 110, 30);
          c.fillStyle = focused ? t.panelHi : (i % 2 ? t.panel : WQ.hexToRgba(t.sub, 0.08)); c.fill();
          if (focused) { c.lineWidth = 5; c.strokeStyle = t.accent; c.stroke(); }
          var md = (g.d || '').slice(5);
          ZH.draw(c, md, L + 36, ry, 52, t.sub, { weight: '500' });
          ZH.draw(c, g.size + ' 路', L + 240, ry, 54, t.text, { weight: 'bold' });
          var opp = g.pvp ? '家人' : g.kyu + ' 級';
          ZH.draw(c, opp, L + 450, ry, 54, t.sub, { weight: '500' });
          ZH.draw(c, g.moves.length + ' 手', L + 740, ry, 52, t.sub, { weight: '500' });
          ZH.draw(c, oc.text, L + 980, ry, 54, oc.win ? t.accent : t.sub, { weight: 'bold' });
          ZH.draw(c, '看覆盤 ▸', L + 1660, ry, 52, focused ? t.accent : t.sub, { weight: 'bold', align: 'right' });
          c.restore();
          WQ.hit(L, ry - 55, 1700, 110, function () {
            S.recSel = idx; Sound.select(); WQ.openReview(g);
          }, function () {
            if (S.recSel !== idx) { S.recSel = idx; Sound.tick(0, 0.04); }
          });
        });
      }
    } else if (WQ.rank) {
      var rk = WQ.rank;
      // Top rank summary card
      c.save();
      WQ.rrect(c, L, 1220, 1700, 220, 36); c.fillStyle = t.panelHi; c.fill();
      c.lineWidth = 5; c.strokeStyle = WQ.hexToRgba('#f5c542', 0.65); c.stroke();
      WQ.drawStarBadge(c, L + 120, 1330, 82, rk.currentKyu + ' 級');
      ZH.draw(c, '目前認證：' + rk.currentKyu + ' 級', L + 240, 1290, 62, t.text, { weight: 'bold' });
      WQ.drawFit(c, WQ.rankStatusText(), L + 240, 1378, 50, 960, t.accent, { weight: 'bold' });
      var bx2 = L + 1240, by2 = 1272, bw2 = 420, bh2 = 116;
      WQ.rrect(c, bx2, by2, bw2, bh2, 32); c.fillStyle = WQ.hexToRgba(t.accent, 0.22); c.fill();
      c.lineWidth = 4; c.strokeStyle = t.accent; c.stroke();
      WQ.drawFit(c, '開始升等挑戰', bx2 + bw2 / 2, by2 + bh2 / 2, 50, bw2 - 36, t.text, { weight: 'bold', align: 'center' });
      c.restore();
      WQ.hit(bx2, by2, bw2, bh2, function () { Sound.select(); WQ.startRankGame(); });

      // Promotion history list
      var hist = rk.history || [];
      if (!hist.length) {
        ZH.draw(c, '參加升等挑戰，贏棋就能拿到第一張升等證書！', L, 1540, 56, WQ.hexToRgba(t.sub, 0.85), { weight: '500' });
      } else {
        hist.slice(0, 4).forEach(function (h, i) {
          var ry = 1525 + i * 112;
          c.save();
          WQ.rrect(c, L, ry - 48, 1700, 96, 28); c.fillStyle = i % 2 ? t.panel : WQ.hexToRgba(t.sub, 0.08); c.fill();
          WQ.drawStarBadge(c, L + 60, ry, 30, '');
          ZH.draw(c, h.d || '', L + 120, ry, 50, t.sub, { weight: '500' });
          ZH.draw(c, '升等認證：' + h.kyu + ' 級', L + 520, ry, 54, t.text, { weight: 'bold' });
          ZH.draw(c, '升等成功 ★', L + 1660, ry, 48, '#f5c542', { weight: 'bold', align: 'right' });
          c.restore();
        });
      }
    }

    // ---- Right: learning report (for grown-ups).
    c.save();
    WQ.rrect(c, R - 70, 450, W - R - 120, 1620, 54); c.fillStyle = WQ.hexToRgba(t.panel, 0.7); c.fill();
    c.restore();
    var rx = R, ry0 = 560, rw = W - R - 260;
    ZH.draw(c, '學習報告', rx, ry0, 84, t.text, { weight: 'bold', serif: true });
    ZH.draw(c, '給爸爸媽媽看', rx + ZH.measure(c, '學習報告', 84, { weight: 'bold', serif: true }) + 50, ry0 + 10, 50, t.sub, { weight: '500' });
    CATS.forEach(function (cat, ci) {
      var lv = WQ.catLevels(ci), n = WQ.solvedIn(lv), yy = ry0 + 150 + ci * 120;
      ZH.draw(c, cat.title, rx, yy, 58, t.text, { weight: 'bold' });
      WQ.drawBar(c, rx + 520, yy - 18, rw - 860, 36, lv.length ? n / lv.length : 0);
      ZH.draw(c, n + ' / ' + lv.length, rx + rw - 300, yy, 54, t.sub, { weight: '500' });
    });
    // Chapters with the most wrong tries.
    var fails = WQ.tsProgress.fail || {}, byChap = [];
    CATS.forEach(function (cat) {
      cat.chapters.forEach(function (chap) {
        var f = 0;
        chap.levels.forEach(function (l) { f += fails[l.id] || 0; });
        if (f) byChap.push({ title: chap.title, f: f });
      });
    });
    byChap.sort(function (a, b) { return b.f - a.f; });
    var fy = ry0 + 620;
    ZH.draw(c, '比較常答錯的', rx, fy, 58, t.sub, { weight: '500' });
    ZH.draw(c, byChap.length ? byChap.slice(0, 3).map(function (x) { return x.title; }).join('、') : '還沒有', rx, fy + 100, 62, t.text, { weight: 'bold' });
    // Minutes per day, last 7 days.
    var cy = ry0 + 840;
    var mins = [];
    for (var d = 6; d >= 0; d--) mins.push(minutesOn(dayOffset(-d)));
    ZH.draw(c, '最近 7 天，每天玩了幾分鐘', rx, cy, 58, t.sub, { weight: '500' });
    var maxM = Math.max(30, Math.max.apply(null, mins)), bw = 130, gap = (rw - 7 * bw) / 6, base = cy + 440;
    mins.forEach(function (m, i) {
      var bx = rx + i * (bw + gap), bh = 300 * Math.min(1, m / maxM) * k0, dd = new Date(); dd.setDate(dd.getDate() - (6 - i));
      c.save();
      WQ.rrect(c, bx, base - 300, bw, 300, 24); c.fillStyle = WQ.hexToRgba(t.sub, 0.12); c.fill();
      if (bh > 4) { WQ.rrect(c, bx, base - bh, bw, bh, 24); c.fillStyle = i === 6 ? t.accent : WQ.hexToRgba(t.accent, 0.6); c.fill(); }
      c.restore();
      ZH.draw(c, String(m), bx + bw / 2, base - Math.max(bh, 0) - 44, 46, t.text, { weight: 'bold', align: 'center' });
      ZH.draw(c, i === 6 ? '今天' : WEEKDAYS.charAt(dd.getDay()), bx + bw / 2, base + 70, 48, t.sub, { weight: '500', align: 'center' });
    });
    var lim = WQ.settings.limit || 0;
    ZH.draw(c, '每天遊戲時間：' + (lim ? lim + ' 分鐘' : '不限制') + '（在「設定」裡改）', rx, base + 175, 50, t.sub, { weight: '500' });
    var guide = tab === 1 && gamesLog.length
      ? [['arrows', '選擇'], ['OK', '看覆盤'], ['返回', '回到主畫面']]
      : tab === 2
        ? [['arrows', '切換分頁'], ['OK', '升等挑戰'], ['返回', '回到主畫面']]
        : [['arrows', '切換分頁', 'lr'], ['返回', '回到主畫面']];
    WQ.drawKeyGuide(c, 210, 2040, guide);
  }

  WQ.dayStr = dayStr;
  WQ.dayOffset = dayOffset;
  WQ.dayNumber = dayNumber;
  WQ.rec = rec;
  WQ.reloadRecords = reloadRecords;
  WQ.gamesLog = gamesLog;
  WQ.saveGameLog = saveGameLog;
  WQ.gameLogOutcome = gameLogOutcome;
  WQ.recordResult = recordResult;
  WQ.recTotals = recTotals;
  WQ.daily = daily;
  WQ.dailyStreak = dailyStreak;
  WQ.dailyDone = dailyDone;
  WQ.findLevel = findLevel;
  WQ.dailyPick = dailyPick;
  WQ.openDaily = openDaily;
  WQ.dailySolved = dailySolved;
  WQ.tsBack = tsBack;
  WQ.playTime = playTime;
  WQ.timeTick = timeTick;
  WQ.LIMITS = LIMITS;
  WQ.trackTime = trackTime;
  WQ.minutesOn = minutesOn;
  WQ.limitItem = limitItem;
  WQ.drawRestPop = drawRestPop;
  WQ.openRecords = openRecords;
  WQ.recordsKey = recordsKey;
  WQ.WEEKDAYS = WEEKDAYS;
  WQ.drawRecords = drawRecords;
})(window.WQ);
