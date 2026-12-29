(() => {
if (!window.THREE) { document.getElementById('nogl').style.display = 'grid'; return; }
const T3 = THREE;
const FD = '"Big Shoulders Display","Arial Narrow",Impact,sans-serif';
const FM = '"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace';
const COL = { hazard: '#f5c21c', good: '#3fc7a4', bad: '#ef7358', hd: '#74c4ff', et: '#ffa86b', screen: '#08121a', ink: '#eef3f6', muted: '#9fb0bc', scan: '#04121c' };
/* dark mode: softer, mid-contrast palette (no pure white on pure black) */
let DARK = false;
const COL_LIGHT = Object.assign({}, COL), COL_DARK = Object.assign({}, COL, { screen: '#16212a', ink: '#d3dce2', muted: '#8d9ba5', scan: '#13202a', hazard: '#dcb02a' });
/* VR state (filled in by the WebXR section near the end) */
const vr = { on: false, ar: false, mode: 'table', q: 2 };

/* ---------- the two work orders: every board figure is from the paper ---------- */
const LANES = [
  { key: 'hd', z: 4, dir: 1, name: 'HUNTINGTON DISEASE', code: 'ICD-10 G10', color: COL.hd, marker: 'HTT CAG ≥ 36',
    pRec: 0.035, f1: 0.923, p2: [0.8, 0.5], p3: [0.8, 0.1], every: 2, t1: 0.6,
    boards: [{ v: '92.3%', s: 'G10 code cohort', s2: '26 adjudicated' }, { v: '76%', s: 'n = 21', s2: 'R@1 5%' }, { v: 'n/r', s: 'not reported', s2: 'HTT CAG ≥ 36' }],
    gate: ['n/r', 'Stage 3 fidelity not in draft'],
    why: { 1: ['HTT CAG ≥ 36 documented in chart'], 2: ['Consistent across years of follow-up'], 3: ['Partial or ambiguous evidence'], 4: ['Family history only; no chorea; dismissed', 'Negative genetic finding'] } },
  { key: 'et', z: 4, dir: 1, name: 'ESSENTIAL THROMBOCYTHEMIA', code: 'ICD-10 D47.3', color: COL.et, marker: 'JAK2 V617F+',
    pRec: 0.24, f1: 0.465, p2: [0.696, 0.547], p3: [0.6, 0.085], every: 8, t1: 0.4,
    boards: [{ v: '46.5%', s: 'n = 7,735', s2: 'code cohort alone: 25.0%' }, { v: '52.5%', s: 'n = 4,767', s2: 'R@1 3%' }, { v: '88.6%', s: 'n = 1,695', s2: 'JAK2 V617F+' }],
    gate: ['88.6%', 'just under the 90% gate'],
    why: { 1: ['Genetic confirmation, consistent record'], 2: ['Consistent over time, disease-specific therapy'], 3: ['Partial or ambiguous evidence'], 4: ['Myelofibrosis on biopsy; JAK2 V617F is shared', 'Reactive thrombocytosis, not ET', 'Polycythemia vera, not ET'] } }
];
LANES.forEach(L => { L.group = new THREE.Group(); });
let ACT = LANES[1];
function laneEach(fn) { LANES.forEach((L, i) => { CUR = L.group; fn(L, i); CUR = null; }); }
const SX = [-17, -1, 8], SNAME = ['STAGE 1 · STRUCTURED SCREEN', 'STAGE 2 · PHENOTYPE FILTER', 'STAGE 3 · MOLECULAR FILTER'];
const BELT0 = -22, BELT1 = 19.2, V = 2.2, PICK = -12.5;

/* ---------- renderer ---------- */
const stage = document.getElementById('stage');
let renderer;
// alpha: true so the XR layer can be transparent for passthrough (r128 copies these attributes into XRWebGLLayer)
try { renderer = new T3.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
catch (e) { document.getElementById('nogl').style.display = 'grid'; return; }
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputEncoding = T3.sRGBEncoding;
renderer.toneMapping = T3.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T3.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);
const scene = new T3.Scene();
scene.background = new T3.Color(0xdfe9ee); scene.fog = new T3.Fog(0xdfe9ee, 75, 170);
const camera = new T3.PerspectiveCamera(42, 1, 0.1, 300);

let simT = 0;
// Everything in the clinic lives in `world`. In VR only this group is scaled and placed, and only at mode changes.
const rootAdd = o => T3.Object3D.prototype.add.call(scene, o);
const world = new T3.Group(); rootAdd(world);
let CUR = null; const sceneAdd = world.add.bind(world);
scene.add = (...o) => { if (CUR) CUR.add(...o); else sceneAdd(...o); return scene; };
/* ---------- helpers ---------- */
const texes = [];
function canvasTex(w, h, drawFn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), t = new T3.CanvasTexture(c);
  t.encoding = T3.sRGBEncoding; t.anisotropy = 8;
  const o = { tex: t, redraw() { g.clearRect(0, 0, w, h); drawFn(g, w, h); t.needsUpdate = true; } };
  o.redraw(); texes.push(o); return o;
}
function txt(g, s, x, y, font, color, align, maxW) { g.font = font; g.fillStyle = color; g.textAlign = align || 'left'; g.fillText(s, x, y, maxW); }
const M = (color, o) => new T3.MeshStandardMaterial(Object.assign({ color, roughness: 0.6, metalness: 0.2 }, o || {}));
const mat = {
  steel: M(0xdfe5e8, { metalness: 0.05, roughness: 0.5 }), dark: M(0x24313a, { roughness: 0.7 }), mid: M(0x9aa8b0, { metalness: 0.2, roughness: 0.5 }),
  yellow: M(0xf2b90f, { roughness: 0.5 }), paper: M(0xf3ecd8, { roughness: 0.9 }), white: M(0xffffff, { roughness: 0.8 }),
  glass: new T3.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.16, roughness: 0.1, metalness: 0, depthWrite: false }),
  beam: new T3.MeshBasicMaterial({ color: 0xf5c21c }), teal: new T3.MeshBasicMaterial({ color: 0x3fc7a4 })
};
function box(w, h, d, m, x, y, z, parent, noShadow) {
  const o = new T3.Mesh(new T3.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.userData.st = 1;
  if (!noShadow) { o.castShadow = true; o.receiveShadow = true; } (parent || scene).add(o); return o;
}
function cyl(r, h, m, x, y, z, parent, seg) {
  const o = new T3.Mesh(new T3.CylinderGeometry(r, r, h, seg || 24), m); o.position.set(x, y, z); o.userData.st = 1;
  o.castShadow = true; o.receiveShadow = true; (parent || scene).add(o); return o;
}
function polyTube(pts, r, m, closed) {
  const path = new T3.CurvePath();
  for (let i = 0; i < pts.length - 1; i++) path.add(new T3.LineCurve3(pts[i], pts[i + 1]));
  const o = new T3.Mesh(new T3.TubeGeometry(path, pts.length * 14, r, 10, false), m); o.userData.st = 1; scene.add(o); return path;
}
const v3 = (x, y, z) => new T3.Vector3(x, y, z);

/* ---------- clinic atrium: open roof, low walls, daylight ---------- */
const BY = 0.03, PY = 0.06;
const floorTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = DARK ? '#4a4740' : '#d6cfc0'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) { const a = Math.random() * 0.05; g.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(90,70,40,${a})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  g.strokeStyle = DARK ? 'rgba(20,18,14,.35)' : 'rgba(120,105,85,.22)'; g.lineWidth = 3; g.strokeRect(0, 0, w, h);
});
floorTex.tex.wrapS = floorTex.tex.wrapT = T3.RepeatWrapping; floorTex.tex.repeat.set(56, 32);
const floor = new T3.Mesh(new T3.PlaneGeometry(140, 80), new T3.MeshStandardMaterial({ map: floorTex.tex, roughness: 0.75, metalness: 0 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const wallTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = DARK ? '#4b5751' : '#d3e0da'; g.fillRect(0, 0, w, h); g.fillStyle = DARK ? '#3d5560' : '#bfe0ee'; g.fillRect(34, 60, 188, 120); g.strokeStyle = DARK ? '#7d8c86' : '#ffffff'; g.lineWidth = 8; g.strokeRect(34, 60, 188, 120); g.beginPath(); g.moveTo(128, 60); g.lineTo(128, 180); g.stroke(); g.fillStyle = DARK ? '#414c47' : '#b9cbc3'; g.fillRect(0, 232, w, 24); });
wallTex.tex.wrapS = wallTex.tex.wrapT = T3.RepeatWrapping; wallTex.tex.repeat.set(24, 1);
const hallWall = new T3.MeshStandardMaterial({ map: wallTex.tex, roughness: 0.85 });
const bw = new T3.Mesh(new T3.PlaneGeometry(140, 6), hallWall); bw.position.set(0, 3, -16); bw.receiveShadow = true; scene.add(bw);
LANES.forEach(L => sceneAdd(L.group));
const lw = new T3.Mesh(new T3.PlaneGeometry(80, 6), hallWall); lw.position.set(-70, 3, 0); lw.rotation.y = Math.PI / 2; scene.add(lw);
const hemi = new T3.HemisphereLight(0xffffff, 0xcabfa8, 0.5); scene.add(hemi);
const sun = new T3.DirectionalLight(0xfff4e2, 1.0); sun.position.set(8, 30, 20); sun.castShadow = true;
world.add(sun.target); // keep the light direction fixed relative to the model when the world group is moved
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -38, right: 50, top: 16, bottom: -16, near: 5, far: 80 }); sun.shadow.bias = -0.0006;
scene.add(sun);
const hazTex = { tex: null };
function hazMat() { return mat.yellow; }
function paint(w, d, x, z, color) { const o = new T3.Mesh(new T3.PlaneGeometry(w, d), new T3.MeshStandardMaterial({ color, roughness: 0.8 })); o.rotation.x = -Math.PI / 2; o.position.set(x, 0.012, z); o.receiveShadow = true; o.userData.st = 1; scene.add(o); return o; }
const wood = M(0xc9a57a, { roughness: 0.7, metalness: 0 }), wallM = M(0xe6e0d2, { roughness: 0.85, metalness: 0 }), leaf = M(0x3f8a52, { roughness: 0.9, metalness: 0 }), pot = M(0xb98566, { roughness: 0.9, metalness: 0 });
function planter(x, z) { cyl(0.42, 0.6, pot, x, 0.3, z, null, 14); const b = new T3.Mesh(new T3.SphereGeometry(0.75, 12, 10), leaf); b.position.set(x, 1.15, z); b.scale.y = 1.15; b.castShadow = true; b.userData.st = 1; scene.add(b); }
function xmasTree(x, z) {
  cyl(0.42, 0.6, pot, x, 0.3, z, null, 14);
  const fir = M(0x1f6b38, { roughness: 0.9, metalness: 0 }), gold = M(0xf5c21c, { roughness: 0.4, metalness: 0, emissive: 0x6b4f00 }), red = M(0xd8402f, { roughness: 0.5, metalness: 0 });
  [[0.8, 0.9, 0.95], [0.62, 0.8, 1.55], [0.42, 0.7, 2.1]].forEach(([r, h, y]) => { const c = new T3.Mesh(new T3.ConeGeometry(r, h, 12), fir); c.position.set(x, y, z); c.castShadow = true; c.userData.st = 1; scene.add(c); });
  const star = new T3.Mesh(new T3.OctahedronGeometry(0.17), gold); star.position.set(x, 2.55, z); star.userData.st = 1; scene.add(star);
  [[0.5, 1.0, 0.5], [-0.4, 1.2, 0.4], [0.1, 1.55, 0.5], [-0.35, 1.7, -0.25], [0.3, 2.0, 0.25]].forEach(([dx, y, dz], i) => { const o = new T3.Mesh(new T3.SphereGeometry(0.07, 8, 6), i % 2 ? gold : red); o.position.set(x + dx, y, z + dz); o.userData.st = 1; scene.add(o); });
}
for (const x of [-20, 4.5, 12.5, 18]) planter(x, 0.2);
xmasTree(-3.5, 0.2);
for (const x of [-24, -10, -4, 5, 14, 24]) { planter(x, 10.2); planter(x + 2, -10.4); }
for (const z of [-13.6, 13.6]) for (const x of [-66, -54, -42]) planter(x, z);
laneEach(L => {
  const t = canvasTex(1024, 128, (g, w, h) => { const dk = L.key === 'hd' ? (DARK ? '#6fb0e0' : '#1f7fd1') : (DARK ? '#e0965c' : '#d9661a'); txt(g, L.name + '  ·  ' + L.code, 12, 96, '800 96px ' + FD, dk, 'left', w - 24); });
  const o = new T3.Mesh(new T3.PlaneGeometry(14, 1.75), new T3.MeshBasicMaterial({ map: t.tex, transparent: true, opacity: 0.95 }));
  o.rotation.x = -Math.PI / 2; o.position.set(12.5, 0.02, L.dir > 0 ? L.z + 3.9 : L.z - 3.7); scene.add(o);
});

