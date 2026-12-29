/* =====================================================================================
   WebXR for Meta Quest 3S (Meta Quest Browser).
   Comfort rule: the world never moves unless the viewer's body moves it.
   - The headset alone drives the viewpoint. No locomotion, no smooth or snap turning,
     no camera animation. The thumbsticks do nothing.
   - The clinic (`world`) is scaled and placed only at a mode change, and only while the
     view is fully black (150 ms fade out, instant change, 150 ms fade in).
   - The viewer keeps their facing direction: the world is placed around them.
   - Panels are fixed in the room, or carried on the left controller. Nothing is head-locked
     (the fade is a uniform black shell, so it shows no content).
   - The reference space is 'local-floor', and in step-inside mode the clinic floor is placed at y = 0.
   ===================================================================================== */
const XR = renderer.xr;
const Y = new T3.Vector3(0, 1, 0);
const SIZES = { L: 2.2, S: 1.2 };                       // tabletop length in metres
const MODEL = { x0: -72.5, x1: 51.5, z0: -18, z1: 18 }; // model footprint in scene units
const MCX = (MODEL.x0 + MODEL.x1) / 2, MLEN = MODEL.x1 - MODEL.x0, MDEP = MODEL.z1 - MODEL.z0;
const LIFE = 1.7;                                       // metres per unit when stepping inside (figures ≈ 1.7 m tall)
const FADE = 0.15;                                      // seconds, each way
const FB = '"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif';
const UI = { bg: '#1c262e', bg2: '#24313a', ink: '#d6dee3', muted: '#93a3ad', line: '#4b5c68', on: '#cfa93c', onInk: '#1a2228', hov: 0xffffff };
Object.assign(vr, {
  size: 'L', sizeChosen: false, tableH: 0.9, table: null, spot: -1, capOn: true,
  fade: 1, fadeDir: 0, fadeFn: null, hold: 0, head: new T3.Vector3(0, 1.6, 0), fwd: new T3.Vector3(0, 0, -1), hasPose: false,
  hz: 72, rates: [], q: 2, menuPage: 'main', late: 0, room: '', session: null, prevDark: false, prevTour: true, built: false
});
// spots stand clear of every walking path (main lane z = 4, side exits at x = stage + 2.75, cohort walk z < 5.5)
const SPOTS = [
  { name: 'Waiting hall', at: [-47, 14.6], look: [-53, 0], stop: 'haystack' },
  { name: 'Stage 1', at: [-18.6, 7.6], look: [-17, 3.6], stop: 'stage-1' },
  { name: 'Review room', at: [-8, 7.4], look: [-8, 0], stop: 'adjudicator' },
  { name: 'Stage 2', at: [-2.6, 7.6], look: [-1, 3.6], stop: 'stage-2' },
  { name: 'Stage 3', at: [6.4, 7.6], look: [8, 3.6], stop: 'stage-3' },
  { name: 'Lounge', at: [18.6, 8.2], look: [22.5, 3.4], stop: 'lesson' }
];
// part of the model each tour stop highlights: [x0, x1, z0, z1] in scene units
const REG = {
  haystack: [-69, -34, -13.6, 13.6], overview: [-23, 20.5, -2.6, 9.9], records: [-33, -24, -4, 5],
  'stage-1': [-19.4, -13.7, 1.9, 9.9], adjudicator: [-11.6, -4.4, -2.7, 2.7], calibration: [-6.2, 9.4, 1.4, 3.4],
  'stage-2': [-3.4, 2.6, 1.9, 9.9], 'stage-3': [5.6, 11.6, 1.9, 9.9], inspection: [12.8, 24, 0.4, 7.6],
  lesson: [19.4, 24.2, 1.6, 6.8], deployment: [25, 49.5, -1.9, 1.9]
};

/* ---------- static-geometry merge (fewer draw calls; runs once for desktop and VR alike) ---------- */
function mergeStatic() {
  const conts = [world, ...LANES.map(L => L.group)];
  world.updateMatrixWorld(true);
  const buckets = new Map();
  world.traverse(o => {
    if (!o.isMesh || !o.userData.st || o.isInstancedMesh || Array.isArray(o.material)) return;
    let p = o.parent, dyn = false;
    while (p && !conts.includes(p)) { if (p.userData.dyn) dyn = true; p = p.parent; }
    if (dyn || !p) return;
    const key = p.uuid + '|' + o.material.uuid + '|' + (+o.castShadow) + (+o.receiveShadow);
    if (!buckets.has(key)) buckets.set(key, { cont: p, mat: o.material, cast: o.castShadow, recv: o.receiveShadow, list: [] });
    buckets.get(key).list.push(o);
  });
  let removed = 0, added = 0;
  for (const b of buckets.values()) {
    if (b.list.length < 2) continue;
    const inv = b.cont.matrixWorld.clone().invert(), m4 = new T3.Matrix4();
    const geos = b.list.map(o => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld)); return g; });
    let n = 0; geos.forEach(g => { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let k = 0;
    geos.forEach(g => { const c = g.attributes.position.count; pos.set(g.attributes.position.array, k * 3); nor.set(g.attributes.normal.array, k * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, k * 2); k += c; g.dispose(); });
    const mg = new T3.BufferGeometry();
    mg.setAttribute('position', new T3.BufferAttribute(pos, 3)); mg.setAttribute('normal', new T3.BufferAttribute(nor, 3)); mg.setAttribute('uv', new T3.BufferAttribute(uv, 2));
    mg.computeBoundingSphere();
    const mm = new T3.Mesh(mg, b.mat); mm.castShadow = b.cast; mm.receiveShadow = b.recv; b.cont.add(mm); added++;
    b.list.forEach(o => { o.parent.remove(o); o.geometry.dispose(); removed++; });
  }
  return { removed, added };
}
const mergeInfo = mergeStatic();

