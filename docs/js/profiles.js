/* Multi-player family profile manager with Canvas vector avatars (換人玩 / 家庭共用模式). */
(function (WQ) {
  'use strict';
  var MAX_PROFILES = 4;
  var IDS = ['p1', 'p2', 'p3', 'p4'];
  var AVATARS = [
    { id: 'cat', name: '小貓', bg: '#fb923c' },
    { id: 'bear', name: '小熊', bg: '#b47840' },
    { id: 'rabbit', name: '小兔', bg: '#f472b6' },
    { id: 'shiba', name: '小柴', bg: '#eab308' },
    { id: 'owl', name: '貓頭鷹', bg: '#818cf8' },
    { id: 'dino', name: '小恐龍', bg: '#34d399' },
  ];
  var PRESET_NAMES = [
    '小棋士 1 號', '小棋士 2 號', '小棋士 3 號', '小棋士 4 號',
    '哥哥', '姊姊', '弟弟', '妹妹', '爸爸', '媽媽', '小高手', '圍棋寶貝',
  ];

  function avatarInfo(id) {
    for (var i = 0; i < AVATARS.length; i++) if (AVATARS[i].id === id) return AVATARS[i];
    return AVATARS[0];
  }
  function activeProfile() {
    var ps = WQ.profiles;
    for (var i = 0; i < ps.list.length; i++) if (ps.list[i].id === ps.active) return ps.list[i];
    return ps.list[0];
  }
  function saveProfiles() { WQ.rawStore('weiqi.profiles', WQ.profiles); }

  function profileStats(pid) {
    var rk = WQ.loadForProfile(pid, 'weiqi.rank', null);
    var sk = WQ.loadForProfile(pid, 'weiqi.stickers', null);
    var kyu = rk && typeof rk.currentKyu === 'number' ? rk.currentKyu : 30;
    var cnt = sk && sk.got ? Object.keys(sk.got).length : 0;
    return { kyu: kyu, stickers: cnt };
  }

  function switchProfile(id, silent) {
    var ps = WQ.profiles, found = null;
    for (var i = 0; i < ps.list.length; i++) if (ps.list[i].id === id) found = ps.list[i];
    if (!found) return false;
    ps.active = found.id;
    saveProfiles();
    WQ.reloadProfileState();
    if (!silent) WQ.toast('歡迎回來，' + found.name + '！');
    return true;
  }

  function nextFreeId() {
    var used = {};
    WQ.profiles.list.forEach(function (p) { used[p.id] = 1; });
    for (var i = 0; i < IDS.length; i++) if (!used[IDS[i]]) return IDS[i];
    return null;
  }

  function createProfile(name, avatar) {
    if (WQ.profiles.list.length >= MAX_PROFILES) return null;
    var id = nextFreeId();
    if (!id) return null;
    var cleanName = String(name || '').trim().slice(0, 8) || ('小棋士 ' + (WQ.profiles.list.length + 1) + ' 號');
    var p = { id: id, name: cleanName, avatar: avatarInfo(avatar).id };
    WQ.profiles.list.push(p);
    WQ.profiles.active = p.id;
    saveProfiles();
    WQ.reloadProfileState();
    WQ.toast('建立好了！歡迎 ' + p.name);
    return p;
  }

  function updateProfile(id, name, avatar) {
    var ps = WQ.profiles;
    for (var i = 0; i < ps.list.length; i++) {
      if (ps.list[i].id === id) {
        ps.list[i].name = String(name || '').trim().slice(0, 8) || ps.list[i].name;
        ps.list[i].avatar = avatarInfo(avatar).id;
        saveProfiles();
        if (WQ.S.screen === 'menu') WQ.buildMainMenu();
        return ps.list[i];
      }
    }
    return null;
  }

  function deleteProfile(id) {
    var ps = WQ.profiles;
    if (ps.list.length <= 1) return false;
    var idx = -1;
    for (var i = 0; i < ps.list.length; i++) if (ps.list[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    Object.keys(WQ.PROFILE_KEYS).forEach(function (k) { WQ.removeStore(k, id); });
    var wasActive = ps.active === id;
    ps.list.splice(idx, 1);
    if (wasActive) ps.active = ps.list[0].id;
    saveProfiles();
    if (wasActive) WQ.reloadProfileState();
    else if (WQ.S.screen === 'menu') WQ.buildMainMenu();
    WQ.toast('檔案已經刪除了');
    return true;
  }

  // --------------------------------------------------- cute vector animal avatars
  function drawAvatar(c, id, cx, cy, R) {
    var info = avatarInfo(id);
    c.save();
    c.translate(cx, cy);
    // Outer ring & soft tinted circle
    c.beginPath(); c.arc(0, 0, R, 0, 6.28);
    c.fillStyle = info.bg; c.fill();
    c.lineWidth = Math.max(3, R * 0.07); c.strokeStyle = 'rgba(255,255,255,0.85)'; c.stroke();
    c.beginPath(); c.arc(0, 0, R * 0.92, 0, 6.28); c.clip();

    if (id === 'cat') {
      // Pointed ears
      c.fillStyle = '#fff3e0';
      [[-1, 1], [1, 1]].forEach(function (s) {
        c.beginPath(); c.moveTo(s[0] * R * 0.56, -R * 0.16); c.lineTo(s[0] * R * 0.46, -R * 0.78); c.lineTo(s[0] * R * 0.1, -R * 0.48); c.closePath(); c.fill();
        c.fillStyle = '#fda4af';
        c.beginPath(); c.moveTo(s[0] * R * 0.48, -R * 0.24); c.lineTo(s[0] * R * 0.42, -R * 0.62); c.lineTo(s[0] * R * 0.18, -R * 0.44); c.closePath(); c.fill();
        c.fillStyle = '#fff3e0';
      });
      // Face
      c.beginPath(); c.arc(0, R * 0.08, R * 0.58, 0, 6.28); c.fillStyle = '#fff3e0'; c.fill();
      // Eyes & nose
      c.fillStyle = '#291a10';
      c.beginPath(); c.arc(-R * 0.22, R * 0.02, R * 0.075, 0, 6.28); c.arc(R * 0.22, R * 0.02, R * 0.075, 0, 6.28); c.fill();
      c.fillStyle = '#fb7185';
      c.beginPath(); c.moveTo(-R * 0.07, R * 0.16); c.lineTo(R * 0.07, R * 0.16); c.lineTo(0, R * 0.24); c.closePath(); c.fill();
      // Whiskers
      c.strokeStyle = '#9a6b4c'; c.lineWidth = Math.max(2, R * 0.045); c.lineCap = 'round';
      [-1, 1].forEach(function (s) {
        c.beginPath();
        c.moveTo(s * R * 0.28, R * 0.16); c.lineTo(s * R * 0.56, R * 0.12);
        c.moveTo(s * R * 0.28, R * 0.25); c.lineTo(s * R * 0.56, R * 0.28);
        c.stroke();
      });
    } else if (id === 'bear') {
      // Round ears
      [-1, 1].forEach(function (s) {
        c.beginPath(); c.arc(s * R * 0.46, -R * 0.42, R * 0.22, 0, 6.28); c.fillStyle = '#784821'; c.fill();
        c.beginPath(); c.arc(s * R * 0.46, -R * 0.42, R * 0.12, 0, 6.28); c.fillStyle = '#d9a477'; c.fill();
      });
      // Face & snout
      c.beginPath(); c.arc(0, R * 0.06, R * 0.58, 0, 6.28); c.fillStyle = '#8b572a'; c.fill();
      c.beginPath(); c.ellipse(0, R * 0.22, R * 0.26, R * 0.2, 0, 0, 6.28); c.fillStyle = '#f3d6b3'; c.fill();
      // Eyes & nose
      c.fillStyle = '#24140a';
      c.beginPath(); c.arc(-R * 0.21, -R * 0.02, R * 0.075, 0, 6.28); c.arc(R * 0.21, -R * 0.02, R * 0.075, 0, 6.28); c.fill();
      c.beginPath(); c.ellipse(0, R * 0.15, R * 0.1, R * 0.07, 0, 0, 6.28); c.fill();
    } else if (id === 'rabbit') {
      // Tall bunny ears
      [-1, 1].forEach(function (s) {
        c.beginPath(); c.ellipse(s * R * 0.24, -R * 0.46, R * 0.14, R * 0.38, s * 0.12, 0, 6.28); c.fillStyle = '#ffffff'; c.fill();
        c.beginPath(); c.ellipse(s * R * 0.24, -R * 0.44, R * 0.07, R * 0.24, s * 0.12, 0, 6.28); c.fillStyle = '#fbcfe8'; c.fill();
      });
      // Face & rosy cheeks
      c.beginPath(); c.arc(0, R * 0.16, R * 0.52, 0, 6.28); c.fillStyle = '#ffffff'; c.fill();
      c.fillStyle = 'rgba(244,114,182,0.4)';
      c.beginPath(); c.arc(-R * 0.3, R * 0.24, R * 0.11, 0, 6.28); c.arc(R * 0.3, R * 0.24, R * 0.11, 0, 6.28); c.fill();
      // Eyes & nose
      c.fillStyle = '#2c1a24';
      c.beginPath(); c.arc(-R * 0.18, R * 0.08, R * 0.07, 0, 6.28); c.arc(R * 0.18, R * 0.08, R * 0.07, 0, 6.28); c.fill();
      c.fillStyle = '#f472b6';
      c.beginPath(); c.arc(0, R * 0.21, R * 0.06, 0, 6.28); c.fill();
    } else if (id === 'shiba') {
      // Triangular ears
      [-1, 1].forEach(function (s) {
        c.beginPath(); c.moveTo(s * R * 0.55, -R * 0.16); c.lineTo(s * R * 0.44, -R * 0.72); c.lineTo(s * R * 0.12, -R * 0.46); c.closePath(); c.fillStyle = '#c9821a'; c.fill();
      });
      // Golden head + cream cheeks
      c.beginPath(); c.arc(0, R * 0.08, R * 0.58, 0, 6.28); c.fillStyle = '#d99126'; c.fill();
      c.beginPath(); c.ellipse(-R * 0.2, R * 0.26, R * 0.3, R * 0.24, 0, 0, 6.28); c.fillStyle = '#fffbeb'; c.fill();
      c.beginPath(); c.ellipse(R * 0.2, R * 0.26, R * 0.3, R * 0.24, 0, 0, 6.28); c.fill();
      // Cute cream eyebrow dots
      c.beginPath(); c.arc(-R * 0.18, -R * 0.16, R * 0.065, 0, 6.28); c.arc(R * 0.18, -R * 0.16, R * 0.065, 0, 6.28); c.fill();
      // Eyes, nose, happy tongue
      c.fillStyle = '#291a0d';
      c.beginPath(); c.arc(-R * 0.22, R * 0.02, R * 0.07, 0, 6.28); c.arc(R * 0.22, R * 0.02, R * 0.07, 0, 6.28); c.fill();
      c.beginPath(); c.ellipse(0, R * 0.18, R * 0.09, R * 0.065, 0, 0, 6.28); c.fill();
      c.fillStyle = '#fb7185';
      c.beginPath(); c.arc(0, R * 0.34, R * 0.085, 0, Math.PI); c.fill();
    } else if (id === 'owl') {
      // Ear tufts
      [-1, 1].forEach(function (s) {
        c.beginPath(); c.moveTo(s * R * 0.5, -R * 0.24); c.lineTo(s * R * 0.56, -R * 0.68); c.lineTo(s * R * 0.18, -R * 0.44); c.closePath(); c.fillStyle = '#4f46e5'; c.fill();
      });
      // Round owl face
      c.beginPath(); c.arc(0, R * 0.08, R * 0.58, 0, 6.28); c.fillStyle = '#5b52d6'; c.fill();
      // Big white eye rings
      [-1, 1].forEach(function (s) {
        c.beginPath(); c.arc(s * R * 0.22, R * 0.02, R * 0.21, 0, 6.28); c.fillStyle = '#ffffff'; c.fill();
        c.beginPath(); c.arc(s * R * 0.22, R * 0.02, R * 0.1, 0, 6.28); c.fillStyle = '#1e1b4b'; c.fill();
        c.beginPath(); c.arc(s * R * 0.22 - R * 0.03, -R * 0.02, R * 0.035, 0, 6.28); c.fillStyle = '#ffffff'; c.fill();
      });
      // Golden beak
      c.fillStyle = '#facc15';
      c.beginPath(); c.moveTo(-R * 0.1, R * 0.16); c.lineTo(R * 0.1, R * 0.16); c.lineTo(0, R * 0.34); c.closePath(); c.fill();
    } else {
      // Dino: 3 cute spikes on top
      c.fillStyle = '#fb7185';
      [-0.3, 0, 0.3].forEach(function (ox) {
        c.beginPath(); c.arc(ox * R, -R * 0.48 + Math.abs(ox) * R * 0.25, R * 0.14, 0, 6.28); c.fill();
      });
      // Mint green round head
      c.beginPath(); c.arc(0, R * 0.08, R * 0.56, 0, 6.28); c.fillStyle = '#10b981'; c.fill();
      c.beginPath(); c.ellipse(0, R * 0.34, R * 0.38, R * 0.22, 0, 0, 6.28); c.fillStyle = '#a7f3d0'; c.fill();
      // Eyes & cheerful smile
      c.fillStyle = '#064e3b';
      c.beginPath(); c.arc(-R * 0.22, -R * 0.02, R * 0.075, 0, 6.28); c.arc(R * 0.22, -R * 0.02, R * 0.075, 0, 6.28); c.fill();
      c.strokeStyle = '#064e3b'; c.lineWidth = Math.max(2, R * 0.055); c.lineCap = 'round';
      c.beginPath(); c.arc(0, R * 0.12, R * 0.18, 0.2, Math.PI - 0.2); c.stroke();
    }
    c.restore();
  }

  // --------------------------------------------------- main menu profile badge
  function drawProfilePill(c) {
    var t = WQ.theme(), PORT = WQ.PORT, W = WQ.W, p = activeProfile();
    var pw = PORT ? 640 : 820, ph = PORT ? 118 : 128;
    var px = PORT ? W - 70 - pw : 3720 - pw;
    var py = PORT ? 140 : 76;
    c.save();
    WQ.rrect(c, px, py, pw, ph, ph / 2);
    c.fillStyle = t.panel; c.fill();
    c.lineWidth = 4; c.strokeStyle = WQ.hexToRgba(t.accent, 0.55); c.stroke();
    var r = ph * 0.38;
    drawAvatar(c, p.avatar, px + ph * 0.52, py + ph / 2, r);
    var tagF = PORT ? 36 : 42;
    var tagW = ZH.measure(c, '換人玩', tagF, { weight: 'bold' });
    var nx = px + ph + 8, maxNW = Math.max(120, pw - ph - 8 - tagW - 60);
    WQ.drawFit(c, p.name, nx, py + ph / 2, PORT ? 44 : 50, maxNW, t.text, { weight: 'bold' });
    ZH.draw(c, '換人玩', px + pw - 30, py + ph / 2, tagF, t.accent, { weight: 'bold', align: 'right' });
    c.restore();
    WQ.hit(px, py, pw, ph, function () { Sound.select(); openProfiles(); });
  }

  // --------------------------------------------------- profile switcher modal
  function openProfiles() {
    var ps = WQ.profiles, curIdx = 0;
    for (var i = 0; i < ps.list.length; i++) if (ps.list[i].id === ps.active) curIdx = i;
    var ov = {
      kind: 'profiles',
      t0: WQ.now(),
      zone: 0, // 0 = profile cards, 1 = action buttons
      cardIdx: curIdx,
      actIdx: 0,
      actions: function () {
        var acts = [{ id: 'edit', label: '改頭像和名字' }];
        if (ps.list.length < MAX_PROFILES) acts.push({ id: 'add', label: '新增檔案' });
        if (ps.list.length > 1) acts.push({ id: 'del', label: '刪除檔案' });
        acts.push({ id: 'done', label: '完成', primary: true });
        return acts;
      },
      key: function (k) {
        var n = ps.list.length, acts = this.actions();
        if (this.cardIdx >= n) this.cardIdx = n - 1;
        if (this.actIdx >= acts.length) this.actIdx = acts.length - 1;
        if (this.zone === 0) {
          if (k === 'left' && this.cardIdx > 0) { this.cardIdx--; Sound.tick(0, 0.06); }
          else if (k === 'right' && this.cardIdx < n - 1) { this.cardIdx++; Sound.tick(0, 0.06); }
          else if (k === 'down') { this.zone = 1; Sound.tick(0, 0.06); }
          else if (k === 'ok') {
            var chosen = ps.list[this.cardIdx];
            if (chosen.id === ps.active) { Sound.select(); openProfileEdit(chosen); }
            else { Sound.select(); WQ.S.overlay = null; switchProfile(chosen.id); }
          }
        } else {
          if (k === 'left' && this.actIdx > 0) { this.actIdx--; Sound.tick(0, 0.06); }
          else if (k === 'right' && this.actIdx < acts.length - 1) { this.actIdx++; Sound.tick(0, 0.06); }
          else if (k === 'up') { this.zone = 0; Sound.tick(0, 0.06); }
          else if (k === 'ok') {
            var a = acts[this.actIdx];
            Sound.select();
            runProfileAction(a.id, ps.list[this.cardIdx]);
          }
        }
      },
    };
    WQ.S.overlay = ov;
  }

  function runProfileAction(id, target) {
    if (id === 'edit') openProfileEdit(target || activeProfile());
    else if (id === 'add') openProfileEdit(null);
    else if (id === 'del') confirmDeleteProfile(target || activeProfile());
    else WQ.S.overlay = null;
  }

  function confirmDeleteProfile(p) {
    if (!p || WQ.profiles.list.length <= 1) return;
    var l = new WQ.List([
      { label: '取消', primary: true, ok: function () { openProfiles(); } },
      { label: '確定刪除', ok: function () { deleteProfile(p.id); openProfiles(); } },
    ]);
    l.kind = 'profileDel';
    l.title = '要刪除「' + p.name + '」嗎？';
    l.firstAccent = true;
    l.lines = ['這個檔案的貼紙、關卡和棋譜都會不見喔', '其他家人的檔案不會受影響'];
    WQ.S.overlay = l;
  }

  function openProfileEdit(existing) {
    var isNew = !existing;
    var avIdx = 0, nameIdx = 0;
    if (existing) {
      for (var i = 0; i < AVATARS.length; i++) if (AVATARS[i].id === existing.avatar) avIdx = i;
      var ni = PRESET_NAMES.indexOf(existing.name);
      nameIdx = ni >= 0 ? ni : 0;
    } else {
      avIdx = WQ.profiles.list.length % AVATARS.length;
      nameIdx = Math.min(WQ.profiles.list.length, 3);
    }
    var draft = { name: existing ? existing.name : PRESET_NAMES[nameIdx], avatar: AVATARS[avIdx].id };
    var items = [
      {
        label: '可愛頭像',
        value: function () { return avatarInfo(draft.avatar).name; },
        change: function (d) { avIdx = (avIdx + d + AVATARS.length) % AVATARS.length; draft.avatar = AVATARS[avIdx].id; },
      },
      {
        label: '暱稱',
        value: function () { return draft.name; },
        change: function (d) { nameIdx = (nameIdx + d + PRESET_NAMES.length) % PRESET_NAMES.length; draft.name = PRESET_NAMES[nameIdx]; },
      },
    ];
    if (WQ.IS_WEB) {
      items.push({
        label: '自己打名字',
        ok: function () {
          var v = window.prompt('請輸入 1 到 6 個字的暱稱', draft.name);
          if (v && v.trim()) draft.name = v.trim().slice(0, 6);
        },
      });
    }
    items.push({
      label: isNew ? '建立並開始玩' : '儲存修改',
      primary: true,
      ok: function () {
        WQ.S.overlay = null;
        if (isNew) createProfile(draft.name, draft.avatar);
        else { updateProfile(existing.id, draft.name, draft.avatar); WQ.toast('檔案改好了！'); }
      },
    });
    items.push({ label: '返回', ok: function () { openProfiles(); } });
    var l = new WQ.List(items);
    l.kind = 'profileEdit';
    l.title = isNew ? '新增小朋友檔案' : '改頭像和名字';
    l.draft = draft;
    WQ.S.overlay = l;
  }

  function drawProfiles(c, ov, k) {
    var t = WQ.theme(), W = WQ.W, H = WQ.H, PORT = WQ.PORT, ps = WQ.profiles, list = ps.list;
    var acts = ov.actions();
    var cw2 = PORT ? W - 80 : 2840, chh = PORT ? 2020 : 1560;
    var cx = (W - cw2) / 2, cy = (H - chh) / 2 + (1 - k) * 120;

    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.62 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 80;
    WQ.rrect(c, cx, cy, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5); c.stroke();

    WQ.drawFit(c, '換人玩', W / 2, cy + (PORT ? 140 : 150), PORT ? 92 : 112, cw2 - 120, t.text, { weight: '900', serif: true, align: 'center' });
    WQ.drawFit(c, '最多 4 個檔案，每個人的棋力、貼紙和時間都分開存', W / 2, cy + (PORT ? 255 : 275), PORT ? 46 : 56, cw2 - 120, t.sub, { weight: '500', align: 'center' });

    // Profile cards
    var cols = PORT ? 2 : Math.max(2, list.length);
    var gap = PORT ? 36 : 48, padX = PORT ? 55 : 90;
    var availW = cw2 - padX * 2;
    var cardW = PORT ? (availW - gap) / 2 : Math.min(620, (availW - gap * (cols - 1)) / cols);
    var cardH = PORT ? 540 : 720;
    var rowW = PORT ? availW : list.length * cardW + (list.length - 1) * gap;
    var startX = PORT ? cx + padX : W / 2 - rowW / 2;
    var startY = cy + (PORT ? 345 : 390);

    list.forEach(function (p, i) {
      var col = PORT ? i % 2 : i, row = PORT ? Math.floor(i / 2) : 0;
      var rx = startX + col * (cardW + gap), ry = startY + row * (cardH + gap);
      var isAct = p.id === ps.active, focused = ov.zone === 0 && ov.cardIdx === i;
      var st = profileStats(p.id);
      c.save();
      WQ.rrect(c, rx, ry, cardW, cardH, 44);
      c.fillStyle = focused ? t.panelHi : t.panel; c.fill();
      if (focused || isAct) {
        c.lineWidth = focused ? 8 : 4;
        c.strokeStyle = focused ? t.accent : WQ.hexToRgba(t.accent, 0.55);
        c.stroke();
      }
      if (isAct) {
        var bw = PORT ? 190 : 210, bh = PORT ? 58 : 64;
        WQ.rrect(c, rx + cardW / 2 - bw / 2, ry + 26, bw, bh, bh / 2);
        c.fillStyle = t.accent; c.fill();
        ZH.draw(c, '使用中', rx + cardW / 2, ry + 26 + bh / 2, PORT ? 38 : 42, t.bg[1], { weight: 'bold', align: 'center' });
      }
      drawAvatar(c, p.avatar, rx + cardW / 2, ry + (PORT ? 220 : 285), PORT ? 105 : 140);
      WQ.drawFit(c, p.name, rx + cardW / 2, ry + (PORT ? 380 : 495), PORT ? 54 : 64, cardW - 40, t.text, { weight: 'bold', align: 'center' });
      WQ.drawFit(c, '認證 ' + st.kyu + ' 級・貼紙 ' + st.stickers + ' 張', rx + cardW / 2, ry + (PORT ? 462 : 600), PORT ? 38 : 44, cardW - 36, t.sub, { weight: '500', align: 'center' });
      c.restore();
      (function (idx, prof) {
        WQ.hit(rx, ry, cardW, cardH, function () {
          ov.zone = 0; ov.cardIdx = idx;
          if (prof.id === ps.active) { Sound.select(); openProfileEdit(prof); }
          else { Sound.select(); WQ.S.overlay = null; switchProfile(prof.id); }
        }, function () {
          if (ov.zone !== 0 || ov.cardIdx !== idx) { ov.zone = 0; ov.cardIdx = idx; Sound.tick(0, 0.04); }
        });
      })(i, p);
    });

    // Bottom action buttons
    var abGap = PORT ? 24 : 36;
    var abCols = PORT ? 2 : acts.length;
    var abH = PORT ? 132 : 140;
    var abW = PORT ? (availW - abGap) / 2 : (availW - abGap * (acts.length - 1)) / acts.length;
    var abY = PORT ? cy + chh - 340 : cy + chh - 240;
    acts.forEach(function (a, ai) {
      var bx = PORT ? cx + padX + (ai % 2) * (abW + abGap) : cx + padX + ai * (abW + abGap);
      var by = PORT ? abY + Math.floor(ai / 2) * (abH + 24) : abY;
      var focused = ov.zone === 1 && ov.actIdx === ai;
      c.save();
      WQ.rrect(c, bx, by, abW, abH, 38);
      c.fillStyle = a.primary ? (focused ? t.accent : WQ.hexToRgba(t.accent, 0.8)) : (focused ? t.panelHi : t.panel);
      c.fill();
      if (focused) { c.lineWidth = 7; c.strokeStyle = a.primary ? '#ffffff' : t.accent; c.stroke(); }
      else if (!a.primary) { c.lineWidth = 3; c.strokeStyle = WQ.hexToRgba(t.sub, 0.45); c.stroke(); }
      var fg = a.primary ? t.bg[1] : (a.id === 'del' ? '#ff7a6e' : t.text);
      WQ.drawFit(c, a.label, bx + abW / 2, by + abH / 2, PORT ? 50 : 56, abW - 36, fg, { weight: 'bold', align: 'center' });
      c.restore();
      (function (idx, actId) {
        WQ.hit(bx, by, abW, abH, function () {
          ov.zone = 1; ov.actIdx = idx; Sound.select(); runProfileAction(actId, ps.list[ov.cardIdx]);
        }, function () {
          if (ov.zone !== 1 || ov.actIdx !== idx) { ov.zone = 1; ov.actIdx = idx; Sound.tick(0, 0.04); }
        });
      })(ai, a.id);
    });
    c.restore();
  }

  function drawProfileEdit(c, l, k) {
    var t = WQ.theme(), W = WQ.W, H = WQ.H, PORT = WQ.PORT;
    var n = l.items.length, itemH = PORT ? 140 : 150, gap = 18;
    var cw2 = PORT ? W - 80 : 1780, pad = PORT ? 60 : 100;
    var previewH = PORT ? 380 : 410;
    var chh = 260 + previewH + n * (itemH + gap);
    var cx = (W - cw2) / 2, cy = (H - chh) / 2 + (1 - k) * 120;

    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.6 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 80;
    WQ.rrect(c, cx, cy, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5); c.stroke();
    WQ.drawFit(c, l.title, W / 2, cy + 130, PORT ? 84 : 96, cw2 - 120, t.text, { weight: 'bold', serif: true, align: 'center' });
    // Live vector avatar + name preview
    var avY = cy + (PORT ? 335 : 350);
    drawAvatar(c, l.draft.avatar, W / 2, avY, PORT ? 115 : 130);
    WQ.drawFit(c, l.draft.name, W / 2, avY + (PORT ? 175 : 195), PORT ? 58 : 66, cw2 - 160, t.accent, { weight: 'bold', align: 'center' });
    c.restore();
    c.save(); c.globalAlpha = k;
    l.draw(c, cx + pad, cy + 210 + previewH, cw2 - 2 * pad, itemH, gap, { center: false, fontSize: PORT ? 60 : 66 });
    c.restore();
  }

  WQ.MAX_PROFILES = MAX_PROFILES;
  WQ.AVATARS = AVATARS;
  WQ.PRESET_NAMES = PRESET_NAMES;
  WQ.activeProfile = activeProfile;
  WQ.saveProfiles = saveProfiles;
  WQ.profileStats = profileStats;
  WQ.switchProfile = switchProfile;
  WQ.createProfile = createProfile;
  WQ.updateProfile = updateProfile;
  WQ.deleteProfile = deleteProfile;
  WQ.drawAvatar = drawAvatar;
  WQ.drawProfilePill = drawProfilePill;
  WQ.openProfiles = openProfiles;
  WQ.openProfileEdit = openProfileEdit;
  WQ.confirmDeleteProfile = confirmDeleteProfile;
  WQ.drawProfiles = drawProfiles;
  WQ.drawProfileEdit = drawProfileEdit;
})(window.WQ);