/* ---------- records rotunda (the EHR) ---------- */
(() => {
  const g = new T3.Group(); g.position.set(-28.5, 0, 0); scene.add(g);
  const shell = M(0xf2f4f3, { roughness: 0.5, metalness: 0.05 }), band = M(0x1c8a70, { roughness: 0.5 });
  cyl(3.4, 6, shell, 0, 3, 0, g, 40);
  for (const y of [1.0, 5.4]) { const r = new T3.Mesh(new T3.TorusGeometry(3.44, 0.1, 8, 48), band); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); }
  const t = canvasTex(768, 512, (c, w, h) => {
    c.fillStyle = COL.screen; c.fillRect(0, 0, w, h); c.strokeStyle = '#3fc7a4'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8);
    txt(c, 'MAYO CLINIC EHR', w / 2, 110, '800 96px ' + FD, COL.ink, 'center', w - 40);
    txt(c, '3.3 MILLION PATIENTS', w / 2, 215, '800 78px ' + FD, COL.hazard, 'center', w - 40);
    txt(c, '~360M clinical documents', w / 2, 290, '600 36px ' + FM, COL.ink, 'center');
    txt(c, '~15 structured tables', w / 2, 345, '600 36px ' + FM, COL.ink, 'center');
    txt(c, 'Jan 2021 – Mar 2026 · de-identified', w / 2, 425, '400 32px ' + FM, COL.muted, 'center');
  });
  const sgn = new T3.Mesh(new T3.PlaneGeometry(5.4, 3.6), new T3.MeshBasicMaterial({ map: t.tex })); sgn.position.set(1.2, 4.6, 3.9); sgn.rotation.y = 0.28; g.add(sgn);
  box(5.6, 3.8, 0.12, mat.dark, 1.2, 4.6, 3.82, g).rotation.y = 0.28;
  const cm = M(0xdfeaf0, { roughness: 0.4, metalness: 0.05 });
  laneEach(L => {
    const curve = new T3.CatmullRomCurve3([v3(-26, 0.25, L.z * 0.45), v3(-24.2, 0.25, L.z * 0.8), v3(-22.3, 0.25, L.z)]);
    const m = new T3.Mesh(new T3.TubeGeometry(curve, 20, 1.0, 14, false), cm); m.castShadow = true; scene.add(m);
  });
})();

/* ---------- care pathways (people walk; nothing is conveyed) ---------- */
const beltTex = canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#f7f3ea'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(60,80,90,.13)'; g.lineWidth = 5; for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x + 8, 14); g.lineTo(x + 24, h / 2); g.lineTo(x + 8, h - 14); g.stroke(); } });
beltTex.tex.wrapS = beltTex.tex.wrapT = T3.RepeatWrapping; beltTex.tex.repeat.set(26, 1);
const beltM = new T3.MeshStandardMaterial({ map: beltTex.tex, roughness: 0.9 });
laneEach(L => {
  const len = BELT1 - BELT0, cx = (BELT0 + BELT1) / 2;
  box(len, 0.04, 1.5, [wallM, wallM, beltM, wallM, wallM, wallM], cx, 0.0, L.z).castShadow = false;
  const railM = M(new T3.Color(L.key === 'hd' ? 0x2f9bff : 0xff7a1a), { roughness: 0.6, metalness: 0 });
  for (const dz of [-0.79, 0.79]) box(len, 0.05, 0.08, railM, cx, 0.0, L.z + dz).castShadow = false;
});