/* ---------- things the mode switches touch ---------- */
const BASE = { fogNear: scene.fog.near, fogFar: scene.fog.far, near: camera.near, far: camera.far };
const basicMaps = [], pointLights = [], glassMeshes = [];
world.traverse(o => {
  if (o.isPointLight) { o.userData.d0 = o.distance; pointLights.push(o); }
  if (o.isMesh && o.material && o.material.isMeshBasicMaterial && o.material.map && !basicMaps.includes(o.material)) basicMaps.push(o.material);
  if (o.isMesh && o.material === mat.glass) glassMeshes.push(o);
});
const glassLo = new T3.MeshBasicMaterial({ color: 0x8fb4c6, transparent: true, opacity: 0.12, depthWrite: false });
const lo = { body: new T3.CylinderGeometry(0.1, 0.17, 0.46, 6, 1, true), head: new T3.IcosahedronGeometry(0.135, 0), halo: new T3.TorusGeometry(0.2, 0.035, 4, 10) };
const hi = { hallB: hall.cb.geometry, hallH: hall.ch.geometry, body: bodyI.geometry, head: headI.geometry, halo: haloI.geometry };

function updateBackground() {
  if (vr.on) {
    if (vr.ar) { scene.background = null; renderer.setClearColor(0x000000, 0); }
    else { scene.background = new T3.Color(DARK ? 0x0d1216 : 0x4d575e); renderer.setClearColor(0x000000, 1); }
  } else { scene.background = new T3.Color(DARK ? 0x12181c : 0xdfe9ee); renderer.setClearColor(0x000000, 1); }
  scene.fog.color.copy(scene.background || new T3.Color(0x0d1216));
}
function applyDark(on) {
  DARK = on; Object.assign(COL, on ? COL_DARK : COL_LIGHT);
  hemi.intensity = on ? 0.32 : 0.5; hemi.color.set(on ? 0xbfcad6 : 0xffffff); hemi.groundColor.set(on ? 0x2e2b25 : 0xcabfa8);
  sun.intensity = on ? 0.55 : 1.0;
  renderer.toneMappingExposure = on ? 0.86 : 0.92;
  basicMaps.forEach(m => m.color.setScalar(on ? 0.8 : 1));        // soften bright signage and the white van panels
  texes.forEach(t => t.redraw());
  updateBackground();
  document.documentElement.classList.toggle('dark', on);
  const b = el('dark'); if (b) { b.setAttribute('aria-pressed', on); b.textContent = on ? 'Light mode' : 'Dark mode'; }
}

/* ---------- VR-only objects (built on first entry) ---------- */
const room = new T3.Group(); room.visible = false; rootAdd(room);   // room space: metres, never moved
let plinth, roomFloor, hl, hlBars, heroBeam, fadeMesh, discs = [], capP, menuP, legendFace, statusP, ctrls = [];
const rc = new T3.Raycaster(), tmpV = new T3.Vector3(), tmpQ = new T3.Quaternion();

function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function drawBtns(g, P, list, fs) {
  P.buttons = list;
  list.forEach(b => {
    rr(g, b.x, b.y, b.w, b.h, 12);
    g.fillStyle = b.on ? UI.on : (b.id ? UI.bg2 : 'transparent'); g.fill();
    if (b.id) { g.strokeStyle = b.on ? UI.on : UI.line; g.lineWidth = 3; g.stroke(); }
    txt(g, b.label, b.x + b.w / 2, b.y + b.h / 2 + fs * 0.36, `600 ${fs}px ` + FM, b.on ? UI.onInk : UI.ink, 'center', b.w - 18);
  });
}
// text flow with bold runs and correct spacing around punctuation that follows a bold word
function flow(g, runs, x, y, maxW, fs, lh, color, draw, fam, wN, wB) {
  fam = fam || FB; wN = wN || 400; wB = wB || 600;
  const toks = []; let sp = false;
  runs.forEach(r => String(r.t).replace(/(\s+)|(\S+)/g, (m, ws, wd) => { if (ws) sp = true; else { toks.push({ w: wd, b: r.b, sp: sp && toks.length > 0 }); sp = false; } return m; }));
  let cx = 0; g.textAlign = 'left'; g.fillStyle = color;
  g.font = `${wN} ${fs}px ${fam}`; const spW = g.measureText(' ').width;
  for (const t of toks) {
    g.font = `${t.b ? wB : wN} ${fs}px ${fam}`; const w = g.measureText(t.w).width;
    let lead = t.sp ? spW : 0;
    if (cx > 0 && cx + lead + w > maxW) { cx = 0; y += lh; lead = 0; }
    if (draw) g.fillText(t.w, x + cx + lead, y);
    cx += lead + w;
  }
  return y + lh;
}
function parseBlocks(html) {
  const d = document.createElement('div'); d.innerHTML = html; const out = [];
  const runsOf = node => { const r = []; (function walk(n, b) { n.childNodes.forEach(c => { if (c.nodeType === 3) r.push({ t: c.textContent, b }); else if (c.nodeType === 1 && c.tagName !== 'BUTTON') walk(c, b || c.tagName === 'B'); }); })(node, false); return r; };
  const solo = n => { const sm = n.querySelector('small'), b = n.querySelector('b'); let rest = ''; n.childNodes.forEach(x => { if (x !== sm && x !== b) rest += x.textContent; }); return { k: 'solo', label: sm ? sm.textContent : '', v: b ? b.textContent : '', d: rest.trim() }; };
  d.childNodes.forEach(n => {
    if (n.nodeType === 3) { if (n.textContent.trim()) out.push({ k: 'p', runs: [{ t: n.textContent, b: false }] }); return; }
    if (n.nodeType !== 1) return;
    const c = n.classList;
    if (c.contains('swap')) return;
    if (c.contains('solo')) { out.push(solo(n)); return; }
    if (c.contains('duo')) { [...n.children].forEach(x => out.push(solo(x))); return; }
    if (n.tagName === 'UL') { n.querySelectorAll('li').forEach(li => out.push({ k: 'li', runs: runsOf(li) })); return; }
    out.push({ k: n.getAttribute('style') ? 'note' : 'p', runs: runsOf(n) });
  });
  return out;
}

