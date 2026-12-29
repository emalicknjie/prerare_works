/* =====================================================================================
   Claude fixes: talk to Claude Code from inside the headset.
   Hold the right grip, point at the problem, speak, release.
   → /.netlify/functions/fix transcribes the note and opens a GitHub issue labelled vr-fix
   → the GitHub workflow runs Claude Code, which edits src/ and opens a pull request
   → Netlify builds a deploy preview → Preview / Ship / Discard / Undo from the menu.
   Secrets live only in Netlify environment variables; the page holds a passphrase.
   ===================================================================================== */
const BUILD = '__BUILD__';
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };
const FX = { pass: LS.get('prerare.pass') || '', items: [], sig: '', head: '', rec: null, chunks: [], t0: 0, stream: null, ctx: null, msg: '', msgUntil: 0, msgSig: '', poll: 0, confirm: null, page: 'main', sending: false, last: 0, toast: null };
// a deploy preview lives at deploy-preview-<PR>--<site>.netlify.app
const PV = location.hostname.match(/^deploy-preview-(\d+)--(.+)$/);
FX.preview = PV ? +PV[1] : null;
FX.live = PV ? 'https://' + PV[2] : location.origin;
// the Preview button passes the passphrase in the URL fragment (never sent to a server); keep it and clean the URL
(() => { const m = location.hash.match(/vrk=([^&]+)/); if (m) { FX.pass = decodeURIComponent(m[1]); LS.set('prerare.pass', FX.pass); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } } })();

async function api(path, body) {
  const r = await fetch('/.netlify/functions/' + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-vr-pass': FX.pass }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch (e) { }
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}
const now = () => performance.now() / 1000;
function say(s, secs) { FX.msg = s; FX.msgUntil = now() + (secs || 6); const n = el('fx-note'); if (n) n.textContent = s; }

/* ---------- what the viewer was looking at / pointing at when they started talking ---------- */
let pickList = null;
function nearestRegion(x, z) {
  let best = null, bd = 1e9;
  for (const [id, r] of Object.entries(REG)) {
    const inside = x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3];
    const cx = Math.min(r[1], Math.max(r[0], x)), cz = Math.min(r[3], Math.max(r[2], z));
    const d = inside ? -1 / ((r[1] - r[0]) * (r[3] - r[2])) : Math.hypot(x - cx, z - cz);   // inside: the smallest region wins
    if (d < bd) { bd = d; best = id; }
  }
  const s = STOPS.find(s => s.id === best);
  return best ? { stop: best, title: s ? s.h : best, distance: Math.max(0, +bd.toFixed(1)) } : null;
}
function snapshot(o) {
  const c = {
    build: BUILD, preview: FX.preview, view: vr.on ? (vr.mode === 'table' ? 'tabletop' : 'step inside: ' + SPOTS[vr.spot].name) : 'desktop',
    stop: (stop + 1) + ' of ' + STOPS.length + ' (' + STOPS[stop].id + ': ' + STOPS[stop].h + ')', disease: ACT.key,
    caption: cap.head, dark: DARK
  };
  if (vr.on) Object.assign(c, { tableSize: vr.size, tableHeight_m: vr.tableH, passthrough: vr.ar, hz: vr.hz, quality: vr.q + '/2', lateFrames_pct: +(vr.late * 100).toFixed(1), captionOn: vr.capOn });
  if (o && o.c) {
    if (o.hover && o.hover.btn) c.pointingAt = { panel: o.hover.panel === capP ? 'caption panel' : 'menu', button: o.hover.btn.label };
    else if (o.hover && o.hover.spot !== undefined) c.pointingAt = { viewingSpotMarker: SPOTS[o.hover.spot].name };
    else {
      // one-off pick against ordinary meshes (instanced crowds skipped: too costly to test 4,000 figures mid-frame)
      if (!pickList) { pickList = []; world.traverse(m => { if (m.isMesh && !m.isInstancedMesh && m !== plinth && !discs.includes(m) && !hlBars.includes(m)) pickList.push(m); }); }
      o.c.updateMatrixWorld(true);
      rc.ray.origin.setFromMatrixPosition(o.c.matrixWorld); rc.ray.direction.set(0, 0, -1).transformDirection(o.c.matrixWorld);
      const h = rc.intersectObjects(pickList.filter(m => m.visible && (!m.parent || m.parent.visible)), false)[0];
      if (h) {
        const p = world.worldToLocal(h.point.clone());
        const mt = [].concat(h.object.material)[h.face && h.face.materialIndex || 0] || [].concat(h.object.material)[0];
        const col = mt && mt.color ? '#' + mt.color.getHexString() : null;
        c.pointingAt = { modelPoint_units: [+p.x.toFixed(1), +p.y.toFixed(2), +p.z.toFixed(1)], surfaceColor: col, geometry: h.object.geometry.type, region: nearestRegion(p.x, p.z) };
      } else c.pointingAt = 'nothing (empty space)';
    }
  }
  return c;
}