/* ---------- the three rooms on each pathway ---------- */
const anim = [], screens = [];
LANES.forEach(L => { L.scan = [null, { t: 0, ok: true }, { t: 0, ok: true }]; });
const lamps = { hd: [], et: [] };
function board(L, i, x) {
  const b = L.boards[i];
  const t = canvasTex(512, 288, (g, w, h) => {
    g.fillStyle = COL.screen; g.fillRect(0, 0, w, h); g.fillStyle = L.color; g.fillRect(0, 0, w, 10);
    txt(g, SNAME[i], w / 2, 52, '800 34px ' + FD, COL.ink, 'center', w - 30);
    const num = parseFloat(b.v);
    txt(g, b.v, w / 2, 168, '800 124px ' + FD, isNaN(num) ? COL.muted : (num >= 90 ? COL.good : COL.hazard), 'center');
    txt(g, isNaN(num) ? '' : 'COHORT FIDELITY', w / 2, 200, '600 20px ' + FM, COL.muted, 'center');
    txt(g, b.s, w / 2, 236, '600 26px ' + FM, COL.ink, 'center', w - 24);
    txt(g, b.s2, w / 2, 270, '400 23px ' + FM, COL.muted, 'center', w - 24);
  });
  const by = L.dir < 0 ? 7.7 : 5.4; const g = new T3.Group(); g.position.set(x, by, L.z - 1.7); scene.add(g);
  box(3.7, 2.15, 0.14, mat.dark, 0, 0, -0.08, g);
  const p = new T3.Mesh(new T3.PlaneGeometry(3.5, 1.97), new T3.MeshBasicMaterial({ map: t.tex })); g.add(p);
  g.rotation.x = -0.2;
  for (const dx of [-1.5, 1.5]) cyl(0.06, by - 3.4, mat.mid, x + dx, 2.4 + (by - 3.4) / 2, L.z - 1.78, null, 8);
}
function drawScan(c, w, h, L, m) {
  const st = L.scan[m], on = st.t > 0, t = simT, hd = L.key === 'hd';
  c.fillStyle = COL.scan; c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(120,200,255,.10)'; c.lineWidth = 1; c.beginPath(); for (let x = 0; x < w; x += 24) { c.moveTo(x, 0); c.lineTo(x, h); } for (let y = 0; y < h; y += 24) { c.moveTo(0, y); c.lineTo(w, y); } c.stroke();
  const res = on ? (st.ok ? COL.good : COL.bad) : '#9fe3ff';
  if (m === 1) {
    // X-ray style body scan
    const cx = 92, glow = on ? res : '#bfeaff';
    c.strokeStyle = glow; c.fillStyle = 'rgba(150,215,255,.13)'; c.lineWidth = 4; c.shadowColor = glow; c.shadowBlur = vr.on ? 0 : 14;
    c.beginPath(); c.arc(cx, 52, 26, 0, 7); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(cx - 24, 86); c.lineTo(cx + 24, 86); c.lineTo(cx + 44, 208); c.lineTo(cx - 44, 208); c.closePath(); c.fill(); c.stroke();
    c.lineWidth = 2; c.beginPath(); c.moveTo(cx, 88); c.lineTo(cx, 200); for (let y = 104; y < 170; y += 16) { c.moveTo(cx - 20 - (y - 104) * 0.12, y); c.quadraticCurveTo(cx, y - 9, cx + 20 + (y - 104) * 0.12, y); } c.stroke();
    c.shadowBlur = 0; c.strokeStyle = COL.hazard; c.fillStyle = COL.hazard; c.lineWidth = 3;
    if (hd) { for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(cx + sx * (50 + k * 9), 130 + Math.sin(t * 9 + k) * 5, 12, sx > 0 ? -0.9 : Math.PI - 0.9, sx > 0 ? 0.9 : Math.PI + 0.9); c.stroke(); } }
    else { for (let k = 0; k < 16; k++) { c.beginPath(); c.arc(cx + Math.sin(k * 2.4 + t) * 19, 135 + Math.cos(k * 1.7 + t * 0.7) * 26, 3, 0, 7); c.fill(); } }
    const sy = 20 + ((t * 90) % 190); c.fillStyle = 'rgba(245,194,28,.75)'; c.fillRect(30, sy, 124, 3);
    txt(c, 'PHENOTYPE SCAN', 178, 40, '800 30px ' + FD, COL.ink);
    txt(c, 'finding, e.g.', 178, 70, '400 17px ' + FM, COL.muted);
    txt(c, hd ? 'CHOREA' : 'THROMBOCYTOSIS', 178, 100, '800 30px ' + FD, COL.hazard, 'left', 240);
    ['STRONG', 'WEAK', 'NEG'].forEach((k, r) => { txt(c, k, 178, 130 + r * 20, '600 15px ' + FM, COL.muted); c.fillStyle = r === 2 ? COL.bad : COL.good; c.fillRect(250, 119 + r * 20, 40 + 100 * Math.abs(Math.sin(t * (1.3 + r) + r + L.z)), 10); });
    c.fillStyle = on ? res : '#12303f'; c.fillRect(178, 184, 240, 36);
    txt(c, on ? (st.ok ? 'PHENOTYPE MATCH' : 'NO MATCH') : 'SCANNING', 298, 211, '800 26px ' + FD, on ? '#06141c' : '#6fa5bd', 'center');
  } else {
    // 2D double helix that freezes on a match
    const ph = on && st.ok ? st.ph || 0 : t * 3; if (!(on && st.ok)) st.ph = ph;
    c.lineWidth = 2; c.strokeStyle = 'rgba(159,227,255,.5)'; c.beginPath(); for (let x = 20; x < w - 16; x += 22) { const a = x * 0.045 + ph; c.moveTo(x, 78 + Math.sin(a) * 34); c.lineTo(x, 78 - Math.sin(a) * 34); } c.stroke();
    for (const sgn of [1, -1]) { c.strokeStyle = sgn > 0 ? res : (on ? res : COL.hazard); c.lineWidth = 5; c.shadowColor = c.strokeStyle; c.shadowBlur = vr.on ? 0 : 12; c.beginPath(); for (let x = 16; x <= w - 16; x += 4) { const y = 78 + sgn * Math.sin(x * 0.045 + ph) * 34; x === 16 ? c.moveTo(x, y) : c.lineTo(x, y); } c.stroke(); }
    c.shadowBlur = 0;
    txt(c, 'MOLECULAR SCAN', 20, 34, '800 28px ' + FD, COL.ink);
    txt(c, 'marker', 20, 152, '400 17px ' + FM, COL.muted);
    txt(c, L.marker, 20, 208, '800 44px ' + FD, COL.hazard, 'left', 200);
    c.fillStyle = on ? res : '#12303f'; c.fillRect(232, 166, 184, 50);
    txt(c, on ? (st.ok ? 'LOCKED' : 'NO FINDING') : 'SEARCHING', 324, 201, '800 28px ' + FD, on ? '#06141c' : '#6fa5bd', 'center');
  }
}
function machine(L, i) {
  const x = SX[i], llm = i > 0, g = new T3.Group(); g.position.set(x, 0, L.z); scene.add(g);
  paint(4.1, 3.5, x, L.z, [0xa9d6c0, 0xa9c9ea, 0xcbb5e6][i]);
  box(4.1, 2.45, 0.14, wallM, 0, 1.225, -1.7, g);
  if (llm) box(4.14, 0.16, 0.2, mat.yellow, 0, 2.5, -1.7, g);
  for (const dx of [-1.98, 1.98]) { for (const dz of [-0.95, 0.95]) box(0.12, 1.95, 0.12, mat.mid, dx, 0.975, dz, g); box(0.12, 0.1, 2.02, mat.mid, dx, 1.98, 0, g); box(0.1, 1.0, 0.7, wallM, dx, 0.5, -1.32, g); }
  if (i === 0) {
    // records desk: codes, names and aliases are checked here, no language model
    box(1.7, 0.85, 0.6, wood, -0.9, 0.425, -1.15, g); box(0.55, 0.42, 0.06, mat.dark, -0.9, 1.12, -1.2, g);
    const sg = canvasTex(432, 232, (c, w, h) => { c.fillStyle = COL.scan; c.fillRect(0, 0, w, h); txt(c, 'RECORDS CHECK', 20, 44, '800 34px ' + FD, COL.ink); ['ICD-10 code', 'disease name', 'alias'].forEach((k, r) => { c.fillStyle = COL.good; c.fillRect(22, 74 + r * 44, 22, 22); txt(c, k, 58, 94 + r * 44, '600 26px ' + FM, COL.ink); }); txt(c, 'one match = flag', 20, 216, '400 20px ' + FM, COL.muted); });
    box(2.86, 1.6, 0.06, mat.dark, 0.45, 1.5, -1.62, g, true);
    const sp = new T3.Mesh(new T3.PlaneGeometry(2.7, 1.45), new T3.MeshBasicMaterial({ map: sg.tex })); sp.position.set(0.45, 1.5, -1.58); g.add(sp);
  } else {
    const sx = i === 2 ? -0.55 : 0;
    const sc = canvasTex(432, 232, (c, w, h) => drawScan(c, w, h, L, i));
    box(2.86, 1.6, 0.06, mat.dark, sx, 1.5, -1.62, g, true);
    const sp = new T3.Mesh(new T3.PlaneGeometry(2.7, 1.45), new T3.MeshBasicMaterial({ map: sc.tex })); sp.position.set(sx, 1.5, -1.58); g.add(sp);
    sc.L = L; screens.push(sc);
    box(0.7, 0.36, 0.44, mat.yellow, 0, 2.78, -1.7, g);
  }
  if (i === 1) {
    // imaging ring the patient walks through
    const ring = new T3.Mesh(new T3.TorusGeometry(1.12, 0.14, 12, 40), M(0x5f7f99, { roughness: 0.4, metalness: 0.2 })); ring.position.set(0, 1.12, 0); ring.rotation.y = Math.PI / 2; ring.castShadow = true; g.add(ring);
    const glow = new T3.Mesh(new T3.TorusGeometry(0.98, 0.035, 8, 40), new T3.MeshBasicMaterial({ color: 0x9fe3ff })); glow.position.set(0, 1.12, 0); glow.rotation.y = Math.PI / 2; g.add(glow);
    for (const dz of [-1.12, 1.12]) box(0.6, 0.24, 0.36, mat.steel, 0, 0.12, dz, g);
    anim.push(t => { const st = L.scan[1], on = st.t > 0; glow.material.color.set(on ? (st.ok ? 0x3fc7a4 : 0xef7358) : 0x9fe3ff); glow.scale.setScalar(1 + Math.sin(t * 4) * 0.03); });
  }
  if (i === 2) {
    // double helix that spins, then locks and flashes on a molecular match
    cyl(0.42, 0.5, mat.steel, 1.3, 0.25, -1.0, g, 20);
    const hm = new T3.MeshBasicMaterial({ color: 0x3fc7a4 }), hx = new T3.Group(); hx.position.set(1.3, 0.62, -1.0); g.add(hx);
    const sg = new T3.SphereGeometry(0.075, 10, 8), rg = new T3.BoxGeometry(0.6, 0.03, 0.03);
    for (let k = 0; k < 15; k++) { const a = k * 0.5, y = k * 0.13; for (const sgn of [1, -1]) { const b = new T3.Mesh(sg, hm); b.position.set(Math.cos(a) * 0.3 * sgn, y, Math.sin(a) * 0.3 * sgn); hx.add(b); } const r = new T3.Mesh(rg, hm); r.position.y = y; r.rotation.y = -a; hx.add(r); }
    let ang = 0, lastT = 0;
    anim.push(t => { const d = t - lastT; lastT = t; const st = L.scan[2], on = st.t > 0;
      if (!(on && st.ok)) ang += d * 2.2; hx.rotation.y = ang;
      hm.color.set(on ? (st.ok ? (Math.sin(t * 40) > 0 ? 0xffffff : 0x3fc7a4) : 0xef7358) : 0x1c8a70); hx.scale.setScalar(on && st.ok ? 1.5 : 1.3); });
  }
  const lm = new T3.MeshBasicMaterial({ color: 0xb8c4c9 }); const lamp = new T3.Mesh(new T3.SphereGeometry(0.17, 16, 12), lm); lamp.position.set(1.98, 2.2, 0); g.add(lamp);
  lamps[L.key][i] = { m: lm, t: 0 };
  // side path back to routine care
  paint(1.3, 4.0, x + 2.75, L.z + L.dir * 3.15, 0xdad3c4);
  const ez = L.dir * 5.2;
  for (const dx of [-0.8, 0.8]) box(0.12, 1.9, 0.12, mat.mid, 2.75 + dx, 0.95, ez, g);
  box(2.1, 0.62, 0.14, mat.dark, 2.75, 2.2, ez, g);
  const lbl = canvasTex(320, 96, (c, w, h) => { c.fillStyle = '#161d23'; c.fillRect(0, 0, w, h); txt(c, ['NO MATCHING RECORD', 'PHENOTYPE DOES NOT FIT', 'NO MOLECULAR SUPPORT'][i], w / 2, 38, '600 24px ' + FM, COL.ink, 'center', w - 12); txt(c, 'back to routine care', w / 2, 74, '400 22px ' + FM, COL.good, 'center', w - 12); });
  const lp = new T3.Mesh(new T3.PlaneGeometry(2.0, 0.6), new T3.MeshBasicMaterial({ map: lbl.tex })); lp.position.set(2.75, 2.2, ez + 0.08); g.add(lp);
  board(L, i, x);
}
laneEach(L => { for (let i = 0; i < 3; i++) machine(L, i); });

/* ---------- inspection gates + crates ---------- */
laneEach(L => {
  const x = 14.5;
  for (const dz of [-1.1, 1.1]) box(0.25, 3.2, 0.25, mat.steel, x, 1.6, L.z + dz);
  box(0.3, 0.3, 2.5, mat.steel, x, 3.2, L.z);
  const ring = new T3.Mesh(new T3.TorusGeometry(1.0, 0.05, 8, 32), mat.teal); ring.position.set(x, 1.1, L.z); ring.rotation.y = Math.PI / 2; scene.add(ring);
  anim.push(t => { ring.scale.setScalar(1 + Math.sin(t * 3 + L.z) * 0.06); });
  const t = canvasTex(512, 288, (g, w, h) => {
    g.fillStyle = COL.screen; g.fillRect(0, 0, w, h); g.fillStyle = L.color; g.fillRect(0, 0, w, 10);
    txt(g, 'FINAL INSPECTION', w / 2, 50, '800 34px ' + FD, COL.ink, 'center');
    txt(g, 'COHORT FIDELITY', 24, 96, '600 21px ' + FM, COL.muted);
    const num = parseFloat(L.gate[0]);
    g.fillStyle = '#1c2a33'; g.fillRect(24, 108, w - 48, 30);
    if (!isNaN(num)) { g.fillStyle = num >= 90 ? COL.good : COL.hazard; g.fillRect(24, 108, (w - 48) * num / 100, 30); }
    g.fillStyle = COL.bad; g.fillRect(24 + (w - 48) * 0.9 - 2, 100, 4, 46);
    txt(g, '90% GATE', 24 + (w - 48) * 0.9, 96, '600 17px ' + FM, COL.bad, 'center');
    txt(g, L.gate[0], 24, 196, '800 56px ' + FD, isNaN(num) ? COL.muted : COL.ink);
    txt(g, L.gate[1], w - 24, 190, '400 21px ' + FM, COL.ink, 'right', w - 230);
    txt(g, 'DEEPRARE R@1', 24, 240, '600 21px ' + FM, COL.muted);
    txt(g, 'Stage 2: ' + L.boards[1].s2.replace('R@1 ', '') + '   Stage 3: n/r', 24, 270, '400 21px ' + FM, COL.ink, 'left', w - 48);
  });
  const by = L.dir < 0 ? 7.7 : 5.4; const g = new T3.Group(); g.position.set(x, by, L.z - 1.15); g.rotation.x = -0.2; scene.add(g);
  box(3.7, 2.15, 0.14, mat.dark, 0, 0, -0.08, g);
  g.add(new T3.Mesh(new T3.PlaneGeometry(3.5, 1.97), new T3.MeshBasicMaterial({ map: t.tex })));
  for (const dx of [-1.5, 1.5]) cyl(0.06, by - 1.0, mat.mid, x + dx, (by - 1.0) / 2, L.z - 1.2, null, 8);
  // lounge rug where the refined cohort gathers
  box(3.7, 0.06, 3.5, M(L.key === 'hd' ? 0xcfe3f5 : 0xf8dcc4, { roughness: 0.95, metalness: 0 }), 21.75, 0.02, L.z).castShadow = false;
  const ct = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#161d23'; c.fillRect(0, 0, w, h); txt(c, 'REFINED COHORT', w / 2, 44, '800 34px ' + FD, L.color, 'center', w - 10); });
  const cp = new T3.Mesh(new T3.PlaneGeometry(2.4, 0.6), new T3.MeshBasicMaterial({ map: ct.tex })); cp.rotation.x = -Math.PI / 2; cp.position.set(21.75, 0.02, L.z + 2.3); scene.add(cp);
  L.cohort = []; L.cohortN = 0;
});