/* A panel: one canvas texture on a plane; `back` adds a second face (same or another texture)
   so it can be read from behind. Buttons are rectangles in canvas pixels, hit-tested through the ray's uv. */
function makePanel(wPx, hPx, wM, draw, backDraw) {
  const P = { wPx, hPx, wM, hM: wM * hPx / wPx, buttons: [], backButtons: [] };
  P.t = canvasTex(wPx, hPx, (g, w, h) => draw(g, w, h, P));
  const geo = new T3.PlaneGeometry(P.wM, P.hM);
  const m = t => new T3.MeshBasicMaterial({ map: t.tex, toneMapped: false, fog: false });
  P.g = new T3.Group();
  P.front = new T3.Mesh(geo, m(P.t)); P.front.userData.panel = P; P.front.userData.side = 0; P.g.add(P.front);
  if (backDraw !== undefined) {
    const bt = backDraw ? canvasTex(wPx, hPx, (g, w, h) => backDraw(g, w, h, P)) : P.t;
    P.bt = bt;
    P.back = new T3.Mesh(geo, m(bt)); P.back.rotation.y = Math.PI; P.back.userData.panel = P; P.back.userData.side = backDraw ? 1 : 0; P.g.add(P.back);
  }
  return P;
}
function btnAt(P, side, uv) {
  const x = uv.x * P.wPx, y = (1 - uv.y) * P.hPx, list = side ? P.backButtons : P.buttons;
  return list.find(b => b.id && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null;
}

/* caption panel: replaces the HTML card, stop buttons and disease switch */
function drawCaption(g, w, h, P) {
  g.fillStyle = UI.bg; g.fillRect(0, 0, w, h);
  g.fillStyle = ACT.color; g.globalAlpha = 0.85; g.fillRect(0, 0, 16, h); g.globalAlpha = 1;
  const x = 64, maxW = w - 110, life = vr.mode === 'life';
  txt(g, (cap.step || '').toUpperCase() + '  ·  ' + (ACT.key === 'et' ? 'ESSENTIAL THROMBOCYTHEMIA' : 'HUNTINGTON DISEASE'), x, 70, '600 34px ' + FM, UI.on, 'left', maxW);
  let y = flow(g, [{ t: (cap.head || '').toUpperCase(), b: false }], x, 150, maxW, 70, 72, '#e6ebee', true, FD, 800, 800);
  const blocks = parseBlocks(cap.html || ''), limit = h - 175;
  const lay = (fs, draw) => {
    let yy = y + 6; const lh = fs * 1.32;
    for (const b of blocks) {
      if (b.k === 'p') yy = flow(g, b.runs, x, yy + fs * 0.2, maxW, fs, lh, UI.ink, draw) + fs * 0.25;
      else if (b.k === 'note') yy = flow(g, b.runs, x, yy + fs * 0.1, maxW, fs * 0.78, fs * 1.05, UI.muted, draw) + fs * 0.2;
      else if (b.k === 'li') { if (draw) txt(g, '•', x + 4, yy + fs * 0.1, `600 ${fs}px ` + FB, UI.on); yy = flow(g, b.runs, x + fs * 0.9, yy + fs * 0.1, maxW - fs * 0.9, fs * 0.94, fs * 1.24, UI.ink, draw) + fs * 0.1; }
      else if (b.k === 'solo') {
        yy += fs * 0.15; if (draw) { g.fillStyle = ACT.color; g.fillRect(x, yy - fs * 0.55, maxW, 5); }
        yy += fs * 0.35; if (draw) txt(g, b.label.toUpperCase(), x, yy, `600 ${Math.round(fs * 0.62)}px ` + FM, UI.muted);
        yy += fs * 1.55; if (draw) txt(g, b.v, x, yy, `800 ${Math.round(fs * 1.5)}px ` + FD, '#e6ebee', 'left', maxW);
        yy = flow(g, [{ t: b.d, b: false }], x, yy + fs * 1.0, maxW, fs * 0.92, fs * 1.22, UI.ink, draw);
      }
    }
    return yy;
  };
  let fs = 40; while (fs > 28 && lay(fs, false) > limit) fs -= 2;
  lay(fs, true);
  const other = ACT.key === 'et' ? 'HUNTINGTON' : 'ET', by = h - 140, bh = 104;
  const list = life
    ? [{ id: 'prev', label: '◀ PREV' }, { id: 'next', label: 'NEXT ▶' }, { id: 'swap', label: 'SWITCH TO ' + other }, { id: 'table', label: 'BACK TO TABLETOP', on: true }]
    : [{ id: 'prev', label: '◀ PREV' }, { id: 'next', label: 'NEXT ▶' }, { id: 'swap', label: 'SWITCH TO ' + other }];
  const gap = 18, bw = (w - x - 46 - gap * (list.length - 1)) / list.length;
  list.forEach((b, i) => Object.assign(b, { x: x + i * (bw + gap), y: by, w: bw, h: bh }));
  drawBtns(g, P, list, 34);
}

/* left-hand menu: front = controls, back = legend and button help */
function drawMenu(g, w, h, P) {
  if (vr.menuPage === 'fixes') return drawFixes(g, w, h, P);
  g.fillStyle = UI.bg; g.fillRect(0, 0, w, h);
  g.fillStyle = UI.on; g.fillRect(0, 0, w, 10);
  txt(g, 'PRERARE CLINIC · VR', 32, 74, '800 54px ' + FD, '#e6ebee');
  txt(g, 'Point with your other controller. Turn this hand over for the legend.', 32, 112, '400 22px ' + FM, UI.muted, 'left', w - 64);
  const list = [], X = 32, W = w - 64, gap = 14, bh = 72; let y = 140;
  const sec = s => { txt(g, s, X, y + 30, '600 24px ' + FM, UI.muted); y += 42; };
  const row = items => { const bw = (W - gap * (items.length - 1)) / items.length; items.forEach((b, i) => list.push(Object.assign(b, { x: X + i * (bw + gap), y, w: bw, h: bh }))); y += bh + gap; };
  sec('VIEW');
  row([{ id: 'table', label: 'TABLETOP', on: vr.mode === 'table' }]);
  sec('STEP INSIDE (LIFE-SIZE)');
  for (let r = 0; r < 3; r++) row([0, 1].map(c => { const i = r * 2 + c; return { id: 'spot' + i, label: (i + 1) + ' ' + SPOTS[i].name.toUpperCase(), on: vr.mode === 'life' && vr.spot === i }; }));
  sec('TABLE');
  row([{ id: 'sizeL', label: 'LARGE 2.2 M', on: vr.size === 'L' }, { id: 'sizeS', label: 'SMALL 1.2 M', on: vr.size === 'S' }]);
  row([{ id: 'hDown', label: '− LOWER' }, { id: null, label: 'HEIGHT ' + vr.tableH.toFixed(2) + ' M' }, { id: 'hUp', label: 'RAISE +' }]);
  row([{ id: 'recenter', label: 'PUT TABLE IN FRONT OF ME' }]);
  sec('DISEASE');
  row([{ id: 'et', label: 'ESS. THROMBOCYTHEMIA', on: ACT.key === 'et' }, { id: 'hd', label: 'HUNTINGTON', on: ACT.key === 'hd' }]);
  sec('DISPLAY');
  row([{ id: 'dark', label: DARK ? 'DARK: ON' : 'DARK: OFF', on: DARK }, { id: 'cap', label: vr.capOn ? 'CAPTION: ON' : 'CAPTION: OFF', on: vr.capOn }, { id: 'hz', label: vr.hz + ' HZ' }]);
  row([recBtn(), { id: 'fixes', label: 'CLAUDE FIXES' + fixBadge(), on: FX.items.some(i => i.state === 'ready') }, { id: 'exit', label: 'EXIT VR' }]);
  drawBtns(g, P, list, 27);
}
function drawLegend(g, w, h, P) {
  g.fillStyle = UI.bg; g.fillRect(0, 0, w, h);
  g.fillStyle = UI.on; g.fillRect(0, 0, w, 10);
  txt(g, 'LEGEND', 32, 74, '800 54px ' + FD, '#e6ebee');
  let y = 120; const X = 32, W = w - 64;
  const items = [['#3fc7a4', 'Teal figure with a ring: a patient who has the disease'], ['#8793a0', 'Plain figure: does not have it'], [ACT.key === 'hd' ? '#2f9bff' : '#ff7a1a', 'Flag: carries the disease label after Stage 1'], ['#d8ad1e', 'Yellow trim: language model in the loop'], ['#cfa93c', 'Yellow frame on the model: the part this stop is about']];
  for (const [c, s] of items) { g.fillStyle = c; rr(g, X, y + 8, 54, 22, 4); g.fill(); y = flow(g, [{ t: s, b: false }], X + 72, y + 30, W - 72, 30, 38, UI.ink, true) + 10; }
  y += 10; txt(g, 'ABOUT THE FIGURES', X, y + 20, '600 24px ' + FM, UI.muted); y += 54;
  y = flow(g, [{ t: 'A plain figure holding a flag is someone labelled with the disease who does not have it. The rooms see only the flag. Boards show the paper\'s figures; flow is illustrative, "n/r" is not reported, and patients the screen misses are not shown because the paper does not measure them.', b: false }], X, y, W, 27, 36, UI.ink, true) + 14;
  txt(g, 'BUTTONS', X, y + 20, '600 24px ' + FM, UI.muted); y += 54;
  ['Trigger: select what the ray points at', 'A: next stop  ·  X: previous stop', 'B or Y: back to the tabletop', 'Right grip (hold): talk to Claude about a fix while pointing at it', 'Thumbsticks do nothing. Walk and turn with your body.'].forEach(s => { y = flow(g, [{ t: s, b: false }], X, y, W, 27, 36, UI.ink, true) + 4; });
}
function drawStatus(g, w, h) {
  g.fillStyle = '#151d23'; g.fillRect(0, 0, w, h);
  txt(g, `${vr.hz} Hz · quality ${vr.q}/2 · late frames ${(vr.late * 100).toFixed(1)}% · ${vr.ar ? 'passthrough' : 'dark room'}${vr.room ? ' · ' + vr.room : ''}`, 24, 58, '600 24px ' + FM, UI.muted, 'left', w - 48);
}

function buildVR() {
  if (vr.built) return; vr.built = true;
  // table body under the model, from the real floor up to the model floor (scene units, inside `world`)
  plinth = new T3.Mesh(new T3.BoxGeometry(1, 1, 1), new T3.MeshStandardMaterial({ color: 0x2b333a, roughness: 0.85, metalness: 0 }));
  plinth.visible = false; world.add(plinth);
  // dark virtual room: a floor at real floor height so the ground is always visible
  const ft = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#161c21'; g.fillRect(0, 0, w, h); g.strokeStyle = '#26313a'; g.lineWidth = 4; g.strokeRect(0, 0, w, h); });
  ft.tex.wrapS = ft.tex.wrapT = T3.RepeatWrapping; ft.tex.repeat.set(12, 12);
  roomFloor = new T3.Mesh(new T3.CircleGeometry(6, 48), new T3.MeshBasicMaterial({ map: ft.tex, fog: false }));
  roomFloor.rotation.x = -Math.PI / 2; room.add(roomFloor);
  // highlight frame on the model
  hl = new T3.Group(); hl.visible = false; world.add(hl);
  const hm = new T3.MeshBasicMaterial({ color: 0xd9ac2f, fog: false, toneMapped: false });
  hlBars = [0, 1, 2, 3].map(() => { const m = new T3.Mesh(new T3.BoxGeometry(1, 1, 1), hm); hl.add(m); return m; });
  // beam over the followed patient (tabletop only)
  heroBeam = new T3.Mesh(new T3.CylinderGeometry(0.12, 0.12, 1, 8, 1, true), new T3.MeshBasicMaterial({ color: 0xf5c21c, transparent: true, opacity: 0.5, depthWrite: false, fog: false }));
  heroBeam.visible = false; world.add(heroBeam);
  // viewing-spot markers on the model: point at one and pull the trigger to step inside
  SPOTS.forEach((s, i) => {
    const t = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#1f3a36'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.strokeStyle = '#3fc7a4'; g.lineWidth = 9; g.stroke(); txt(g, String(i + 1), 64, 92, '800 78px ' + FD, '#d6f2ea', 'center'); });
    const d = new T3.Mesh(new T3.CircleGeometry(1.7, 32), new T3.MeshBasicMaterial({ map: t.tex, fog: false, toneMapped: false, color: 0xbbbbbb }));
    d.rotation.x = -Math.PI / 2; d.position.set(s.at[0], 0.35, s.at[1]); d.userData.spot = i; d.visible = false; world.add(d); discs.push(d);
  });
  // fade shell: uniform black sphere around the head, drawn last
  fadeMesh = new T3.Mesh(new T3.SphereGeometry(0.3, 16, 10), new T3.MeshBasicMaterial({ color: 0x000000, side: T3.BackSide, transparent: true, opacity: 1, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  fadeMesh.renderOrder = 1e6; fadeMesh.frustumCulled = false; room.add(fadeMesh);
  // panels
  capP = makePanel(1280, 1152, 0.95, drawCaption, null); room.add(capP.g);
  menuP = makePanel(768, 1290, 0.22, drawMenu, drawLegend);
  menuP.g.position.set(0.02, 0.2, 0.02); menuP.g.rotation.x = -0.6;
  statusP = makePanel(768, 96, 0.22, drawStatus); statusP.g.position.set(0, -menuP.hM / 2 - 0.02, 0.001); menuP.g.add(statusP.g);
  // controllers: a thin ray, a hit dot, a hover highlight and a simple body (no controller models in r128 core)
  const rayGeo = new T3.CylinderGeometry(0.0015, 0.0015, 1, 6, 1, true); rayGeo.rotateX(Math.PI / 2); rayGeo.translate(0, 0, -0.5);
  const rayMat = new T3.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.7, depthWrite: false, fog: false, toneMapped: false });
  const dotGeo = new T3.SphereGeometry(0.006, 10, 8), dotMat = new T3.MeshBasicMaterial({ color: 0xe8f4fa, fog: false, toneMapped: false });
  const bodyM = new T3.MeshStandardMaterial({ color: 0x39434b, roughness: 0.6 });
  ctrls = [0, 1].map(i => {
    const c = XR.getController(i), grip = XR.getControllerGrip(i); room.add(c); room.add(grip);
    const ray = new T3.Mesh(rayGeo, rayMat.clone()); ray.visible = false; c.add(ray);
    const dot = new T3.Mesh(dotGeo, dotMat); dot.visible = false; room.add(dot);
    const body = new T3.Mesh(new T3.BoxGeometry(0.035, 0.035, 0.12), bodyM); body.position.z = 0.02; grip.add(body);
    const hq = new T3.Mesh(new T3.PlaneGeometry(1, 1), new T3.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false, fog: false, toneMapped: false }));
    hq.visible = false; hq.renderOrder = 10;
    const o = { i, c, grip, ray, dot, body, hq, src: null, hover: null, prevBtn: [] };
    c.addEventListener('connected', e => { o.src = e.data; });
    c.addEventListener('disconnected', () => { o.src = null; o.hover = null; ray.visible = dot.visible = hq.visible = false; });
    c.addEventListener('select', () => onSelect(o));
    c.addEventListener('squeezestart', () => fxSqueeze(o, true));     // push-to-talk for Claude fixes
    c.addEventListener('squeezeend', () => fxSqueeze(o, false));
    return o;
  });
}

