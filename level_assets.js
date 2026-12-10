// level_assets.js — the authored-model compound, as a module the game can drop in.
// Extracted from the standalone viewer so the game and the viewer build the same scene
// from one placement table instead of two.
//
// Usage:
//   import { buildCompound, loadEnvironment } from './level_assets.js';
//   const env = await loadEnvironment(THREE, renderer, './assets/');   // optional, sets scene.environment
//   const c = await buildCompound({ THREE, loadModel, mergeByMaterial, base:'./assets/' });
//   scene.add(c.group);

export const FILES = {
  hangar:'aircraft-hangar__lod1-89ac6cc4.glb', hangar2:'aircraft-hangar__lod2-652788bc.glb',
  tower:'military-guard-tower__lod1-22591bbd.glb', tower2:'military-guard-tower__lod2-001f1a05.glb',
  gas:'gas-tanks__lod1-c36a58bd.glb',
  cont:'container-stack-40-ft-two-high__lod1-8291510a.glb',
  fence:'corrugated-sheet-barricade-fence__lod1-00a5d8e5.glb',
  wall:'concrete-wall__lod1-4c045f76.glb',
  barrier:'earth-filled-barrier-block__lod1-21488f3d.glb',
  barricade:'concrete-block-barricade__lod1-5ad49c63.glb',
  can:'ammo-can__lod1-ceaaa8fa.glb',
  barrel:'explosive-barrel__lod1-a95243bd.glb',
  lamp:'highway-street-light__lod1-f2c52f0f.glb',
  mbt:'main-battle-tank__lod1-63b1a0c1.glb', mbt2:'main-battle-tank__lod2-3aa73f07.glb',
  ifv:'tracked-infantry-fighting-vehicle__lod1-808031c3.glb', ifv2:'tracked-infantry-fighting-vehicle__lod2-3f94912f.glb',
  truck:'fuel-truck__lod1-53fedcff.glb', truck2:'fuel-truck__lod2-3b17d827.glb',
  util:'military-utility-vehicle__lod1-0b2d3282.glb',
  c130:'military-transport__lod1-4ba14d8f.glb', c1302:'military-transport__lod2-82404883.glb'
};
// one fetch per file for the whole app: the compound, the corridor and the vehicle
// preload all ask for the same .glb, and separate caches made the phone download it twice.
const LOADCACHE = new Map();
export function loadOnce(loadModel, url, renderer) {
  if (!LOADCACHE.has(url)) LOADCACHE.set(url, loadModel(url, renderer));
  return LOADCACHE.get(url);
}
// LOD2 files are no longer fetched: at phone distance the swap was invisible and cost
// 7 extra requests and their bytes. LOD1 is used everywhere.
const pickKey = (k) => k;
export const LOD2 = { hangar:'hangar2', tower:'tower2', mbt:'mbt2', ifv:'ifv2', truck:'truck2', c130:'c1302' };
export const CREDIT = '3D models: tevy.dev (CC0 1.0). Sandbags by James White, CC-BY 2.0. Radar dish CC-BY.';

// HDRI sky/ground reflection. Returns the texture, or null if the file is missing.
export async function loadEnvironment(THREE, renderer, base, RGBELoader) {
  try {
    const { RGBELoader: RL } = RGBELoader ? { RGBELoader } : await import('three/addons/loaders/RGBELoader.js');
    const hdr = await new RL().loadAsync(base + 'derelict_airfield_01_1k-75694cdc.hdr');
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    const tex = pm.fromEquirectangular(hdr).texture;
    pm.dispose();
    return tex;
  } catch (e) {
    console.warn('HDRI unavailable:', e && e.message);
    return null;
  }
}