/* ---------- adjudicator booth + monitor ---------- */
const logs = { hd: [], et: [] };
const monitor = canvasTex(1280, 560, (g, w, h) => {
  g.fillStyle = COL.screen; g.fillRect(0, 0, w, h);
  g.fillStyle = COL.hazard; g.fillRect(0, 0, w, 12);
  txt(g, "ADJUDICATOR'S LOG", 28, 74, '800 62px ' + FD, COL.ink);
  txt(g, 'Gemini 2.5 Flash · full chart, newest note first · up to 100 pages · ≈ $0.01 per patient', 28, 110, '400 23px ' + FM, COL.muted, 'left', w - 56);
  { const L = ACT, x = 28, cw = w - 56;
    g.fillStyle = L.color; g.fillRect(x, 132, cw, 5);
    txt(g, L.name, x, 176, '800 38px ' + FD, L.color, 'left', cw);
    txt(g, L.key === 'et' ? 'D47.3 code cohort: 25.0% consistent (64 read)' : 'G10 code cohort: 92.3% consistent (26 read)', x + 620, 176, '600 22px ' + FM, COL.ink, 'left', cw - 620);
    logs[L.key].forEach((e, r) => {
      const y = 240 + r * 76; g.globalAlpha = 1 - r * 0.2;
      g.fillStyle = e.tier <= 2 ? COL.good : COL.bad; g.fillRect(x, y - 36, 130, 52);
      txt(g, 'TIER ' + e.tier, x + 65, y, '800 38px ' + FD, '#0b141b', 'center');
      txt(g, e.why, x + 150, y - 8, '600 27px ' + FM, COL.ink, 'left', cw - 160);
      txt(g, e.tier <= 2 ? 'counts as consistent' : 'not consistent', x + 150, y + 20, '400 21px ' + FM, COL.muted, 'left', cw - 160);
      g.globalAlpha = 1;
    });
  }
});
(() => {
  const g = new T3.Group(); g.position.set(-8, 0, 0); scene.add(g);
  box(6.4, 0.25, 4.6, mat.steel, 0, 3.3, 0, g);
  box(6.44, 0.16, 0.1, hazMat(16, 1), 0, 3.3, 2.32, g);
  for (const dx of [-2.9, 2.9]) for (const dz of [-2, 2]) box(0.25, 3.2, 0.25, mat.mid, dx, 1.6, dz, g);
  for (const dz of [-2.25, 2.25]) { box(6.4, 0.06, 0.06, mat.yellow, 0, 4.4, dz, g); for (let dx = -3.1; dx <= 3.1; dx += 1.55) box(0.06, 1.0, 0.06, mat.yellow, dx, 3.9, dz, g); }
  box(4.6, 2.2, 3.2, mat.glass, 0, 4.55, 0, g, true);
  box(4.9, 0.18, 3.5, mat.steel, 0, 5.75, 0, g);
  box(4.9, 0.14, 3.5, hazMat(12, 8), 0, 5.6, 0, g);
  for (const dx of [-2.3, 2.3]) for (const dz of [-1.6, 1.6]) box(0.12, 2.3, 0.12, mat.dark, dx, 4.55, dz, g);
  // reading desks and the reader
  for (const dz of [-1, 1]) box(1.1, 0.1, 0.8, mat.mid, 0, 3.72, dz, g);
  cyl(0.12, 1.2, mat.dark, 0, 4.0, 0, g, 12);
  const eye = new T3.Mesh(new T3.SphereGeometry(0.32, 24, 16), new T3.MeshBasicMaterial({ color: 0xf5c21c })); eye.position.set(0, 4.75, 0); g.add(eye);
  const glow = new T3.PointLight(0xf5c21c, 0.9, 7, 2); glow.position.set(0, 4.7, 0); g.add(glow);
  anim.push(t => { const s = 1 + Math.sin(t * 4) * 0.08; eye.scale.setScalar(s); glow.intensity = 0.7 + Math.sin(t * 4) * 0.25; });
  // big monitor
  const mg = new T3.Group(); mg.position.set(0, 8.1, 0.4); mg.rotation.x = -0.14; g.add(mg);
  box(9.5, 4.3, 0.2, mat.dark, 0, 0, -0.12, mg);
  mg.add(new T3.Mesh(new T3.PlaneGeometry(9.2, 4.025), new T3.MeshBasicMaterial({ map: monitor.tex })));
  for (const dx of [-3.4, 3.4]) box(0.16, 0.6, 0.16, mat.mid, dx, 6.05, 0.2, g);
})();
// sample tubes
laneEach(L => {
  const zb = L.z - L.dir * 1.25; L.tube = new T3.CatmullRomCurve3([v3(PICK, 1.0, zb), v3(PICK, 3.0, zb), v3(PICK + 0.9, 4.7, L.z * 0.72), v3(-10.2, 4.75, L.z * 0.42), v3(-8, 3.85, L.dir)]);
  scene.add(new T3.Mesh(new T3.TubeGeometry(L.tube, 48, 0.36, 12, false), mat.glass));
  for (const u of [0.03, 0.35, 0.7]) { const p = L.tube.getPoint(u), tg = L.tube.getTangent(u); const r = new T3.Mesh(new T3.TorusGeometry(0.38, 0.04, 8, 20), mat.mid); r.position.copy(p); r.lookAt(p.clone().add(tg)); scene.add(r); }
  box(0.9, 1.0, 0.9, mat.steel, PICK, 0.5, zb); box(0.94, 0.12, 0.94, mat.yellow, PICK, 1.06, zb);
});
// calibration pipes
const pipeM = new T3.MeshStandardMaterial({ color: 0xf5c21c, emissive: 0x7a5e00, transparent: true, opacity: 0.55, roughness: 0.3 });
laneEach(L => {
  const zp = L.z - 1.7;
  const a = v3(-5.6, 4.35, L.dir * 1.2), b = v3(-4.2, 4.35, zp);
  L.paths = [
    polyTube([a, b, v3(SX[1], 4.35, zp), v3(SX[1], 2.96, zp)], 0.11, pipeM),
    polyTube([v3(SX[1], 4.35, zp), v3(SX[2], 4.35, zp), v3(SX[2], 2.96, zp)], 0.11, pipeM)
  ];
  const full = new T3.CurvePath(); [[a, b], [b, v3(SX[2], 4.35, zp)], [v3(SX[2], 4.35, zp), v3(SX[2], 2.96, zp)]].forEach(p => full.add(new T3.LineCurve3(p[0], p[1])));
  L.paths[1] = full;
  for (const sx of [SX[1], SX[2]]) { const gr = new T3.Mesh(new T3.TorusGeometry(0.3, 0.09, 6, 8), mat.yellow); gr.position.set(sx, 4.35, zp); scene.add(gr); anim.push(t => { gr.rotation.z = t * 2; }); }
});

let setNeedles = () => {};
const hall = {};
/* ---------- staging yard: the haystack ---------- */
const CL = ['#8793a0', '#b3a189', '#9689a3', '#879c8c', '#a48f86', '#7f8fa8'], SK = ['#f0d2b4', '#d9ab82', '#b98359', '#8a5c3e', '#f5dcc6'];
(() => {
  const N = 4000, COLS = 80, ROWS = 50, S = 1.2;
  const cb = new T3.InstancedMesh(new T3.CylinderGeometry(0.1, 0.17, 0.46, 8), M(0xffffff, { roughness: 0.5, metalness: 0.05 }), N);
  const ch = new T3.InstancedMesh(new T3.SphereGeometry(0.135, 8, 6), M(0xffffff, { roughness: 0.55, metalness: 0 }), N);
  const d = new T3.Object3D(), col = new T3.Color(), needles = [23 + 31 * COLS, 61 + 12 * COLS], ng = new T3.Group(); scene.add(ng);
  for (let k = 0; k < N; k++) {
    const x = -68.3 + (k % COLS) * 0.42 + (Math.random() - 0.5) * 0.16, z = -12.2 + Math.floor(k / COLS) * 0.5 + (Math.random() - 0.5) * 0.18, isN = needles.includes(k);
    d.position.set(x, 0.23 * S, z); d.scale.setScalar(S); d.rotation.set(0, 0, 0); d.updateMatrix(); cb.setMatrixAt(k, d.matrix); cb.setColorAt(k, isN ? col.set('#2fd3ab') : col.set(CL[k * 7 % CL.length]).multiplyScalar(0.62));
    d.position.y = 0.57 * S; d.updateMatrix(); ch.setMatrixAt(k, d.matrix); ch.setColorAt(k, isN ? col.set('#2fd3ab') : col.set(SK[(k * 13 + (k >> 3)) % SK.length]).multiplyScalar(0.66));
    if (isN) {
      const bm = new T3.MeshBasicMaterial({ color: 0x3fc7a4, transparent: true, opacity: 0.35, depthWrite: false });
      const beam = new T3.Mesh(new T3.CylinderGeometry(0.3, 0.3, 14, 12, 1, true), bm); beam.position.set(x, 7, z); ng.add(beam);
      const ring = new T3.Mesh(new T3.TorusGeometry(0.9, 0.09, 8, 28), mat.teal); ring.rotation.x = Math.PI / 2; ring.position.set(x, 1.0, z); ng.add(ring);
      anim.push(t => { bm.opacity = 0.55 + 0.25 * Math.sin(t * 3 + x); ring.scale.setScalar(1 + 0.25 * Math.sin(t * 3 + x)); });
    }
  }
  cb.frustumCulled = ch.frustumCulled = false; scene.add(cb, ch); hall.cb = cb; hall.ch = ch;
  setNeedles = on => {
    ng.visible = on;
    needles.forEach(k => { cb.setColorAt(k, on ? col.set('#2fd3ab') : col.set(CL[k * 7 % CL.length]).multiplyScalar(0.62)); ch.setColorAt(k, on ? col.set('#2fd3ab') : col.set(SK[(k * 13 + (k >> 3)) % SK.length]).multiplyScalar(0.66)); });
    cb.instanceColor.needsUpdate = ch.instanceColor.needsUpdate = true;
  };
  paint(34.6, 25.6, -51.7, 0, 0xcfe0da);
  for (const dz of [-12.9, 12.9]) { const o = new T3.Mesh(new T3.PlaneGeometry(34.8, 0.3), hazMat(60, 1)); o.rotation.x = -Math.PI / 2; o.position.set(-51.7, 0.02, dz); scene.add(o); }
  const t = canvasTex(2048, 128, (g, w, h) => { txt(g, 'WAITING HALL  ·  4,000 PATIENTS  ·  0.12% OF 3.3 MILLION', 12, 98, '800 100px ' + FD, DARK ? '#8fb0c4' : '#2c4558', 'left', w - 24); });
  const o = new T3.Mesh(new T3.PlaneGeometry(30, 1.9), new T3.MeshBasicMaterial({ map: t.tex, transparent: true, opacity: 0.92 })); o.rotation.x = -Math.PI / 2; o.position.set(-51.7, 0.02, 14.6); scene.add(o);
  // feeder belt from the yard into the EHR
  box(3.6, 0.04, 1.5, [wallM, wallM, beltM, wallM, wallM, wallM], -33.5, 0.0, 0).castShadow = false;
  box(0.5, 2.2, 2.2, mat.dark, -31.9, 1.3, 0);
})();
const feeders = [0, 1, 2, 3, 4].map(i => ({ x: 0, y: 0.03, z: 0, st: 0, tag: false, good: false, c: i, h: i, ph: i, s: 1.4 }));