/* ---------- placement (only ever called while the view is black) ---------- */
function placeTableFromHead() {
  const s = SIZES[vr.size] / MLEN, f = vr.fwd;
  const d = 0.42 + MDEP * s / 2;                       // front edge ~0.42 m in front of the viewer
  vr.table = { x: vr.head.x + f.x * d, z: vr.head.z + f.z * d, yaw: Math.atan2(-f.x, -f.z) };
}
function setLights(scale) { pointLights.forEach(l => { l.distance = l.userData.d0 * scale; }); }
function applyMode() {
  const table = vr.mode === 'table';
  if (table) {
    const s = SIZES[vr.size] / MLEN, T = vr.table;
    world.scale.setScalar(s); world.rotation.set(0, T.yaw, 0);
    tmpV.set(MCX * s, 0, 0).applyAxisAngle(Y, T.yaw);
    world.position.set(T.x - tmpV.x, vr.tableH, T.z - tmpV.z);
    const ph = vr.tableH / s - 0.04;
    plinth.scale.set(MLEN, ph, MDEP); plinth.position.set(MCX, -ph / 2 - 0.04, 0);
    floor.scale.set(MLEN / 140, MDEP / 80, 1); floor.position.x = MCX; bw.scale.x = MLEN / 140; bw.position.x = MCX;
    scene.fog.near = 1e5; scene.fog.far = 2e5;            // no fog on the tabletop
    camera.near = 0.02; camera.far = 40;
    heroMark.scale.setScalar(2.5); setLights(s);
  } else {
    world.scale.setScalar(LIFE);
    floor.scale.set(1, 1, 1); floor.position.x = 0; bw.scale.x = 1; bw.position.x = 0;
    scene.fog.near = BASE.fogNear * LIFE; scene.fog.far = BASE.fogFar * LIFE;
    camera.near = 0.05; camera.far = 450;
    heroMark.scale.setScalar(1); setLights(LIFE);
  }
  camera.updateProjectionMatrix();
  plinth.visible = table; roomFloor.visible = table && !vr.ar;
  discs.forEach(d => { d.visible = table; });
  setHighlight(); placeCaption(); menuP.t.redraw(); capP.t.redraw();
}
function placeLife(i) {
  const sp = SPOTS[i], v = tmpV.set(sp.look[0] - sp.at[0], 0, sp.look[1] - sp.at[1]);
  const yaw = Math.atan2(vr.fwd.x, vr.fwd.z) - Math.atan2(v.x, v.z);   // spot's view direction = the viewer's current facing
  world.rotation.set(0, yaw, 0);
  const off = new T3.Vector3(sp.at[0] * LIFE, 0, sp.at[1] * LIFE).applyAxisAngle(Y, yaw);
  world.position.set(vr.head.x - off.x, 0, vr.head.z - off.z);       // the spot is under the viewer; the clinic floor is the real floor
}
function placeCaption() {
  if (!capP) return;
  capP.g.visible = vr.capOn;
  if (vr.mode === 'table') {
    if (!vr.table) return;
    const s = SIZES[vr.size] / MLEN, r = REG[STOPS[stop].id], half = capP.wM / 2 / s;
    let cx = r ? (r[0] + r[1]) / 2 : MCX; cx = Math.min(MODEL.x1 - half, Math.max(MODEL.x0 + half, cx));
    world.updateMatrixWorld(true);
    const p = world.localToWorld(new T3.Vector3(cx, 0, MODEL.z0 - 0.04 / s));
    capP.g.position.set(p.x, vr.tableH + 0.05 + capP.hM / 2, p.z);
    capP.g.rotation.set(-0.12, vr.table.yaw, 0, 'YXZ');               // stands behind the part, top tipped slightly away
    capP.g.scale.setScalar(1);
  } else if (vr.lifeCap) {
    capP.g.position.copy(vr.lifeCap.p); capP.g.rotation.set(0, vr.lifeCap.yaw, 0); capP.g.scale.setScalar(1.15);
  }
}
function setHighlight() {
  const r = REG[STOPS[stop].id]; hl.visible = vr.mode === 'table' && !!r; if (!r) return;
  const [x0, x1, z0, z1] = r, t = 0.45, hgt = 0.3, y = 0.18;
  hlBars[0].position.set((x0 + x1) / 2, y, z0); hlBars[0].scale.set(x1 - x0 + t, hgt, t);
  hlBars[1].position.set((x0 + x1) / 2, y, z1); hlBars[1].scale.set(x1 - x0 + t, hgt, t);
  hlBars[2].position.set(x0, y, (z0 + z1) / 2); hlBars[2].scale.set(t, hgt, z1 - z0);
  hlBars[3].position.set(x1, y, (z0 + z1) / 2); hlBars[3].scale.set(t, hgt, z1 - z0);
}