// opts:
//   THREE, loadModel, mergeByMaterial, base
//   zScale  stretch the layout along the street axis (default 1) for a longer mission corridor
//   at      {x,z} where the block sits in the caller's world (default 0,0)
//   y       ground offset for the block (default 0)
//   lights  add the compound's own warm flood lights (default true)
export async function buildCompound(opts) {
  const { THREE, loadModel, mergeByMaterial } = opts;
  const base = opts.base || './assets/';
  const zScale = opts.zScale == null ? 1 : opts.zScale;
  const at = opts.at || { x: 0, z: 0 };
  const yOff = opts.y == null ? 0 : opts.y;
  const wantLights = opts.lights !== false;

  const group = new THREE.Group();
  group.name = 'compound';

  // ---- load + merge every model once ----
  const M = {};
  const failed = [];
  // load every model at once: sequential awaits made the level take minutes on a slow device
  const __cache=new Map();
  await Promise.all(Object.keys(FILES).map(async (k) => {
    try {
      const __fn=FILES[pickKey(k, opts.lod)];
      const m = await loadOnce(loadModel, base+__fn, opts.renderer);
      m.scene.traverse(n => { if (n.isMesh && n.material && !Array.isArray(n.material)) n.material.envMapIntensity = 0.45; });
      m.scene.updateMatrixWorld(true);
      const mm = mergeByMaterial(m.scene, []);
      const g = new THREE.Group();
      g.add(mm.group);
      M[k] = { scene: g, stats: m.stats };
    } catch (e) {
      failed.push(k);
    }
  }));

  // ---- placement table: the same numbers the viewer uses ----
  const P = [];
  const put = (k, x, y, z, ry, s) => P.push({ k, x, y, z, ry: ry || 0, s: s == null ? 1 : s, zone: 'military' });
  const fw = (M.fence ? M.fence.stats.size[0] : 4.1) * 2.0;
  for (let x = -80; x <= 80; x += fw) { if (Math.abs(x) < 13) continue; put('fence', x, 0, -70, 0); put('fence', x, 0, 30, Math.PI); }
  for (let z = -70; z <= 30; z += fw) { put('fence', -80, 0, z, Math.PI / 2); put('fence', 80, 0, z, -Math.PI / 2); }
  put('tower', 13, 0, 24, 0); put('tower', -13, 0, 24, Math.PI);
  put('barricade', -4, 0, 29, 0.05); put('barricade', 4, 0, 29, -0.05);
  // hangars are ~68 m wide, so they sit clear of the flight lane (|x| < 10) instead of across it
  put('hangar', -44, 0.03, -42, 0.22, 0.85); put('hangar', 44, 0.03, -54, Math.PI * 0.94, 0.85);
  put('gas', 38, 0, -20, 0, 0.36); put('gas', 38, 0, -6, 0, 0.36); put('gas', 38, 0, 8, 0, 0.36);
  put('cont', -42, 0, 8, 0); put('cont', -42, 0, -4, 0); put('cont', -28, 0, 12, 0.42);
  put('c130', -34, 0, -10, 0.35);
  for (let z = -64; z < 24; z += 24) { put('lamp', -9, 0, z, 0); put('lamp', 9, 0, z + 12, Math.PI); }
  for (let z = -60; z < 20; z += 20) { put('barrier', -9.5, 0, z, 0); put('barrier', 9.5, 0, z + 10, 0); }
  // the flight lane from the spawn to the street is kept clear: parked vehicles sit off it
  put('mbt', -19, 0, -32, 0.2); put('ifv', -19, 0, -18, 0.1); put('truck', 20, 0, -26, -0.15); put('util', 21, 0, -13, 0.3);
  for (let i = 0; i < 6; i++) put('can', -14 + i * 0.9, 0, 20 + ((i % 2) * 0.8), 0);
  for (let i = 0; i < 5; i++) put('barrel', 15 + i * 1.2, 0, 17, 0);
  for (let i = 0; i < 10; i++) put('wall', -24 + i * 3.05, 0, 22, 0);

  // ---- build: instanced for repeats, LOD for the heavy pieces ----
  const zones = opts.zones || null;   // null = every zone in the table
  const PZ = zones ? P.filter(p => zones.indexOf(p.zone) >= 0) : P;
  const byKey = new Map();
  for (const p of PZ) { if (!byKey.has(p.k)) byKey.set(p.k, []); byKey.get(p.k).push(p); }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();
  let instancedGroups = 0, lodCount = 0, placed = 0;
  for (const [k, list] of byKey) {
    if (!M[k]) continue;
    const src = M[k].scene;
    if (LOD2[k] && M[LOD2[k]]) {
      for (const t of list) {
        const lod = new THREE.LOD();
        lod.addLevel(src.clone(true), 0, 1);
        lod.addLevel(M[LOD2[k]].scene.clone(true), 70, 1);
        lod.position.set(t.x, t.y, t.z * zScale);
        lod.rotation.y = t.ry; lod.scale.setScalar(t.s);
        lod.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
        group.add(lod); lodCount++; placed++;
      }
      continue;
    }
    if (list.length === 1) {
      const t = list[0], o = src.clone(true);
      o.position.set(t.x, t.y, t.z * zScale); o.rotation.y = t.ry; o.scale.setScalar(t.s);
      o.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
      group.add(o); placed++; continue;
    }
    const meshes = []; src.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const mo of meshes) {
      const im = new THREE.InstancedMesh(mo.geometry, mo.material, list.length);
      list.forEach((t, i) => {
        _q.setFromEuler(_e.set(0, t.ry, 0));
        _m4.compose(_v.set(t.x, t.y, t.z * zScale), _q, new THREE.Vector3(t.s, t.s, t.s));
        _m4.multiply(mo.matrixWorld);
        im.setMatrixAt(i, _m4);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = (k === 'gas' || k === 'cont');
      im.receiveShadow = true;
      group.add(im);
      placed++;
    }
    instancedGroups++;
  }

  // ---- sandbag wall: one 48-tri bag instanced into a wall (Sandbags by James White, CC-BY 2.0) ----
  let bag = null;
  try {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    const obj = await new OBJLoader().loadAsync(base + 'sandbag.obj');
    let src = null; obj.traverse(n => { if (n.isMesh && !src) src = n; });
    if (src) {
      let g = src.geometry;
      g = g.index ? g.toNonIndexed() : g.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      g.rotateY(Math.PI / 2);
      const bb = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
      const bw = bb.max.x - bb.min.x, bh = bb.max.y - bb.min.y, bd = bb.max.z - bb.min.z;
      const K = 0.1, rows = 5, perRow = 22, list = [];
      for (let r = 0; r < rows; r++) for (let i = 0; i < perRow; i++)
        list.push({ x: (i * bw * 0.98) + (r % 2 ? bw * 0.49 : 0), y: r * bh * 0.93, z: 0, ry: (Math.random() - 0.5) * 0.22, rz: (Math.random() - 0.5) * 0.05 });
      const dTex = new THREE.TextureLoader().load(base + 'sandbag_d.png'); dTex.colorSpace = THREE.SRGBColorSpace;
      const nTex = new THREE.TextureLoader().load(base + 'sandbag_n.png');
      const mat = new THREE.MeshStandardMaterial({ map: dTex, normalMap: nTex, roughness: 0.95, metalness: 0, envMapIntensity: 0.45 });
      const im = new THREE.InstancedMesh(g, mat, list.length);
      const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler(), vv = new THREE.Vector3();
      list.forEach((t, i) => {
        qq.setFromEuler(ee.set(0, t.ry, t.rz));
        m4.compose(vv.set(t.x * K, t.y * K + 0.02, t.z * K), qq, new THREE.Vector3(K, K, K));
        im.setMatrixAt(i, m4);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true; im.receiveShadow = true;
      im.position.set(-14, 0, 14 * zScale); im.rotation.y = -0.18;
      im.name = 'sandbagWall';
      group.add(im);
      bag = { bw: +(bw * K).toFixed(2), bh: +(bh * K).toFixed(2), bd: +(bd * K).toFixed(2), count: list.length };
    }
  } catch (e) { console.warn('sandbag fail', e && e.message); }

  // ---- warm flood lights, kept inside the block ----
  if (wantLights) {
    const spots = [[-11, 20], [11, 20], [-32, -36], [20, -22], [0, -58], [0, 26]];
    for (const [x, z] of spots) {
      const p = new THREE.PointLight(0xffd8a4, 80, 60, 2);
      p.position.set(x, 9, z * zScale);
      group.add(p);
    }
  }

  // ---- colliders: one axis-aligned footprint per placement, for the game's hit boxes ----
  const colliders = [];
  for (const t of PZ) {
    const st = M[t.k] && M[t.k].stats;
    if (!st || !st.size) continue;
    if (t.k === 'can' || t.k === 'barrel') continue;      // small props, not obstacles
    const sc = t.s;
    const sx = st.size[0] * sc, sy = st.size[1] * sc, sz = st.size[2] * sc;
    const c = Math.abs(Math.cos(t.ry)), sn = Math.abs(Math.sin(t.ry));
    const hw = (sx * c + sz * sn) / 2, hd = (sx * sn + sz * c) / 2;
    colliders.push({ x: t.x + at.x, y: t.y + yOff, z: t.z * zScale + at.z, hw, hd, h: sy });
  }
  group.position.set(at.x, yOff, at.z);
  return { group, placements: placed, table: P.length, zoneTable: PZ.length, zones: zones || ['all'], instancedGroups, lodCount, bag, failed, colliders };
}

// ---- corridor: the same models spread along a long mission street ----
// The game's corridor runs from the start (z = 0) out to the far targets, about 280 m.
// Rather than stretching the dense block, this repeats the street furniture from the
// same authored models: fence on both sides, lamp posts, earth barriers and wall runs.
export async function buildCorridor(opts) {
  const { THREE, loadModel, mergeByMaterial } = opts;
  const base = opts.base || './assets/';
  const len = opts.length == null ? 280 : opts.length;
  const halfW = opts.halfWidth == null ? 9 : opts.halfWidth;
  const railW = opts.railHalfWidth == null ? 60 : opts.railHalfWidth;
  const z0 = opts.startZ == null ? 0 : opts.startZ;

  const need = ['fence', 'lamp', 'barrier', 'wall', 'barricade'].map(k => pickKey(k, opts.lod));
  const M = {};
  const failed = [];
  const __cache2=new Map();
  await Promise.all(need.map(async (k) => {
    try {
      const __fn2=FILES[pickKey(k, opts.lod)];
      const m = await loadOnce(loadModel, base+__fn2, opts.renderer);
      m.scene.traverse(n => { if (n.isMesh && n.material && !Array.isArray(n.material)) n.material.envMapIntensity = 0.45; });
      m.scene.updateMatrixWorld(true);
      const mm = mergeByMaterial(m.scene, []);
      const g = new THREE.Group(); g.add(mm.group);
      M[k] = { scene: g, stats: m.stats };
    } catch (e) { failed.push(k); }
  }));

  const list = [];
  const put = (k, x, y, z, ry) => list.push({ k, x, y, z, ry: ry || 0, s: 1 });
  const fw = (M.fence ? M.fence.stats.size[0] : 4.1) * 2.0;
  for (let z = z0; z >= z0 - len; z -= fw) {
    put('fence', -railW, 0, z, Math.PI / 2);
    put('fence', railW, 0, z, -Math.PI / 2);
  }
  for (let z = z0 - 6; z >= z0 - len; z -= 24) {
    put('lamp', -halfW, 0, z, 0);
    put('lamp', halfW, 0, z - 12, Math.PI);
  }
  for (let z = z0 - 10; z >= z0 - len; z -= 20) {
    put('barrier', -halfW - 0.5, 0, z, 0);
    put('barrier', halfW + 0.5, 0, z - 10, 0);
  }
  for (let z = z0 - 30; z >= z0 - len; z -= 46) put('wall', -halfW - 2.2, 0, z, Math.PI / 2);
  for (let z = z0 - 52; z >= z0 - len; z -= 64) put('barricade', halfW + 1.4, 0, z, 0.1);

  const group = new THREE.Group();
  group.name = 'corridor';
  const byKey = new Map();
  for (const p of list) { if (!byKey.has(p.k)) byKey.set(p.k, []); byKey.get(p.k).push(p); }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();
  let instancedGroups = 0;
  for (const [k, items] of byKey) {
    if (!M[k]) continue;
    const meshes = []; M[k].scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const mo of meshes) {
      const im = new THREE.InstancedMesh(mo.geometry, mo.material, items.length);
      items.forEach((t, i) => {
        _q.setFromEuler(_e.set(0, t.ry, 0));
        _m4.compose(_v.set(t.x, t.y, t.z), _q, new THREE.Vector3(1, 1, 1));
        _m4.multiply(mo.matrixWorld);
        im.setMatrixAt(i, _m4);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = (k === 'wall' || k === 'barricade');
      im.receiveShadow = true;
      group.add(im);
    }
    instancedGroups++;
  }
  return { group, items: list.length, list, instancedGroups, failed };
}

// ---- abandoned zone: derelict airfield sector, authored separately, same build code ----
// Arranged as a stripped, overgrown sector: hangars standing open, hulls left on the
// apron, containers dropped where they landed, dead lamps, a fence line falling down.
export function abandonedTable() {
  const P = [];
  const put = (k, x, y, z, ry, s) => P.push({ k, x, y, z, ry: ry || 0, s: s == null ? 1 : s, zone: 'abandoned' });
  put('hangar', -52, 0.03, -150, 0.62);
  put('hangar', -30, 0.03, -186, -0.35);
  put('c130', -44, 0, -168, 1.15);
  put('c130', -62, 0, -196, -0.42);
  put('truck', -36, 0, -158, 2.4);
  put('util', -48, 0, -142, 1.1);
  put('cont', -66, 0, -158, 0.28);
  put('cont', -58, 0, -172, 1.05);
  put('cont', -70, 0, -180, -0.6);
  put('wall', -40, 0, -140, 0.2);
  put('wall', -46, 0, -139, -0.1);
  put('barricade', -34, 0, -146, 0.9);
  put('barricade', -55, 0, -152, -0.7);
  put('barrier', -63, 0, -146, 0.4);
  put('lamp', -38, 0, -136, 0);
  put('lamp', -56, 0, -164, Math.PI);
  put('lamp', -68, 0, -190, 0.3);
  for (let z = -140; z >= -200; z -= 8) put('fence', -76, 0, z, Math.PI / 2);
  return P;
}

// Build the abandoned sector. Same loader, same instancing, same collider rules as the
// military zone; the differences are the table itself, no flood lights and no LOD swap
// on the wrecks (they are static and the whole sector is small).
export async function buildAbandoned(opts) {
  const { THREE, loadModel, mergeByMaterial } = opts;
  const base = opts.base || './assets/';
  const at = opts.at || { x: 0, z: 0 };
  const P = abandonedTable();
  const need = [...new Set(P.map(p => pickKey(p.k, opts.lod)))];
  const M = {};
  const failed = [];
  await Promise.all(need.map(async (k) => {
    try {
      const m = await loadOnce(loadModel, base + FILES[pickKey(k, opts.lod)], opts.renderer);
      m.scene.traverse(n => { if (n.isMesh && n.material && !Array.isArray(n.material)) n.material.envMapIntensity = 0.45; });
      m.scene.updateMatrixWorld(true);
      const mm = mergeByMaterial(m.scene, []);
      const g = new THREE.Group(); g.add(mm.group);
      M[k] = { scene: g, stats: m.stats };
    } catch (e) { failed.push(k); }
  }));

  const group = new THREE.Group();
  group.name = 'abandoned';
  const byKey = new Map();
  for (const p of P) { if (!byKey.has(p.k)) byKey.set(p.k, []); byKey.get(p.k).push(p); }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();
  let placed = 0;
  for (const [k, items] of byKey) {
    if (!M[k]) continue;
    if (items.length === 1) {
      const t = items[0], o = M[k].scene.clone(true);
      o.position.set(t.x, t.y, t.z); o.rotation.y = t.ry; o.scale.setScalar(t.s);
      o.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
      group.add(o); placed++; continue;
    }
    const meshes = []; M[k].scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const mo of meshes) {
      const im = new THREE.InstancedMesh(mo.geometry, mo.material, items.length);
      items.forEach((t, i) => {
        _q.setFromEuler(_e.set(0, t.ry, 0));
        _m4.compose(_v.set(t.x, t.y, t.z), _q, new THREE.Vector3(t.s, t.s, t.s));
        _m4.multiply(mo.matrixWorld);
        im.setMatrixAt(i, _m4);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true; im.receiveShadow = true;
      group.add(im);
      placed++;
    }
  }

  const colliders = [];
  for (const t of P) {
    const st = M[t.k] && M[t.k].stats;
    if (!st || !st.size) continue;
    const sc = t.s;
    const sx = st.size[0] * sc, sy = st.size[1] * sc, sz = st.size[2] * sc;
    const c = Math.abs(Math.cos(t.ry)), sn = Math.abs(Math.sin(t.ry));
    colliders.push({ x: t.x + at.x, y: t.y, z: t.z + at.z, hw: (sx * c + sz * sn) / 2, hd: (sx * sn + sz * c) / 2, h: sy });
  }
  // ---- dead-sector lighting: moonlight floor, three lamps on emergency power, thinner haze
  const fogSwap = new Map();
  group.traverse(n => {
    if (!n.isMesh || !n.material) return;
    const swap = m => { if (!fogSwap.has(m)) { const c = m.clone(); c.fog = false; fogSwap.set(m, c); } return fogSwap.get(m); };
    n.material = Array.isArray(n.material) ? n.material.map(swap) : swap(n.material);
  });
  const moonFill = new THREE.DirectionalLight(0x9fb6dd, 1.5);
  moonFill.position.set(-70, 80, -50); group.add(moonFill); group.add(moonFill.target);
  group.add(new THREE.HemisphereLight(0x5c7296, 0x2a2620, 1.5));
  const emLamps = [];
  for (const [x, z] of [[-38, -136], [-56, -164], [-68, -190]]) {
    const L = new THREE.PointLight(0xffd39a, 30, 36, 2);
    L.position.set(x, 7.2, z); group.add(L); emLamps.push(L);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe2b4, fog: false }));
    bulb.position.copy(L.position); group.add(bulb);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, 0.06, z); group.add(pool);
  }
  group.position.set(at.x, 0, at.z);
  return { group, placements: placed, table: P.length, failed, colliders, zone: 'abandoned', lamps: emLamps };
}