/* ---------- deployment dock: five shuttles, one per use ---------- */
const USES = [['CLINICAL TRIAL', 'RECRUITMENT', '$3B–$12B', 'TAM'], ['GENETIC MECHANISM', 'DISCOVERY', '$400M+', 'PER MECHANISM'], ['BIOMARKER DISCOVERY', '& VALIDATION', '$15B–$20B', 'TAM'], ['REAL-WORLD EVIDENCE', '& NATURAL HISTORY', '$3B–$3.5B', 'TAM'], ['COHORT CURATION', 'AS A SERVICE', '$2B–$3B', 'TAM']];
const vans = USES.map((u, k) => {
  const g = new T3.Group(), x0 = 27.5 + k * 4.7; g.position.set(x0, 0, 0); g.userData.dyn = true; scene.add(g);
  const wm = M(0xffffff, { roughness: 0.35, metalness: 0.05 });
  box(3.0, 1.75, 1.8, wm, -0.35, 1.3, 0, g); box(0.95, 1.15, 1.8, wm, 1.6, 1.0, 0, g);
  box(0.06, 0.6, 1.5, M(0x0c1a24, { roughness: 0.1, metalness: 0.6 }), 2.08, 1.3, 0, g, true);
  box(0.5, 0.55, 1.82, M(0x0c1a24, { roughness: 0.1, metalness: 0.6 }), 1.62, 1.62, 0, g, true).rotation.z = 0;
  box(4.1, 0.12, 1.84, M(0x1c8a70, { roughness: 0.5 }), 0.1, 0.5, 0, g, true);
  for (const dx of [-1.2, 1.45]) for (const dz of [-0.86, 0.86]) { const w = cyl(0.36, 0.22, mat.dark, dx, 0.36, dz, g, 18); w.rotation.x = Math.PI / 2; }
  const blink = new T3.MeshBasicMaterial({ color: 0x4a3a08 }); box(0.3, 0.1, 0.5, blink, -0.3, 2.22, 0, g, true);
  const t = canvasTex(640, 300, (c, w, h) => {
    c.fillStyle = '#f4f6f7'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1c8a70'; c.beginPath(); c.arc(92, 150, 70, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.fillRect(74, 100, 36, 100); c.fillRect(42, 132, 100, 36);
    txt(c, u[0], 186, 136, '800 62px ' + FD, '#17222b', 'left', w - 200); txt(c, u[1], 186, 200, '800 62px ' + FD, '#1c8a70', 'left', w - 200);
    txt(c, 'PRERARE COHORT SHUTTLE ' + (k + 1), 186, 248, '600 22px ' + FM, '#53616c', 'left', w - 200);
  });
  for (const sgn of [1, -1]) { const p = new T3.Mesh(new T3.PlaneGeometry(2.9, 1.36), new T3.MeshBasicMaterial({ map: t.tex })); p.position.set(-0.35, 1.42, sgn * 0.91); if (sgn < 0) p.rotation.y = Math.PI; g.add(p); }
  const tm = canvasTex(512, 200, (c, w, h) => {
    c.fillStyle = '#0b141b'; c.fillRect(0, 0, w, h); c.fillStyle = '#3fc7a4'; c.fillRect(0, 0, w, 10);
    txt(c, u[2], w / 2, 118, '800 112px ' + FD, '#ffffff', 'center', w - 30);
    txt(c, u[3], w / 2, 172, '600 34px ' + FM, '#3fc7a4', 'center', w - 30);
  });
  const tp = new T3.Mesh(new T3.PlaneGeometry(3.3, 1.29), new T3.MeshBasicMaterial({ map: tm.tex })); tp.position.set(-0.1, 3.75, 0); tp.rotation.x = -0.12; g.add(tp);
  box(3.44, 1.43, 0.08, mat.dark, -0.1, 3.75, -0.07, g, true).rotation.x = -0.12;
  cyl(0.04, 0.95, mat.mid, -0.1, 2.65, -0.05, g, 8);
  paint(4.3, 2.6, x0, 0, 0xd3dbde);
  return { g, x0, off: 0, state: 0, n: 0, res: 0, v: 0, blink };
});
(() => {
  const t = canvasTex(1024, 128, (g, w, h) => { txt(g, 'DEPARTURES', 12, 98, '800 100px ' + FD, DARK ? '#5cbfa3' : '#1c8a70', 'left', w - 24); });
  const o = new T3.Mesh(new T3.PlaneGeometry(11, 1.4), new T3.MeshBasicMaterial({ map: t.tex, transparent: true, opacity: 0.92 })); o.rotation.x = -Math.PI / 2; o.position.set(37, 0.02, 3.4); scene.add(o);
})();
let dispT = 0, dispLane = 0;

/* ---------- moving parts: people, sampled charts, pulses ---------- */
const MAXP = 520, SLOTS = 25;
const bodyI = new T3.InstancedMesh(new T3.CylinderGeometry(0.1, 0.17, 0.46, 14), M(0xffffff, { roughness: 0.45, metalness: 0.05 }), MAXP);
const headI = new T3.InstancedMesh(new T3.SphereGeometry(0.135, 16, 12), M(0xffffff, { roughness: 0.5, metalness: 0 }), MAXP);
const tagI = new T3.InstancedMesh(new T3.BoxGeometry(0.3, 0.2, 0.035), new T3.MeshBasicMaterial({ color: 0xffffff }), MAXP);
const poleI = new T3.InstancedMesh(new T3.BoxGeometry(0.03, 0.34, 0.03), mat.dark, MAXP);
const haloI = new T3.InstancedMesh(new T3.TorusGeometry(0.2, 0.035, 8, 20), new T3.MeshBasicMaterial({ color: 0x3fc7a4 }), MAXP);
[bodyI, headI, tagI, poleI, haloI].forEach(m => { m.frustumCulled = false; scene.add(m); });
bodyI.castShadow = headI.castShadow = true;
const cXray = new T3.Color(0xd8f4ff), cGood = new T3.Color(0x2fd3ab), CLOTH = ['#8793a0', '#b3a189', '#9689a3', '#879c8c', '#a48f86', '#7f8fa8'].map(c => new T3.Color(c)), SKIN = ['#f0d2b4', '#d9ab82', '#b98359', '#8a5c3e', '#f5dcc6'].map(c => new T3.Color(c));
const dummy = new T3.Object3D();
const samplePool = [], pulsePool = [];
for (let i = 0; i < 8; i++) {
  const g = new T3.Group(); const b = new T3.Mesh(new T3.BoxGeometry(0.66, 0.1, 0.5), mat.paper); const band = new T3.Mesh(new T3.BoxGeometry(0.66, 0.05, 0.2), new T3.MeshBasicMaterial()); band.position.set(0, 0.07, 0.15); g.add(b, band); g.visible = false; scene.add(g); samplePool.push({ g, band, free: true });
}
for (let i = 0; i < 24; i++) { const m = new T3.Mesh(new T3.SphereGeometry(0.16, 12, 10), new T3.MeshBasicMaterial()); m.visible = false; scene.add(m); pulsePool.push({ m, free: true }); }

let samples = [], pulses = [], quiet = false, monDirty = false, pCap = MAXP;
LANES.forEach(L => { L.items = []; L.spawn = 0; L.count = 0; L.lc = new T3.Color(L.key === 'hd' ? 0x2f9bff : 0xff7a1a); });
function reject(it, m) { it.st = 1; it.ex = SX[m] + 2.75; }
const crossed = (a, b, x) => a < x && b >= x;
function flash(L, i, ok) { lamps[L.key][i].t = 0.35; lamps[L.key][i].ok = ok; }
let hero = null, heroPhase = '', heroDoneT = 0;
const heroMark = new T3.Mesh(new T3.OctahedronGeometry(0.28), new T3.MeshBasicMaterial({ color: 0xf5c21c })); heroMark.visible = false; scene.add(heroMark);
function spawnHero(L) {
  if (hero) hero.hero = false;
  hero = person(L); Object.assign(hero, { hero: true, will: true, good: true, st: 5, x: -35.2, y: BY, z: 0, t: 0, L, done: false });
  L.items.push(hero); heroPhase = ''; heroDoneT = 0;
}
function person(L) {
  const will = Math.random() < L.pRec;
  return { x: BELT0 + 0.3, y: BY, z: L.z, st: 0, tag: false, will, good: will && Math.random() < L.f1, c: Math.floor(Math.random() * CLOTH.length), h: Math.floor(Math.random() * SKIN.length), ph: Math.random() * 6, s: 1.4 };
}