/* ---------- fades: out 150 ms, change while black, in 150 ms ---------- */
function swap(fn) { if (vr.fadeFn || vr.fadeDir === 1) return; vr.fadeFn = fn; vr.fadeDir = 1; }
function updateFade(dt) {
  if (vr.fadeDir === 1) {
    vr.fade = Math.min(1, vr.fade + dt / FADE);
    if (vr.fade >= 1) { const f = vr.fadeFn; vr.fadeFn = null; if (f) f(); vr.fadeDir = -1; vr.hold = 2; }
  } else if (vr.fadeDir === -1) {
    if (vr.hold > 0) vr.hold--; else { vr.fade = Math.max(0, vr.fade - dt / FADE); if (vr.fade <= 0) vr.fadeDir = 0; }
  }
  fadeMesh.material.opacity = vr.fade; fadeMesh.visible = vr.fade > 0.001;
}
function goTable() { swap(() => { vr.mode = 'table'; vr.spot = -1; applyMode(); }); }
function goLife(i) {
  swap(() => {
    vr.mode = 'life'; vr.spot = i;
    const si = STOPS.findIndex(s => s.id === SPOTS[i].stop); if (si >= 0 && si !== stop) go(si, true);
    applyMode(); placeLife(i);
    // caption: fixed in the room, 1.25 m away and 35° to the left of where the viewer faces on arrival
    const dir = vr.fwd.clone().applyAxisAngle(Y, 0.6), p = vr.head.clone().addScaledVector(dir, 1.25); p.y = 1.35;
    vr.lifeCap = { p, yaw: Math.atan2(vr.head.x - p.x, vr.head.z - p.z) };
    placeCaption();
  });
}