/* ---------- recording ---------- */
async function micStream() {
  if (FX.stream && FX.stream.getAudioTracks().some(t => t.readyState === 'live')) return FX.stream;
  FX.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  return FX.stream;
}
function releaseMic() { if (FX.stream) { FX.stream.getTracks().forEach(t => t.stop()); FX.stream = null; } }
async function recStart(o) {
  if (FX.rec || FX.sending) return;
  FX.want = true;
  if (!FX.pass) { say('Set up Claude fixes on the 2D page first (button under the disease switch).', 8); return; }
  FX.ctx = snapshot(o); FX.recBy = o || null;
  let s; try { s = await micStream(); } catch (e) { FX.want = false; say('Microphone blocked. Allow it on the 2D page, then try again.', 8); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  FX.chunks = [];
  try { FX.rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined); } catch (e) { say('Recording is not supported in this browser.', 8); return; }
  FX.rec.ondataavailable = e => { if (e.data && e.data.size) FX.chunks.push(e.data); };
  FX.rec.onstop = () => { const r = FX.rec; FX.rec = null; const dur = now() - FX.t0; if (dur < 0.7) { say('Too short. Hold the grip while you talk.'); return; } send(new Blob(FX.chunks, { type: r.mimeType || mime || 'audio/webm' }), dur); };
  FX.rec.start(); FX.t0 = now(); say('', 0); if (menuP) menuP.t.redraw();
  if (!FX.want) { FX.rec.stop(); return; }          // grip released while the microphone was opening
  const b = el('fx-rec'); if (b) b.textContent = 'Stop and send';
}
function recStop() { FX.want = false; if (FX.rec && FX.rec.state === 'recording') FX.rec.stop(); const b = el('fx-rec'); if (b) b.textContent = 'Record a fix'; setTimeout(() => { if (menuP) menuP.t.redraw(); }, 50); }
async function send(blob, dur) {
  FX.sending = true; say('Sending your note…', 30); if (menuP) menuP.t.redraw();
  try {
    const audio = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
    const r = await api('fix', { audio, mime: blob.type, seconds: +dur.toFixed(1), context: FX.ctx });
    say(`Sent as #${r.issue}: “${r.text.length > 90 ? r.text.slice(0, 88) + '…' : r.text}” Claude is on it.`, 12);
    refresh(true);
  } catch (e) { say('Could not send: ' + e.message, 10); }
  FX.sending = false; if (menuP) menuP.t.redraw();
}