function update(dt) {
  simT += dt;
  for (const L of (quiet ? LANES : [ACT])) {
    L.spawn -= dt; if (L.spawn <= 0) { L.spawn += 0.27; L.items.push(person(L)); }
    for (let i = L.items.length - 1; i >= 0; i--) {
      const it = L.items[i];
      if (it.st === 0) {
        const px = it.x; it.x += V * dt;
        if (!it.tag) {
          if (crossed(px, it.x, SX[0] + 1.75)) { if (it.will) { it.tag = true; flash(L, 0, true); } else reject(it, 0); }
        } else {
          if (crossed(px, it.x, PICK) && (it.hero || ++L.count % L.every === 0)) samples.push({ L, ph: 0, t: 0, good: it.good, slot: null, hero: it.hero });
          for (let m = 1; m <= 2; m++) if (crossed(px, it.x, SX[m] + 1.75)) {
            const ok = it.hero || Math.random() < (m === 1 ? L.p2 : L.p3)[it.good ? 0 : 1]; flash(L, m, ok); L.scan[m].t = 0.9; L.scan[m].ok = ok; if (!ok) reject(it, m);
          }
          if (it.st === 0 && it.x >= BELT1) { it.st = 2; it.t = 0; const n = L.cohortN++ % SLOTS; it.slot = n; it.tx = 20.5 + (n % 5) * 0.62; it.tz = L.z - 1.25 + Math.floor(n / 5) * 0.62; }
        }
      } else if (it.st === 1) {
        // step off the line, down the ramp and out through the doorway
        it.x += (it.ex - it.x) * Math.min(1, dt * 5); it.z += L.dir * 2.4 * dt;
        const d = Math.abs(it.z - L.z); it.y = BY * (1 - Math.min(1, Math.max(0, (d - 0.75) / 1.45)));
        if (d > 4.9) it.s = 1.4 * Math.max(0, 1 - (d - 4.9) / 0.7);
        if (d > 5.6) L.items.splice(i, 1);
      } else if (it.st === 5) {
        // the followed patient walks from the waiting hall through the records rotunda
        it.t += dt;
        if (it.t < 2.2) it.x = -35.2 + it.t * 1.5; else if (it.t < 3.4) it.s = 0; else { it.s = 1.4; it.st = 0; it.x = BELT0 + 0.3; it.z = L.z; }
      } else if (it.st === 4) {
        it.t += dt; const u = Math.min(1, it.t / it.dur);
        it.x = it.fx + (it.van.x0 + 0.5 - it.fx) * Math.min(1, u / 0.88); it.z = it.fz + (L.dir * 1.5 - it.fz) * Math.min(1, u / 0.88); it.y = PY * Math.max(0, 1 - u / 0.12);
        if (u > 0.88) { const k = (u - 0.88) / 0.12; it.z = L.dir * (1.5 - 0.8 * k); it.s = 1.4 * (1 - k); }
        if (u >= 1) { it.van.n++; if (it.hero) { it.van.n = 5; it.done = true; } L.items.splice(i, 1); }
      } else {
        it.t += dt; const u = Math.min(1, it.t / 1.4), e = u * u * (3 - 2 * u);
        it.x = BELT1 + (it.tx - BELT1) * e; it.z = L.z + (it.tz - L.z) * e; it.y = BY + (PY - BY) * Math.min(1, u / 0.45);
        if (u >= 1) { L.cohort[it.slot] = it; it.st = 3; L.items.splice(i, 1); }
      }
    }
  }
  for (const L of LANES) { for (let m = 1; m <= 2; m++) if (L.scan[m].t > 0) L.scan[m].t -= dt; }
  // deployment: cohort members walk from the platform to the next shuttle
  if (hero && hero.hero && hero.st === 3) {
    const van = vans.find(v => v.state === 0), L = hero.L;
    if (van) { if (L.cohort[hero.slot] === hero) L.cohort[hero.slot] = null; hero.st = 4; hero.t = 0; hero.fx = hero.x; hero.fz = hero.z; hero.van = van; van.res = 5; hero.dur = Math.hypot(van.x0 + 0.5 - hero.x, L.dir * 1.5 - hero.z) / 3.2; L.items.push(hero); }
  }
  dispT -= dt;
  if (dispT <= 0) {
    dispT = 1.2; const L = quiet ? LANES[dispLane ^= 1] : ACT, idx = []; L.cohort.forEach((c, k) => { if (c) idx.push(k); });
    const van = vans.filter(v => v.state === 0 && v.res < 5).sort((a, b) => b.res - a.res)[0];
    if (van && idx.length > (L.key === 'hd' ? 6 : 12)) {
      const k = idx[Math.floor(Math.random() * idx.length)], it = L.cohort[k]; L.cohort[k] = null;
      it.st = 4; it.t = 0; it.fx = it.x; it.fz = it.z; it.van = van; van.res++;
      it.dur = Math.hypot(van.x0 + 0.5 - it.x, L.dir * 1.5 - it.z) / 3.2; L.items.push(it);
    }
  }
  for (const v of vans) {
    if (v.state === 0 && v.n >= 5) { v.state = 1; v.v = 0; }
    else if (v.state === 1) { v.v += 7 * dt; if (vr.on) v.v = Math.min(v.v, 6); v.off += v.v * dt; if (v.off > 40) { v.state = 2; v.n = 0; v.res = 0; } }
    else if (v.state === 2) { v.off -= Math.max(1.2, v.off * 1.3) * dt; if (v.off <= 0) { v.off = 0; v.state = 0; } }
    v.g.position.x = v.x0 + v.off; v.g.visible = !(vr.on && vr.mode === 'table' && v.off > 4); v.blink.color.set(v.state !== 0 && Math.sin(simT * 10) > 0 ? 0xf5c21c : 0x4a3a08);
  }
  const DUR = [1.5, 1.5, 0.5];
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]; s.t += dt;
    if (s.t >= DUR[s.ph]) {
      s.t = 0; s.ph++;
      if (s.ph === 2) {
        const L = s.L, tier = s.hero ? 1 : s.good ? (Math.random() < L.t1 ? 1 : 2) : (Math.random() < 0.6 ? 4 : 3), pool = L.why[tier];
        logs[L.key].unshift({ tier, why: pool[Math.floor(Math.random() * pool.length)] }); if (logs[L.key].length > 4) logs[L.key].pop();
        if (!quiet) monDirty = true;
        pulses.push({ L, p: 0, d: 0, ok: s.good, slot: null }, { L, p: 1, d: 0, ok: s.good, slot: null });
      }
      if (s.ph > 2) { if (s.slot) { s.slot.free = true; s.slot.g.visible = false; } samples.splice(i, 1); }
    }
  }
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i], len = p.L.paths[p.p].getLength(); p.d += 7 * dt;
    if (p.d >= len) { if (p.slot) { p.slot.free = true; p.slot.m.visible = false; } pulses.splice(i, 1); }
  }
  for (const k in lamps) lamps[k].forEach(l => { if (l.t > 0) l.t -= dt; });
}