/* ---------- input ---------- */
function act(id) {
  if (!id) return;
  if (id === 'fixes' || id.startsWith('fx')) { fxAct(id); return; }
  if (id === 'prev') go(stop - 1, true);
  else if (id === 'next') go(stop + 1, true);
  else if (id === 'swap') setLane(ACT.key === 'et' ? 'hd' : 'et');
  else if (id === 'et' || id === 'hd') setLane(id);
  else if (id === 'table') { if (vr.mode !== 'table') goTable(); }
  else if (id.startsWith('spot')) goLife(+id.slice(4));
  else if (id === 'sizeL' || id === 'sizeS') { const s = id.slice(4); vr.sizeChosen = true; if (s !== vr.size) { if (vr.mode === 'table') swap(() => { vr.size = s; applyMode(); }); else { vr.size = s; menuP.t.redraw(); } } }
  else if (id === 'hUp' || id === 'hDown') { const h = Math.min(1.2, Math.max(0.6, vr.tableH + (id === 'hUp' ? 0.05 : -0.05))); if (h !== vr.tableH) { if (vr.mode === 'table') swap(() => { vr.tableH = h; applyMode(); }); else { vr.tableH = h; menuP.t.redraw(); } } }
  else if (id === 'recenter') swap(() => { placeTableFromHead(); vr.mode = 'table'; vr.spot = -1; applyMode(); });
  else if (id === 'dark') swap(() => { applyDark(!DARK); menuP.t.redraw(); });
  else if (id === 'cap') { vr.capOn = !vr.capOn; placeCaption(); menuP.t.redraw(); }
  else if (id === 'hz') setRate(vr.hz === 90 ? 72 : 90);
  else if (id === 'exit') { if (vr.session) vr.session.end(); }
}
function onSelect(o) {
  if (!o.hover || vr.fadeDir) return;
  if (o.hover.spot !== undefined) goLife(o.hover.spot); else act(o.hover.btn.id);
}
let menuHost = null;
function updateControllers() {
  // the menu rides on the left controller (or the only one connected)
  const host = ctrls.find(o => o.src && o.src.handedness === 'left') || ctrls.find(o => o.src) || null;
  if (host !== menuHost) { menuHost = host; if (host) host.grip.add(menuP.g); else room.remove(menuP.g); }
  menuP.g.visible = !!host;
  ctrls.forEach(o => o.grip.updateMatrixWorld(true));
  const targets = [];
  if (capP.g.visible) targets.push(capP.front, capP.back);
  if (vr.mode === 'table') targets.push(...discs);
  discs.forEach(d => d.material.color.setHex(0xbbbbbb));
  for (const o of ctrls) {
    o.body.visible = !!o.src && !vr.ar;
    if (!o.src || o.src.targetRayMode === 'gaze') { o.ray.visible = o.dot.visible = o.hq.visible = false; o.hover = null; continue; }
    o.c.updateMatrixWorld(true);
    rc.ray.origin.setFromMatrixPosition(o.c.matrixWorld); rc.ray.direction.set(0, 0, -1).transformDirection(o.c.matrixWorld);
    const list = (o === menuHost || !menuP.g.visible) ? targets : targets.concat([menuP.front, menuP.back]);
    const hits = rc.intersectObjects(list, false);
    let hover = null, dist = 1.0, point = null;
    for (const h of hits) {
      const ud = h.object.userData;
      if (ud.spot !== undefined) { hover = { spot: ud.spot }; h.object.material.color.setHex(0xffffff); }
      else if (ud.panel) { const b = btnAt(ud.panel, ud.side, h.uv); hover = b ? { btn: b, panel: ud.panel, face: h.object } : null; }
      dist = h.distance; point = h.point; break;                   // nearest surface stops the ray
    }
    o.hover = hover;
    o.ray.visible = true; o.ray.scale.set(1, 1, dist);
    o.dot.visible = !!point; if (point) o.dot.position.copy(point);
    if (hover && hover.btn) {
      const P = hover.panel, b = hover.btn;
      if (o.hq.parent !== hover.face) hover.face.add(o.hq);
      o.hq.position.set((b.x + b.w / 2) / P.wPx * P.wM - P.wM / 2, P.hM / 2 - (b.y + b.h / 2) / P.hPx * P.hM, 0.002);
      o.hq.scale.set(b.w / P.wPx * P.wM, b.h / P.hPx * P.hM, 1); o.hq.visible = true;
    } else o.hq.visible = false;
    // face buttons: A next, X previous, B or Y back to tabletop. Thumbsticks are ignored on purpose.
    const gp = o.src.gamepad; if (!gp) continue;
    const press = k => { const p = !!(gp.buttons[k] && gp.buttons[k].pressed), was = o.prevBtn[k]; o.prevBtn[k] = p; return p && !was; };
    const right = o.src.handedness === 'right';
    if (press(4)) { if (right) go(stop + 1, true); else go(stop - 1, true); }
    if (press(5)) { if (vr.mode !== 'table') goTable(); }
  }
}