/* ---------- fix list, preview, ship, discard, undo ---------- */
async function refresh(force) {
  if (!FX.pass || (!force && now() - FX.last < 4)) return;
  FX.last = now();
  try {
    const r = await api('status');
    const sig = JSON.stringify(r.items) + r.head;
    FX.head = r.head || ''; FX.siteUrl = r.site || FX.live;
    if (sig !== FX.sig) { FX.sig = sig; FX.items = r.items || []; if (menuP) menuP.t.redraw(); fxBanner(); }
  } catch (e) { if (/401/.test(e.message) || /passphrase/i.test(e.message)) say('Passphrase rejected. Set up Claude fixes again on the 2D page.', 10); }
}
const STATE = { working: ['CLAUDE IS WORKING', '#93a3ad'], building: ['BUILDING PREVIEW', '#93a3ad'], ready: ['PREVIEW READY', '#3fc7a4'], failed: ['PREVIEW FAILED', '#ef7358'], nochange: ['NO CHANGE MADE', '#ef7358'], runfailed: ['CLAUDE RUN FAILED', '#ef7358'], shipped: ['SHIPPED', '#cfa93c'], discarded: ['DISCARDED', '#6c7a84'], undone: ['UNDONE', '#6c7a84'] };
function previewUrl(it) { return it.preview + '#vrk=' + encodeURIComponent(FX.pass); }
async function decide(action, pr) {
  say(action === 'ship' ? `Shipping #${pr}…` : action === 'discard' ? `Discarding #${pr}…` : `Undoing #${pr}…`, 20);
  try {
    await api('decide', { action, pr });
    say(action === 'ship' ? `Shipped #${pr}. The live site updates in about a minute: then choose RELOAD.` : action === 'undo' ? `Undid #${pr}. Live in about a minute: then RELOAD.` : `Discarded #${pr}.`, 14);
    FX.reload = action !== 'discard';
    refresh(true);
    if (FX.preview && action !== 'undo') setTimeout(() => { location.href = FX.live; }, 2500);   // leave the preview once it is decided
  } catch (e) { say('Failed: ' + e.message, 10); }
}
// ship, discard and undo need a second tap within 4 s
function confirmTap(key, fn) { if (FX.confirm && FX.confirm.key === key && now() < FX.confirm.until) { FX.confirm = null; fn(); } else { FX.confirm = { key, until: now() + 4 }; say('Tap again to confirm.', 4); } if (menuP) menuP.t.redraw(); }
function fxAct(id) {
  const [k, n] = id.split(':'), pr = n ? +n : null;
  if (k === 'fxRec') { if (FX.rec) recStop(); else recStart(null); }
  else if (k === 'fixes') { vr.menuPage = 'fixes'; refresh(true); }
  else if (k === 'fxBack') vr.menuPage = 'main';
  else if (k === 'fxRefresh') refresh(true);
  else if (k === 'fxPrev') { const it = FX.items.find(i => i.pr === pr); if (it) location.href = previewUrl(it); }   // navigating ends the VR session; tap Enter VR on the preview
  else if (k === 'fxShip') confirmTap(id, () => decide('ship', pr));
  else if (k === 'fxDisc') confirmTap(id, () => decide('discard', pr));
  else if (k === 'fxUndo') confirmTap(id, () => decide('undo', pr));
  else if (k === 'fxLive') location.href = FX.live;
  else if (k === 'fxReload') location.reload();
  if (menuP) menuP.t.redraw();
}
// tap to start, tap again to send (the right grip does the same and also records what you point at)
function recBtn(wide) {
  if (FX.rec) return { id: 'fxRec', label: '■ STOP AND SEND', on: true };
  if (FX.sending) return { id: null, label: 'SENDING…' };
  return { id: 'fxRec', label: wide ? '● RECORD A FIX FOR CLAUDE' : '● RECORD A FIX' };
}
function fixBadge() { const n = FX.items.filter(i => i.state === 'ready').length; return n ? ` (${n} READY)` : ''; }