let nP, nT, nH;
function drawPerson(L, it) {
  if (nP >= pCap) return;
  const bob = it.st === 3 ? 0 : Math.abs(Math.sin(simT * 5 + it.ph)) * 0.035;
  dummy.position.set(it.x, it.y + bob, it.z); dummy.rotation.set(0, it.st === 1 ? L.dir * -1.2 : 0.25, 0); dummy.scale.setScalar(it.s); dummy.updateMatrix();
  const base = dummy.matrix.clone();
  dummy.translateY(0.23); dummy.updateMatrix(); bodyI.setMatrixAt(nP, dummy.matrix); const xr = it.st === 0 && it.tag && Math.abs(it.x - SX[1]) < 0.55; bodyI.setColorAt(nP, xr ? cXray : it.good ? cGood : CLOTH[it.c]);
  dummy.translateY(0.34); dummy.updateMatrix(); headI.setMatrixAt(nP, dummy.matrix); headI.setColorAt(nP, xr ? cXray : SKIN[it.h]); nP++;
  if (it.tag) {
    dummy.translateY(0.27); dummy.translateX(0.13); dummy.updateMatrix(); poleI.setMatrixAt(nT, dummy.matrix);
    dummy.translateY(0.2); dummy.updateMatrix(); tagI.setMatrixAt(nT, dummy.matrix); tagI.setColorAt(nT, L.lc); nT++;
  }
  if (it.good) { dummy.matrix.copy(base); dummy.matrix.decompose(dummy.position, dummy.quaternion, dummy.scale); dummy.rotation.set(Math.PI / 2, 0, 0); dummy.translateZ(-0.04); dummy.updateMatrix(); haloI.setMatrixAt(nH++, dummy.matrix); }
}
function syncMeshes() {
  nP = nT = nH = 0;
  { const L = ACT; for (const it of L.items) drawPerson(L, it); for (const it of L.cohort) if (it) drawPerson(L, it); }
  feeders.forEach((f, i) => { f.x = -35.2 + ((simT * 1.5 + i * 0.66) % 3.3); drawPerson(ACT, f); });
  bodyI.count = headI.count = nP; tagI.count = poleI.count = nT; haloI.count = nH;
  [bodyI, headI, tagI, poleI, haloI].forEach(m => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  for (const s of samples) {
    if (!s.slot) { s.slot = samplePool.find(o => o.free); if (!s.slot) continue; s.slot.free = false; s.slot.g.visible = true; s.slot.band.material.color.set(s.good ? COL.good : COL.bad); }
    const g = s.slot.g;
    if (s.ph === 0) { const u = s.t / 1.5; g.position.copy(s.L.tube.getPoint(u)); g.rotation.set(0, u * 6, (1 - u) * 1.2); g.scale.setScalar(1); }
    else if (s.ph === 1) { g.position.copy(s.L.tube.getPoint(1)); g.rotation.set(0, 0, 0); }
    else g.scale.setScalar(Math.max(0.01, 1 - s.t / 0.5));
  }
  for (const p of pulses) {
    if (!p.slot) { p.slot = pulsePool.find(o => o.free); if (!p.slot) continue; p.slot.free = false; p.slot.m.visible = true; p.slot.m.material.color.set(p.ok ? COL.good : COL.bad); }
    const path = p.L.paths[p.p]; p.slot.m.position.copy(path.getPointAt(Math.min(0.999, p.d / path.getLength())));
  }
  for (const k in lamps) lamps[k].forEach(l => l.m.color.set(l.t > 0 ? (l.ok ? COL.good : COL.bad) : '#b8c4c9'));
  const fol = STOPS[stop].follow && hero && hero.hero && !hero.done && hero.s > 0;
  heroMark.visible = !!fol; if (fol) { heroMark.position.set(hero.x, hero.y + 2.55 + Math.sin(simT * 4) * 0.12, hero.z); heroMark.rotation.y = simT * 2; }
}

/* ---------- the tour ---------- */
const duo = (a, as, b, bs) => `<div class="duo"><div><small>Huntington</small><b>${a}</b>${as}</div><div><small>Essential thrombocythemia</small><b>${b}</b>${bs}</div></div>`;
const solo = (L, v, d) => `<div class="solo"><small>${L.key === 'et' ? 'Essential thrombocythemia' : 'Huntington disease'}</small><b>${v}</b>${d}</div>`;
const other = L => `<div class="swap">Compare: <button data-swap="1">Switch to ${L.key === 'et' ? 'Huntington' : 'ET'}</button></div>`;
const STOPS = [
  { id: 'haystack', pos: [-64, 14, 26], tgt: [-50, -3, 0], drift: [10, -3, -4], h: 'The problem: a needle in a haystack',
    b: L => `<p>Finding rare disease patients among 3.3 million clinical records. This waiting hall holds 4,000 patients, about an eighth of one percent of them.</p>` + (L.key === 'et'
      ? `<p>At the rate of the final ET cohort (1,695 in 3.3 million), two people in this crowd are the ones you want. The beams mark them.</p>`
      : `<p>At Huntington's Stage 2 count (21 patients in 3.3 million), you would need roughly forty halls this size to expect one. Most likely, nobody here has it.</p>`) + other(L) },
  { id: 'overview', pos: [0, 19, 35], tgt: [-1, 0.5, 3], drift: [5, 0, 0], h: 'The solution: a pathway that narrows',
    b: L => `<p>PreRare walks every record through three rooms, each stricter than the last, while a chart reviewer on the mezzanine checks a sample. The pathway is running <b>${L.key === 'et' ? 'essential thrombocythemia (ET)' : 'Huntington disease'}</b>; the switch at the top runs the other disease through the same rooms.</p><p>Each figure is one patient. Teal figures have the disease. A flag means the record carries the disease label. Watch for plain figures holding flags: labelled, but not patients.</p>` },
  { id: 'records', pos: [-35, 9, 20], tgt: [-23.5, 1.5, 2], drift: [2.5, 0.5, 0], h: 'The records rotunda',
    b: `<p>De-identified Epic-era records: about 3.3 million patients, an estimated 360 million clinical documents, roughly 15 structured tables. Codes, problem lists, medications and labs sit beside progress notes, consults and discharge summaries.</p><p>Running a diagnostic agent on every patient would cost an estimated $0.10 to $0.20 each, for every disease, again after every update. So the pathway narrows first.</p>` },
  { id: 'stage-1', pos: [-12, 10, 21], tgt: [-15, 1, 3], drift: [-2, 0, 0], h: 'Stage 1: records check',
    b: L => `<p>No language model here. Curated ICD-10 codes, disease names and aliases are matched against diagnosis and problem-list fields. One matching record is enough: the patient gets a flag and walks on. Everyone else goes back to routine care.</p>` + (L.key === 'et'
      ? solo(L, '25.0%', 'of the D47.3 code cohort is consistent with ET. With names and aliases added, Stage 1 gives 7,735 patients at 46.5%.')
      : solo(L, '92.3%', 'of the G10 code cohort is consistent with Huntington (26 charts read). Here the code alone is already a strong signal.')) + other(L) },
  { id: 'adjudicator', pos: [-8, 10, 21], tgt: [-8, 4.6, 1], drift: [0, 0.6, -2.5], h: 'The chart review room',
    b: `<p>The patient keeps walking; a copy of their chart goes up the tube. For 50 to 100 patients per disease, the adjudicator reads the whole chart, newest note first, back through up to 100 pages, then returns one of four tiers with a rationale and 3 to 5 tagged quotes.</p><p>Tier 1 or 2 counts as consistent. Reading a sample, not everyone, keeps it near $0.01 per patient and leaves clinicians a set small enough to review.</p>` },
  { id: 'calibration', pos: [-10, 13, 21], tgt: [2, 2, 2], drift: [6, 0, 0], h: 'Calibration',
    b: `<p>The verdicts travel down the yellow pipes to tune the next two rooms. A Gemini 2.5 Pro loop of up to 10 steps starts from about 50 adjudicated charts and scores each candidate filter by F1.</p><p>The model may only edit cue banks: STRONG, WEAK and NEG word lists and two distance windows. The disease anchors (HPO terms, gene symbols) are inserted by program and locked, so the search rules improve while the disease definition stays fixed.</p>` },
  { id: 'stage-2', pos: [3, 10, 21], tgt: [-0.5, 1, 3], drift: [-2, 0, 0], h: 'Stage 2: phenotype scan',
    b: L => `<p>The imaging ring stands for what the chart documents about the body: symptoms and findings, here ${L.key === 'et' ? 'a raised platelet count' : 'chorea'}. Does that picture match the disease, or does the name just appear somewhere? Someone flagged because of a family history, or a related condition, leaves by the side door.</p>` + (L.key === 'et'
      ? solo(L, '52.5%', 'at n = 4,767. Barely moved: reactive thrombocytosis and other myeloproliferative neoplasms share the raised platelet count.')
      : solo(L, '76%', 'fidelity at Stage 2, n = 21.')) + other(L) },
  { id: 'stage-3', pos: [12, 10, 21], tgt: [8.5, 1, 3], drift: [-2, 0, 0], h: 'Stage 3: molecular scan',
    b: L => `<p>The helix spins while the chart is searched for a documented genetic or molecular finding. On a match it locks and flashes. This room is tuned only on Stage 2 survivors, so its wrong examples already look right on symptoms. Negation beats any positive match.</p>` + (L.key === 'et'
      ? solo(L, '88.6%', 'at n = 1,695, with the Boolean marker JAK2 V617F+. For ET this stage is the minimum for a usable cohort.')
      : solo(L, 'CAG ≥ 36', 'a numeric marker on the HTT repeat count. The draft does not report Stage 3 fidelity for Huntington.')) + other(L) },
  { id: 'inspection', pos: [26, 10, 21], tgt: [15, 1.2, 2], drift: [-3, 0, 0], h: 'Final review: two instruments',
    b: `<p>Cohort fidelity is the share of adjudicated patients at Tier 1 or 2, read from the full chart. DeepRare R@1 is a separate check: can a diagnostic agent recover the disease from extracted phenotype terms alone?</p><p>Across 46 diseases fidelity rose from 57.5% to 87.5%, and 17 diseases cleared 90% at n ≥ 10. Adding gene terms raised pooled R@1 from 12.8% to 29.0%; the per-disease mean gain was 3.9 points.</p>` },
  { id: 'lesson', pos: [31, 8, 15], tgt: [21, -1, 4], drift: [1, 3, 2], h: 'Who is in the room',
    b: L => `<p>Look at who is standing in the lounge. ` + (L.key === 'et'
      ? `The ET code started out only 25.0% right. The same extraction run on the Huntington code gave 92.3%.`
      : `The Huntington code was 92.3% right before any filtering. The same extraction run on the ET code gave 25.0%.`) + ` You cannot tell which kind of code you have without measuring it.</p><p>PreRare turns cohort fidelity into a measured number for each disease. The cost is scale: only 0.5% of the primary cohort's patients survive to Stage 3.</p>` + other(L) },
  { id: 'deployment', pos: [33, 9, 22], tgt: [36.5, -2.6, 0], drift: [5, 0, 0], h: 'Where refined cohorts go',
    b: `<p>Each shuttle is one use of a refined cohort, with its market size above it. A shuttle leaves when it is full.</p><ul><li><b>Clinical trial recruitment, $3B–$12B TAM:</b> pharma pays to find patients.</li><li><b>Genetic mechanism discovery, $400M+ per mechanism:</b> core World Genome Model advantage.</li><li><b>Biomarker discovery and validation, $15B–$20B TAM:</b> RTI commercialization pathway.</li><li><b>Real-world evidence and natural history, $3B–$3.5B TAM:</b> pharma and regulatory applications.</li><li><b>Cohort curation as a service, $2B–$3B TAM:</b> Mayo and other health systems.</li></ul><p style="font-size:13px;color:var(--muted)">Market sizes are company estimates, not figures from the paper.</p>` },
  { id: 'follow', follow: true, pos: [-32, 6.5, 9], tgt: [-34, 0, 0], drift: [0, 0, 0], h: 'Follow one patient, start to finish', b: '' }
];
const HERO = {
  et: { a: ['One ET patient among 3.3 million', 'Follow the yellow marker. This illustrative patient has essential thrombocythemia, but nothing in the waiting hall sets them apart from anyone else.'],
    b: ['Records check', 'Their record carries the ET code, D47.3. One matching record is enough for a flag.'],
    c: ['Flagged, with a lot of company', 'They now carry the orange flag. So do 7,734 others, and fewer than half of that group has ET: fidelity is 46.5%.'],
    d: ['Their chart is read', 'A copy of the chart goes up the tube while they keep walking. The adjudicator reads it newest note first and returns Tier 1: genetic confirmation with a consistent record. Verdicts like this tune the next two rooms.'],
    e: ['Phenotype scan', 'Thrombocytosis is documented, so they pass. Many who pass beside them do not have ET, because other conditions raise platelets too. Fidelity only reaches 52.5%.'],
    f: ['Molecular scan', 'JAK2 V617F is documented in the chart, and the helix locks. Now most of the people still walking with them have ET: 88.6%.'],
    g: ['Into the cohort', 'They join a refined cohort of 1,695 patients, up from 46.5% real at the start to 88.6%.'],
    h: ['On their way', 'The cohort leaves for one of five uses, such as clinical trial recruitment.'] },
  hd: { a: ['One Huntington patient among 3.3 million', 'Follow the yellow marker. This illustrative patient has Huntington disease. In a hall of 4,000 you would not expect to find even one.'],
    b: ['Records check', 'Their record carries the Huntington code, G10. One matching record is enough for a flag.'],
    c: ['Flagged, in good company', 'For this code the flag is usually right: 92.3% of the G10 code cohort is consistent with the disease (26 charts read).'],
    d: ['Their chart is read', 'A copy of the chart goes up the tube. The adjudicator finds a documented pathogenic HTT expansion, CAG ≥ 36, in the patient\'s own record and returns Tier 1.'],
    e: ['Phenotype scan', 'Chorea is documented, so they pass. Stage 2 fidelity for Huntington is 76% at n = 21.'],
    f: ['Molecular scan', 'HTT CAG ≥ 36 is found and the helix locks. The draft does not report Stage 3 fidelity for Huntington.'],
    g: ['Into the cohort', 'They join the refined Huntington cohort. It is small: the same pathway that returns thousands for ET returns a handful here.'],
    h: ['On their way', 'The cohort leaves for one of five uses, such as natural history research.'] }
};
function heroStep() {
  const h = hero; let ph;
  if (h.done || h.st === 4) ph = 'h'; else if (h.st === 5) ph = 'a'; else if (h.st !== 0 || h.x >= 12.5) ph = 'g';
  else if (h.x < SX[0] + 1.75) ph = 'b'; else if (h.x < PICK) ph = 'c'; else if (h.x < -3.6) ph = 'd'; else if (h.x < 5.4) ph = 'e'; else ph = 'f';
  if (ph !== heroPhase) { heroPhase = ph; const t = HERO[ACT.key][ph]; setCaption(cap.step, t[0], '<p>' + t[1] + '</p>'); }
}
let stop = 0, stopT = 0, touring = true, free = false, linePaused = false;
const STOP_LEN = 15, EASE = 2.2;
const camPos = new T3.Vector3(), camTgt = new T3.Vector3(), fromPos = new T3.Vector3(), fromTgt = new T3.Vector3();
let blend = 1;
const el = id => document.getElementById(id);
const dots = el('dots');
STOPS.forEach((s, i) => { const b = document.createElement('button'); b.textContent = i + 1; b.id = 'dot-' + s.id; b.setAttribute('aria-label', 'Stop ' + (i + 1) + ': ' + s.h); b.onclick = () => go(i, true); dots.appendChild(b); });
const cap = { step: '', head: '', html: '' };
function setCaption(step, head, html) {
  cap.step = step; cap.head = head; cap.html = html;
  el('step').textContent = step; el('head').textContent = head; el('body').innerHTML = html;
  if (vr.on) vrHooks.caption();
}
const vrHooks = { caption() {}, stop() {}, lane() {} };
function showCard() {
  const s = STOPS[stop];
  setCaption('Stop ' + (stop + 1) + ' of ' + STOPS.length, s.h, typeof s.b === 'function' ? s.b(ACT) : s.b); heroPhase = '';
  [...dots.children].forEach((b, i) => b.setAttribute('aria-current', i === stop));
}
function go(i, user) {
  stop = (i + STOPS.length) % STOPS.length; stopT = 0; free = false;
  fromPos.copy(camPos); fromTgt.copy(camTgt); blend = 0; showCard();
  if (STOPS[stop].follow) spawnHero(ACT);
  if (user) try { history.replaceState(null, '', '#' + STOPS[stop].id); } catch (e) { }
  if (vr.on) vrHooks.stop();
}
function setLane(key) {
  const L = LANES.find(q => q.key === key); if (!L || L === ACT) return;
  // anyone from the old pathway already walking to a shuttle boards at once
  for (let i = ACT.items.length - 1; i >= 0; i--) { const it = ACT.items[i]; if (it.st === 4) { it.van.n++; ACT.items.splice(i, 1); } }
  if (hero) { if (hero.hero && hero.st === 4) hero.done = true; hero.hero = false; }
  ACT = L; LANES.forEach(q => { q.group.visible = q === L; });
  document.documentElement.style.setProperty('--flag', L.key === 'hd' ? '#2f9bff' : '#ff7a1a');
  document.querySelectorAll('[data-lane]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lane === key));
  setNeedles(L.key === 'et'); monitor.redraw(); showCard();
  if (STOPS[stop].follow) { spawnHero(L); stopT = 0; }
  if (vr.on) vrHooks.lane();
}
document.querySelectorAll('[data-lane]').forEach(b => b.addEventListener('click', () => setLane(b.dataset.lane)));
el('card').addEventListener('click', e => { if (e.target.closest('[data-swap]')) setLane(ACT.key === 'et' ? 'hd' : 'et'); });
function setTour(on) { touring = on; el('play').textContent = on ? 'Pause tour' : 'Play tour'; }
el('prev').onclick = () => go(stop - 1, true); el('next').onclick = () => go(stop + 1, true);
el('play').onclick = () => { if (!touring && free) go(stop); setTour(!touring); };
window.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(stop + 1, true); if (e.key === 'ArrowLeft') go(stop - 1, true); });
window.addEventListener('hashchange', () => { const i = STOPS.findIndex(s => '#' + s.id === location.hash); if (i >= 0 && i !== stop) go(i); });