/* ---------- frame-rate governor: drop 90→72 Hz first, then visual quality ---------- */
const gov = { last: 0, n: 0, late: 0, t: 0, cool: 2 };
function setQ(q) { vr.q = q; hall.ch.visible = q >= 2; pCap = q >= 2 ? MAXP : q === 1 ? 300 : 160; }
function setRate(hz) {
  const s = vr.session; if (!s || !s.updateTargetFrameRate) return;
  if (vr.rates.length && !vr.rates.includes(hz)) return;
  s.updateTargetFrameRate(hz).then(() => { vr.hz = hz; menuP.t.redraw(); }).catch(() => {});
}
function govern(dt, now) {
  const d = now - gov.last; gov.last = now;
  if (vr.fadeDir || vr.fade > 0) { gov.n = gov.late = 0; gov.t = 0; return; }   // fades and mode changes are allowed a hitch (screen is black)
  if (d > 0 && d < 250) { gov.n++; if (d > 1.45 * 1000 / vr.hz) gov.late++; }
  if ((gov.t += dt) < 2) return;
  vr.late = gov.late / Math.max(1, gov.n); gov.t = 0; gov.n = gov.late = 0; statusP.t.redraw();
  if (gov.cool > 0) { gov.cool--; return; }
  if (vr.late > 0.05) {
    if (vr.hz > 72 && (!vr.rates.length || vr.rates.includes(72))) setRate(72);
    else if (vr.q > 0) { setQ(vr.q - 1); statusP.t.redraw(); }
    gov.cool = 2;
  }
}

/* ---------- per-frame VR work (called from frame()) ---------- */
const hq4 = new T3.Quaternion();
function vrFrame(dt, now, xrFrame) {
  const pose = xrFrame.getViewerPose(XR.getReferenceSpace());
  if (pose) {
    const p = pose.transform.position, q = pose.transform.orientation;
    vr.head.set(p.x, p.y, p.z); hq4.set(q.x, q.y, q.z, q.w);
    tmpV.set(0, 0, -1).applyQuaternion(hq4); tmpV.y = 0;
    if (tmpV.lengthSq() > 0.01) vr.fwd.copy(tmpV.normalize());
    vr.hasPose = true;
  }
  if (!vr.table && vr.hasPose) { placeTableFromHead(); applyMode(); vr.fadeDir = -1; vr.hold = 2; }
  updateFade(dt);
  fadeMesh.position.copy(vr.head);
  updateControllers();
  // tabletop: a beam marks the followed patient (the view never follows)
  const fol = vr.mode === 'table' && STOPS[stop].follow && heroMark.visible;
  heroBeam.visible = fol;
  if (fol) { heroBeam.position.set(hero.x, 5.2, hero.z); heroBeam.scale.set(1, 7, 1); }
  fxFrame();
  govern(dt, now);
}