/* menu page drawn in place of the main menu */
function drawFixes(g, w, h, P) {
  g.fillStyle = UI.bg; g.fillRect(0, 0, w, h);
  g.fillStyle = '#c96a4b'; g.fillRect(0, 0, w, 10);
  txt(g, 'CLAUDE FIXES', 32, 74, '800 54px ' + FD, '#e6ebee');
  let y = flow(g, [{ t: 'Tap RECORD, say what to change, tap again to send. Or point at the problem and hold the right grip while you talk.', b: false }], 32, 112, w - 64, 24, 31, UI.muted, true, FM) + 6;
  const list = [], X = 32, W = w - 64, gap = 12, bh = 66;
  const row = items => { const bw = (W - gap * (items.length - 1)) / items.length; items.forEach((b, i) => list.push(Object.assign(b, { x: X + i * (bw + gap), y, w: bw, h: bh }))); y += bh + gap; };
  const armed = id => FX.confirm && FX.confirm.key === id && now() < FX.confirm.until;
  row([recBtn(true)]);
  if (!FX.pass) { y = flow(g, [{ t: 'Not set up yet. Exit VR and press "Set up Claude fixes" on the 2D page.', b: false }], X, y + 20, W, 30, 40, UI.ink, true) + 10; }
  if (FX.preview) {
    g.fillStyle = '#2d3b2f'; g.fillRect(X - 8, y, W + 16, 64); txt(g, 'YOU ARE VIEWING THE PREVIEW OF FIX #' + FX.preview, X + 8, y + 42, '700 28px ' + FM, '#bfe8d6', 'left', W - 16); y += 78;
    row([{ id: 'fxShip:' + FX.preview, label: armed('fxShip:' + FX.preview) ? 'TAP AGAIN: SHIP' : 'SHIP THIS', on: armed('fxShip:' + FX.preview) }, { id: 'fxDisc:' + FX.preview, label: armed('fxDisc:' + FX.preview) ? 'TAP AGAIN' : 'DISCARD' }, { id: 'fxLive', label: 'BACK TO LIVE' }]);
  }
  const items = FX.items.slice(0, FX.preview ? 3 : 4);
  if (FX.pass && !items.length) y = flow(g, [{ t: 'No fix requests yet.', b: false }], X, y + 30, W, 30, 40, UI.muted, true) + 10;
  for (const it of items) {
    const [lab, col] = STATE[it.state] || [it.state.toUpperCase(), UI.muted];
    y += 8; g.fillStyle = UI.line; g.fillRect(X, y, W, 2); y += 40;
    txt(g, '#' + (it.pr || it.issue), X, y, '800 30px ' + FM, '#e6ebee'); txt(g, lab, X + W, y, '700 26px ' + FM, col, 'right');
    y = flow(g, [{ t: it.title, b: false }], X, y + 38, W, 28, 34, UI.ink, true) - 2;
    const acts = [];
    if (it.state === 'ready' && it.pr !== FX.preview) acts.push({ id: 'fxPrev:' + it.pr, label: 'PREVIEW' }, { id: 'fxShip:' + it.pr, label: armed('fxShip:' + it.pr) ? 'TAP AGAIN' : 'SHIP', on: armed('fxShip:' + it.pr) }, { id: 'fxDisc:' + it.pr, label: armed('fxDisc:' + it.pr) ? 'TAP AGAIN' : 'DISCARD' });
    if (it.state === 'failed' || it.state === 'building') acts.push({ id: 'fxDisc:' + it.pr, label: armed('fxDisc:' + it.pr) ? 'TAP AGAIN' : 'DISCARD' });
    if (it.undo) acts.push({ id: 'fxUndo:' + it.pr, label: armed('fxUndo:' + it.pr) ? 'TAP AGAIN: UNDO' : 'UNDO THIS SHIP', on: armed('fxUndo:' + it.pr) });
    if (acts.length) { y += 4; row(acts); }
    if (y > h - 200) break;
  }
  y = h - 96;
  row(FX.reload ? [{ id: 'fxReload', label: 'RELOAD', on: true }, { id: 'fxRefresh', label: 'REFRESH' }, { id: 'fxBack', label: '◀ MENU' }] : [{ id: 'fxRefresh', label: 'REFRESH' }, { id: 'fxBack', label: '◀ MENU' }]);
  drawBtns(g, P, list, 26);
}