function stopPose(s, k, outPos, outTgt) {
  const wide = Math.max(1, 1.25 / camera.aspect);
  outTgt.set(s.tgt[0], s.tgt[1], s.tgt[2]);
  outPos.set(s.pos[0] + s.drift[0] * k, s.pos[1] + s.drift[1] * k, s.pos[2] + s.drift[2] * k);
  outPos.sub(outTgt).multiplyScalar(Math.min(wide, 2.4)).add(outTgt);
}
// free look: drag rotates; right-drag, Shift-drag, middle-drag or two fingers pan; wheel or pinch zooms; WASD pans
const sph = new T3.Spherical(), cvs = renderer.domElement, ptrs = new Map();
let gesture = null, moved = 0;
function takeOver() { if (!free) { free = true; setTour(false); } }
function orbit(dx, dy) {
  sph.setFromVector3(camPos.clone().sub(camTgt)); sph.theta -= dx * 0.005; sph.phi = Math.min(1.5, Math.max(0.15, sph.phi - dy * 0.005));
  camPos.setFromSpherical(sph).add(camTgt);
}
function pan(dx, dy) {
  // move along the floor, like dragging a map; speed follows distance so the floor tracks the pointer
  const d = camPos.distanceTo(camTgt), k = d * 0.0016;
  const right = new T3.Vector3().subVectors(camPos, camTgt).cross(camera.up).normalize();
  const fwd = new T3.Vector3().subVectors(camTgt, camPos); fwd.y = 0; fwd.normalize();
  const mv = right.multiplyScalar(dx * k).add(fwd.multiplyScalar(dy * k));
  const nx = Math.min(62, Math.max(-70, camTgt.x + mv.x)) - camTgt.x, nz = Math.min(16, Math.max(-16, camTgt.z + mv.z)) - camTgt.z;
  camPos.x += nx; camPos.z += nz; camTgt.x += nx; camTgt.z += nz;
}
function zoom(f) { const d = camPos.clone().sub(camTgt).multiplyScalar(f), L = d.length(); if (L > 4 && L < 110) camPos.copy(d.add(camTgt)); }
function twoFinger() { const [a, b] = [...ptrs.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; }
cvs.addEventListener('contextmenu', e => e.preventDefault());
cvs.addEventListener('pointerdown', e => {
  cvs.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0;
  if (ptrs.size === 1) gesture = { mode: (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit', x: e.clientX, y: e.clientY };
  else if (ptrs.size === 2) gesture = Object.assign({ mode: 'two' }, twoFinger());
  cvs.style.cursor = gesture && gesture.mode === 'pan' ? 'move' : 'grabbing';
});
function endPtr(e) { ptrs.delete(e.pointerId); if (ptrs.size === 1) { const [q] = ptrs.values(); gesture = { mode: 'orbit', x: q.x, y: q.y }; } else if (!ptrs.size) { gesture = null; cvs.style.cursor = 'grab'; } }
cvs.addEventListener('pointerup', endPtr); cvs.addEventListener('pointercancel', endPtr);
cvs.addEventListener('pointermove', e => {
  if (!gesture || !ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.mode === 'two' && ptrs.size === 2) {
    const t = twoFinger(); moved += Math.abs(t.x - gesture.x) + Math.abs(t.y - gesture.y) + Math.abs(t.d - gesture.d);
    if (moved < 4 && !free) return; takeOver();
    pan(t.x - gesture.x, t.y - gesture.y); if (gesture.d > 10 && t.d > 10) zoom(gesture.d / t.d);
    Object.assign(gesture, t); return;
  }
  const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y; moved += Math.abs(dx) + Math.abs(dy);
  if (moved < 4 && !free) return; takeOver();
  gesture.x = e.clientX; gesture.y = e.clientY;
  if (gesture.mode === 'pan' || e.shiftKey) pan(dx, dy); else orbit(dx, dy);
});
cvs.addEventListener('wheel', e => { e.preventDefault(); takeOver(); zoom(Math.min(3, Math.max(0.25, 1 + e.deltaY * (e.ctrlKey ? 0.01 : 0.001)))); }, { passive: false });
const held = new Set();
window.addEventListener('keydown', e => { const k = e.key.toLowerCase(); if ('wasd'.includes(k) && k.length === 1 && !e.metaKey && !e.ctrlKey) { held.add(k); takeOver(); } });
window.addEventListener('keyup', e => held.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => held.clear());
function keyPan(dt) { if (!held.size) return; const v = 420 * dt; pan((held.has('a') ? v : 0) - (held.has('d') ? v : 0), (held.has('w') ? v : 0) - (held.has('s') ? v : 0)); }

function resize() { if (renderer.xr.isPresenting) return; const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
window.addEventListener('resize', resize); resize();

/* ---------- start ---------- */
quiet = true; for (let i = 0; i < 3600; i++) update(1 / 20); quiet = false; LANES.forEach(q => { q.group.visible = q === ACT; }); monitor.redraw();
const h0 = STOPS.findIndex(s => '#' + s.id === location.hash); stop = h0 >= 0 ? h0 : 0;
stopPose(STOPS[stop], 0, camPos, camTgt); showCard(); if (STOPS[stop].follow) spawnHero(ACT);
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setTour(false); linePaused = true; }
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => texes.forEach(t => t.redraw()));
const tmpP = new T3.Vector3(), tmpT = new T3.Vector3();
let last = performance.now(), clock = 0, scrT = 0;
let monT = 0;
function frame(now, xrFrame) {
  const dt = Math.max(0, Math.min((now - last) / 1000, 0.05)); last = now; clock += dt;
  const inVR = vr.on && !!xrFrame;
  if (!linePaused) { let rem = dt; while (rem > 0) { const s = Math.min(rem, 0.03); update(s); rem -= s; } anim.forEach(f => f(simT)); }
  syncMeshes();
  // VR: redraw only the visible pathway's two scan screens, at 5 Hz, and only at full quality
  if (!linePaused && (scrT += dt) > (inVR ? 0.2 : 0.1)) { scrT = 0; screens.forEach(sc => { if (!inVR || (sc.L === ACT && vr.q >= 2)) sc.redraw(); }); }
  // the adjudicator monitor is a large texture: in VR re-upload it at most every 1.5 s
  if (monDirty && (!inVR || clock - monT > 1.5)) { monDirty = false; monT = clock; monitor.redraw(); }
  const FOL = STOPS[stop].follow;
  if (inVR) {
    // no camera code at all in VR: the headset owns the viewpoint
    if (FOL && hero) heroStep();
    vrFrame(dt, now, xrFrame);
    renderer.render(scene, camera);
    return;
  }
  keyPan(dt);
  let prog = 0;
  if (FOL && hero) {
    heroStep();
    const src = hero.done ? hero.van.g.position : hero, o = hero.st === 5 ? [-6, 7, 10] : [3, 6.5, 9], hz = hero.done ? 0 : hero.z;
    if (!free) { tmpP.set(src.x + o[0], o[1], hz + o[2]); tmpT.set(src.x + 1.2, -0.6, hz); const k = 1 - Math.exp(-dt * 3.2); camPos.lerp(tmpP, k); camTgt.lerp(tmpT, k); }
    stopT += dt; if (hero.done) heroDoneT += dt;
    prog = hero.done ? 1 : Math.min(1, Math.max(0, (hero.x + 35.2) / 68));
    if (touring && !free && (heroDoneT > 3.5 || stopT > 80)) go(stop + 1);
  } else if (!free) {
    if (touring) { stopT += dt; if (stopT >= STOP_LEN) go(stop + 1); }
    stopPose(STOPS[stop], Math.min(1, stopT / STOP_LEN), tmpP, tmpT);
    if (blend < 1) { blend = Math.min(1, blend + dt / EASE); const e = blend * blend * (3 - 2 * blend); camPos.lerpVectors(fromPos, tmpP, e); camTgt.lerpVectors(fromTgt, tmpT, e); }
    else { camPos.copy(tmpP); camTgt.copy(tmpT); }
    prog = touring ? stopT / STOP_LEN : 0;
  }
  el('prog').style.width = (free ? 0 : 100 * prog) + '%';
  camera.position.copy(camPos); camera.lookAt(camTgt);
  renderer.render(scene, camera);
}
/*__VR__*/
renderer.setAnimationLoop(frame);
})();