/* ---------- session start / end ---------- */
function setVRQuality(on) {
  hall.cb.geometry = on ? lo.body : hi.hallB; hall.ch.geometry = on ? lo.head : hi.hallH;
  bodyI.geometry = on ? lo.body : hi.body; headI.geometry = on ? lo.head : hi.head; haloI.geometry = on ? lo.halo : hi.halo;
  renderer.shadowMap.enabled = !on; sun.castShadow = !on;
  glassMeshes.forEach(m => { m.material = on ? glassLo : mat.glass; });
  scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
  if (on) setQ(2); else { hall.ch.visible = true; pCap = MAXP; }
}
function beforeXR(ar) {
  buildVR();
  Object.assign(vr, { on: true, ar, mode: 'table', spot: -1, table: null, hasPose: false, fade: 1, fadeDir: 0, fadeFn: null, lifeCap: null, late: 0, room: '' });
  vr.prevDark = DARK; vr.prevTour = touring; setTour(false);
  room.visible = true;
  setVRQuality(true);
  applyDark(true);                                       // dark is the VR default; toggle in the menu
  gov.cool = 2; gov.t = 0; gov.n = gov.late = 0;
}
function afterXR() {
  fxSessionEnd();
  vr.on = false; vr.session = null; room.visible = false;
  world.position.set(0, 0, 0); world.rotation.set(0, 0, 0); world.scale.setScalar(1);
  floor.scale.set(1, 1, 1); floor.position.x = 0; bw.scale.x = 1; bw.position.x = 0;
  plinth.visible = hl.visible = heroBeam.visible = false; discs.forEach(d => { d.visible = false; });
  scene.fog.near = BASE.fogNear; scene.fog.far = BASE.fogFar; camera.near = BASE.near; camera.far = BASE.far; camera.updateProjectionMatrix();
  heroMark.scale.setScalar(1); setLights(1);
  setVRQuality(false);
  applyDark(vr.prevDark); setTour(vr.prevTour);
  resize(); setXrButtons();
}
async function autoSize(s) {
  // if the Guardian boundary is small, start with the small table (unless the size was picked by hand)
  try {
    const b = await s.requestReferenceSpace('bounded-floor'), pts = b.boundsGeometry || [];
    if (pts.length < 3) return;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; pts.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
    const a = x1 - x0, c = z1 - z0; vr.room = `room ${Math.max(a, c).toFixed(1)}×${Math.min(a, c).toFixed(1)} m`;
    if (!vr.sizeChosen && (Math.min(a, c) < 1.9 || Math.max(a, c) < 3.3) && vr.size !== 'S') { if (vr.table) swap(() => { vr.size = 'S'; applyMode(); }); else vr.size = 'S'; }
    statusP.t.redraw();
  } catch (e) { /* no boundary available (common in passthrough): keep the current size */ }
}
async function enterXR(wantAR) {
  if (vr.starting || XR.isPresenting || !navigator.xr) return;
  vr.starting = true; xrNote('');
  const init = { requiredFeatures: ['local-floor'], optionalFeatures: ['bounded-floor'] };
  let s = null, ar = false;
  try { s = await navigator.xr.requestSession(wantAR ? 'immersive-ar' : 'immersive-vr', init); ar = wantAR; }
  catch (e) {
    if (wantAR) { try { s = await navigator.xr.requestSession('immersive-vr', init); xrNote('Passthrough was refused, so the dark room is used instead.'); } catch (e2) { xrNote('Could not start VR: ' + e2.message); } }
    else xrNote('Could not start VR: ' + e.message);
  }
  vr.starting = false; if (!s) return;
  beforeXR(ar); vr.session = s;
  XR.setFramebufferScaleFactor(1.0);
  try { await XR.setSession(s); } catch (e) { xrNote('Could not start VR: ' + e.message); try { s.end(); } catch (e2) { } return; }
  updateBackground();
  try { s.renderState.baseLayer.fixedFoveation = 1; } catch (e) { }                    // r128 has no foveation API; set it on the layer
  vr.rates = s.supportedFrameRates ? [...s.supportedFrameRates] : [];
  vr.hz = Math.round(s.frameRate || 72);
  if (!vr.rates.length || vr.rates.includes(90)) setRate(90);                          // 90 Hz if the headset allows; the governor drops to 72 if frames run late
  setCaption(cap.step, cap.head, cap.html); placeCaption();
  autoSize(s); fxSessionStart(); menuP.t.redraw();
}
const vrBtn = { ar: el('xr-ar'), vr: el('xr-vr'), note: el('xr-note') };
function xrNote(s) { if (vrBtn.note) vrBtn.note.textContent = s; }
function setXrButtons() {
  if (!navigator.xr) { xrNote(window.isSecureContext ? '' : 'VR needs this page served over HTTPS.'); return; }
  const q = m => navigator.xr.isSessionSupported(m).catch(() => false);
  Promise.all([q('immersive-ar'), q('immersive-vr')]).then(([a, v]) => { vrBtn.ar.hidden = !a; vrBtn.vr.hidden = !v; if (!a && !v) xrNote('To view in VR, open this page in the Meta Quest Browser.'); });
}
XR.addEventListener('sessionend', () => { if (vr.on) afterXR(); });
vrBtn.ar.addEventListener('click', () => enterXR(true));
vrBtn.vr.addEventListener('click', () => enterXR(false));
el('dark').addEventListener('click', () => applyDark(!DARK));
setXrButtons();
vrHooks.caption = () => { if (capP) capP.t.redraw(); };
vrHooks.stop = () => { if (!capP) return; if (vr.mode === 'table' && vr.table) { setHighlight(); placeCaption(); } };
vrHooks.lane = () => { if (menuP) { menuP.t.redraw(); menuP.bt.redraw(); } };
window.__prerare = { vr, mergeInfo, renderer, scene, world, stops: STOPS, act, goLife, goTable, get stop() { return stop; }, get ui() { return { capP, menuP, discs, ctrls, plinth }; } };   // for debugging in the Quest Browser console
