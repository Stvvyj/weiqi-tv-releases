/* Progress backup & restore via deflated base64url QR code (進度備份碼). */
(function (WQ) {
  'use strict';

  // The progress is packed into a code (deflated JSON, base64url) inside a link
  // to the web version. Scanning the QR code on another device opens the web
  // version there, which asks before replacing its own progress.
  var BACKUP_KEYS = { s: 'weiqi.settings', t: 'weiqi.tsumego', k: 'weiqi.stickers', r: 'weiqi.records', d: 'weiqi.daily', u: 'weiqi.rush', q: 'weiqi.rank' };

  function packProgress() {
    var o = { v: 1 };
    Object.keys(BACKUP_KEYS).forEach(function (k) { var v = WQ.load(BACKUP_KEYS[k], null); if (v) o[k] = v; });
    if (o.r && o.r.recent) { o.r = JSON.parse(JSON.stringify(o.r)); o.r.recent = o.r.recent.slice(0, 10); }
    return JSON.stringify(o);
  }
  function b64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(str) {
    str = str.replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    var s = atob(str), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function streamBytes(bytes, stream) {
    return new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function makeBackupCode() {
    var raw = new TextEncoder().encode(packProgress());
    if (!window.CompressionStream) return Promise.resolve('j' + b64url(raw));
    return streamBytes(raw, new CompressionStream('deflate-raw')).then(function (z) { return 'z' + b64url(z); }, function () { return 'j' + b64url(raw); });
  }
  function readBackupCode(code) {
    try {
      code = String(code).trim();
      var m = /#r=([\w-]+)/.exec(code);
      if (m) code = m[1];
      var kind = code.charAt(0), bytes = unb64url(code.slice(1));
      var p = kind === 'z' && window.DecompressionStream ? streamBytes(bytes, new DecompressionStream('deflate-raw')) : kind === 'j' ? Promise.resolve(bytes) : Promise.reject(new Error('code'));
      return p.then(function (b) { var o = JSON.parse(new TextDecoder().decode(b)); return o && o.v === 1 ? o : null; }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function progressSummary(o) {
    var sk = o.k && o.k.got ? Object.keys(o.k.got).length : 0, so = o.t && o.t.solved ? Object.keys(o.t.solved).length : 0;
    var rk = o.q && o.q.currentKyu < 30 ? '認證 ' + o.q.currentKyu + ' 級・' : '';
    return rk + '貼紙 ' + sk + ' 張・答對 ' + so + ' 題' + (o.d && o.d.streak ? '・每日一題連續 ' + o.d.streak + ' 天' : '');
  }
  function openBackup() {
    var items = [];
    if (WQ.IS_WEB && navigator.clipboard) items.push({ label: '複製備份碼', ok: copyBackup });
    if (WQ.IS_WEB) items.push({ label: '貼上備份碼', ok: pasteBackup });
    items.push({ label: '完成', primary: true, ok: function () { WQ.S.overlay = null; } });
    var l = new WQ.List(items, items.length - 1);
    l.kind = 'backup';
    l.summary = progressSummary(JSON.parse(packProgress()));
    WQ.S.overlay = l;
    makeBackupCode().then(function (code) {
      l.url = WQ.WEB_URL + '#r=' + code;
      try { var q = qrcode(0, 'L'); q.addData(l.url); q.make(); l.qr = q; } catch (e) { l.qrError = true; }
    }, function () { l.qrError = true; });
  }
  function copyBackup() {
    var l = WQ.S.overlay;
    if (!l || !l.url) return;
    navigator.clipboard.writeText(l.url).then(function () { WQ.toast('複製好了！可以用訊息傳到別的裝置'); }, function () { WQ.toast('沒辦法複製，請改用 QR code'); });
  }
  function pasteBackup() {
    var text = window.prompt('把備份碼（或備份連結）貼在這裡');
    if (!text) return;
    readBackupCode(text).then(function (o) { if (o) showRestore(o); else { Sound.illegal(); WQ.toast('這個備份碼不能用'); } });
  }
  function startRestore(code) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    readBackupCode(code).then(function (o) { if (o) showRestore(o); else WQ.toast('這個備份碼不能用'); });
  }
  function showRestore(o) {
    var l = new WQ.List([
      { label: '用這份進度', primary: true, ok: function () { applyRestore(o); } },
      { label: '取消', ok: function () { WQ.S.overlay = null; } },
    ]);
    l.kind = 'restore'; l.title = '要用這份進度嗎？'; l.firstAccent = true;
    l.lines = [progressSummary(o), '這台裝置上原本的進度，會被換成這一份'];
    WQ.S.overlay = l;
  }
  function applyRestore(o) {
    Object.keys(BACKUP_KEYS).forEach(function (k) {
      if (o[k]) WQ.store(BACKUP_KEYS[k], o[k]);
      else try { localStorage.removeItem(BACKUP_KEYS[k]); } catch (e) { /* ignore */ }
    });
    try { localStorage.removeItem('weiqi.game'); } catch (e) { /* ignore */ }
    try { sessionStorage.setItem('weiqi.skipSplash', '1'); } catch (e) { /* ignore */ }
    location.replace(location.pathname + location.search);
  }
  function drawBackup(c, l, k) {
    var t = WQ.theme(), W = WQ.W, H = WQ.H;
    var cx = 260, cy = 180 + (1 - k) * 120, cw2 = W - 520, chh = H - 360;
    c.save();
    c.fillStyle = 'rgba(0,0,0,' + (0.6 * k) + ')'; c.fillRect(0, 0, W, H);
    c.globalAlpha = k;
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 80;
    WQ.rrect(c, cx, cy, cw2, chh, 64); c.fillStyle = t.bg[0]; c.fill();
    c.shadowBlur = 0; c.lineWidth = 6; c.strokeStyle = WQ.hexToRgba(t.accent, 0.5); c.stroke();
    var qs = 1400, qx = cx + 120, qy = cy + (chh - qs) / 2;
    WQ.rrect(c, qx, qy, qs, qs, 40); c.fillStyle = '#ffffff'; c.fill();
    if (l.qr) {
      var n = l.qr.getModuleCount(), m = (qs - 140) / n;
      c.fillStyle = '#000000';
      for (var r = 0; r < n; r++) for (var q = 0; q < n; q++) {
        if (l.qr.isDark(r, q)) c.fillRect(qx + 70 + q * m, qy + 70 + r * m, m + 0.8, m + 0.8);
      }
    } else {
      ZH.draw(c, l.qrError ? '請用「複製備份碼」' : '準備中', qx + qs / 2, qy + qs / 2, 64, '#555555', { weight: 'bold', align: 'center' });
    }
    var rx = qx + qs + 130, rw = cx + cw2 - 120 - rx, y = cy + 380;
    ZH.draw(c, '進度備份碼', rx, cy + 190, 110, t.text, { weight: '900', serif: true });
    var msg = WQ.IS_WEB ? '用另一台手機或平板的相機，掃左邊的圖案，就可以在那台裝置上接著玩。' : '用手機或平板的相機，掃左邊的圖案，就可以在手機、平板或電腦上，接著玩電視上的進度。';
    WQ.wrapText(c, msg, rw, 62, { weight: '500' }).forEach(function (ln) { ZH.draw(c, ln, rx, y, 62, t.sub, { weight: '500' }); y += 120; });
    y += 40;
    WQ.wrapText(c, l.summary, rw, 62, { weight: 'bold' }).forEach(function (ln) { ZH.draw(c, ln, rx, y, 62, t.accent, { weight: 'bold' }); y += 110; });
    c.restore();
    var ih = 150, gap = 22, ly = cy + chh - 120 - l.items.length * (ih + gap) + gap;
    c.save(); c.globalAlpha = k;
    l.draw(c, rx, ly, rw, ih, gap, { center: true, fontSize: 66 });
    c.restore();
    WQ.drawToast(c, rx + rw / 2, ly - 110, 'center');
  }

  WQ.BACKUP_KEYS = BACKUP_KEYS;
  WQ.packProgress = packProgress;
  WQ.makeBackupCode = makeBackupCode;
  WQ.readBackupCode = readBackupCode;
  WQ.progressSummary = progressSummary;
  WQ.openBackup = openBackup;
  WQ.copyBackup = copyBackup;
  WQ.pasteBackup = pasteBackup;
  WQ.startRestore = startRestore;
  WQ.showRestore = showRestore;
  WQ.applyRestore = applyRestore;
  WQ.drawBackup = drawBackup;
})(window.WQ);