/* ---------- small status card on the right controller (raise it to read) ---------- */
function drawToast(g, w, h) {
  g.fillStyle = '#1c262e'; g.fillRect(0, 0, w, h);
  if (FX.rec) {
    g.fillStyle = '#e0533a'; g.beginPath(); g.arc(46, h / 2, 20, 0, 7); g.fill();
    txt(g, 'LISTENING  ' + Math.floor(now() - FX.t0) + ' s', 86, h / 2 + 14, '700 40px ' + FM, '#f0d9d2');
  } else flow(g, [{ t: FX.msg, b: false }], 24, 46, w - 48, 30, 38, UI.ink, true);
}
function fxFrame() {
  if (!FX.toast && ctrls.length) {
    FX.toast = makePanel(640, 200, 0.15, drawToast); FX.toast.g.position.set(0, 0.075, 0.03); FX.toast.g.rotation.x = -0.7;
  }
  if (!FX.toast) return;
  // the card rides on the controller that is not carrying the menu
  const host = ctrls.find(o => o.src && o !== menuHost) || null;
  if (host && FX.toast.g.parent !== host.grip) host.grip.add(FX.toast.g);
  const show = !!host && (!!FX.rec || FX.sending || (FX.msg && now() < FX.msgUntil));
  FX.toast.g.visible = show;
  const sig = FX.rec ? 'r' + Math.floor(now() - FX.t0) : FX.msg;
  if (show && sig !== FX.msgSig) { FX.msgSig = sig; FX.toast.t.redraw(); }
  if (FX.rec && now() - FX.t0 > 60) recStop();                                     // one minute cap
  ctrls.forEach(o => { o.ray.material.color.setHex(FX.rec && o === FX.recBy ? 0xff6a4d : 0x9fd8ff); });
  // poll while the fixes page is open or something is still in progress
  const pending = FX.items.some(i => i.state === 'working' || i.state === 'building');
  if (FX.pass && (vr.menuPage === 'fixes' || pending) && now() - FX.last > 15) refresh(false);
  if (FX.confirm && now() > FX.confirm.until) { FX.confirm = null; if (menuP) menuP.t.redraw(); }
}
function fxSqueeze(o, down) {
  if (o === menuHost) return;           // the menu hand's grip is left free
  if (down) recStart(o); else recStop();
}
function fxSessionStart() { vr.menuPage = FX.preview ? 'fixes' : 'main'; refresh(true); }
window.__fxToast = () => FX.toast && FX.toast.t.tex.image.toDataURL();   // debugging aid
function fxSessionEnd() { recStop(); releaseMic(); }

/* ---------- 2D page: setup, record button, preview banner ---------- */
function fxBanner() {
  if (!FX.preview) return;
  let b = el('fx-banner');
  if (!b) {
    b = document.createElement('div'); b.id = 'fx-banner';
    b.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:20;background:#2d3b2f;color:#dff3e9;border:1px solid #3fc7a4;border-radius:8px;padding:8px 12px;font:600 13px/1.4 ' + FM + ';display:flex;gap:8px;align-items:center;pointer-events:auto';
    b.innerHTML = `<span>Preview of fix #${FX.preview}</span><button id="fxb-ship">Ship</button><button id="fxb-disc">Discard</button><button id="fxb-live">Back to live</button>`;
    document.body.appendChild(b);
    el('fxb-ship').onclick = () => { if (confirm('Ship fix #' + FX.preview + ' to the live site?')) decide('ship', FX.preview); };
    el('fxb-disc').onclick = () => { if (confirm('Discard fix #' + FX.preview + '?')) decide('discard', FX.preview); };
    el('fxb-live').onclick = () => { location.href = FX.live; };
  }
}
el('fx-setup').addEventListener('click', async () => {
  const p = prompt('Passphrase for Claude fixes (the VR_PASS you set on Netlify):', FX.pass || '');
  if (p === null) return;
  FX.pass = p.trim(); LS.set('prerare.pass', FX.pass);
  try { await api('status'); } catch (e) { say('Not working yet: ' + e.message + '. Check the Netlify setup.', 30); return; }
  try { await micStream(); releaseMic(); } catch (e) { say('Passphrase OK, but the microphone was blocked. Allow it and press the button again.', 30); return; }
  say('Claude fixes are ready. In VR: point, hold the right grip, talk, let go.', 30);
  el('fx-rec').hidden = false; refresh(true);
});
el('fx-rec').addEventListener('click', () => { if (FX.rec) recStop(); else recStart(null); });
if (FX.pass) { el('fx-rec').hidden = false; refresh(true); }
fxBanner();
