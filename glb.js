// Asset pipeline for the drone game.
// Real assets are meshopt + KHR_mesh_quantization + KTX2/Basis, so every loader
// has to be wired before the first file is opened.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BASIS_PATH = 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/basis/';
const DRACO_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.6/';

// Phone budget. Measured from the asset, checked before it goes into a scene.
export const BUDGET = {
  trisPerModel: 40000,      // one piece may not exceed this on its own
  trisInView: 400000,       // everything visible at once
  drawCalls: 220,           // summed over loaded pieces
  textureEdge: 2048,        // longest side of any one texture
  textureMB: 96              // estimated decoded GPU memory
};

let shared = null;
export function initLoader(renderer) {
  if (shared) return shared;
  const gltf = new GLTFLoader();
  const ktx2 = new KTX2Loader().setTranscoderPath(BASIS_PATH).detectSupport(renderer);
  const draco = new DRACOLoader().setDecoderPath(DRACO_PATH);
  gltf.setKTX2Loader(ktx2);
  gltf.setMeshoptDecoder(MeshoptDecoder);
  gltf.setDRACOLoader(draco);
  shared = { gltf, ktx2, draco };
  return shared;
}

// textures are the phone's real cost, not triangles: decoded size, not file size
function textureStats(root) {
  const seen = new Set(); let edge = 0, bytes = 0, count = 0;
  root.traverse(o => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'transmissionMap', 'thicknessMap', 'sheenColorMap', 'specularColorMap']) {
        const t = m && m[k];
        if (!t || !t.image || seen.has(t)) continue;
        seen.add(t); count++;
        const w = t.image.width || 0, h = t.image.height || 0;
        edge = Math.max(edge, w, h);
        bytes += w * h * 4 * 1.33;           // RGBA + mip chain
      }
    }
  });
  return { count, edge, MB: Math.round(bytes / 1048576 * 10) / 10 };
}

export function measure(root) {
  let tris = 0, draws = 0, meshes = 0;
  const box = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    meshes++; draws++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0)) / 3;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    box.union(b);
  });
  const size = box.getSize(new THREE.Vector3());
  const t = textureStats(root);
  return { tris: Math.round(tris), draws, meshes, texCount: t.count, texEdge: t.edge, texMB: t.MB,
           size: [+size.x.toFixed(2), +size.y.toFixed(2), +size.z.toFixed(2)],
           minY: +box.min.y.toFixed(2) };
}

export function budgetCheck(st) {
  const fail = [];
  if (st.tris > BUDGET.trisPerModel) fail.push('tris ' + st.tris + ' > ' + BUDGET.trisPerModel);
  if (st.draws > BUDGET.drawCalls) fail.push('draws ' + st.draws + ' > ' + BUDGET.drawCalls);
  if (st.texEdge > BUDGET.textureEdge) fail.push('texture edge ' + st.texEdge + ' > ' + BUDGET.textureEdge);
  if (st.texMB > BUDGET.textureMB) fail.push('texture ' + st.texMB + 'MB > ' + BUDGET.textureMB + 'MB');
  return { ok: fail.length === 0, fail };
}

export async function loadModel(url, renderer, opts) {
  const { gltf } = initLoader(renderer);
  const g = await gltf.loadAsync(url);
  const root = g.scene;
  root.updateWorldMatrix(true, true);
  const stats = measure(root);
  const verdict = budgetCheck(stats);
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (o.material) o.material.envMapIntensity = 1.0;
  });
  return { scene: root, animations: g.animations || [], stats, verdict };
}

// level assembly: a plain data list, so swapping a placeholder for a real piece
// is a config change and never a code change
export async function buildLevel(level, renderer, onProgress) {
  const group = new THREE.Group();
  const cache = new Map();
  let tris = 0, draws = 0, i = 0;
  for (const piece of level.pieces) {
    let entry = cache.get(piece.asset);
    if (!entry) {
      entry = await loadModel(piece.asset, renderer);
      cache.set(piece.asset, entry);
      if (!entry.verdict.ok) console.warn('BUDGET', piece.asset, entry.verdict.fail.join('; '));
    }
    const inst = entry.scene.clone(true);
    const s = piece.scale == null ? 1 : piece.scale;
    inst.scale.setScalar(s);
    inst.position.set(piece.at[0], piece.at[1], piece.at[2]);
    inst.rotation.y = piece.ry || 0;
    inst.name = piece.id || ('piece' + i);
    group.add(inst);
    tris += entry.stats.tris; draws += entry.stats.draws;
    if (onProgress) onProgress(++i, level.pieces.length);
  }
  group.userData.stats = { tris, draws, assets: cache.size };
  return group;
}

// Collapse a loaded model to one draw call per material. tevy pieces are split
// into dozens of small meshes (a hangar is 64), which is what actually blows the
// phone's draw-call budget, not triangle count. Parts that move would need to stay
// separate, so keep them out by passing keepNames.
// KHR_mesh_quantization leaves attributes as normalised int16/int8, which cannot be
// merged with float attributes. Denormalise position/normal/uv to float first.
function toFloat(g) {
  for (const k of ['position', 'normal', 'uv']) {
    const a = g.attributes[k];
    if (!a || a.array instanceof Float32Array) continue;
    const n = a.count, it = a.itemSize, out = new Float32Array(n * it);
    let div = 1;
    if (a.normalized) {
      if (a.array instanceof Int16Array) div = 32767;
      else if (a.array instanceof Uint16Array) div = 65535;
      else if (a.array instanceof Int8Array) div = 127;
      else if (a.array instanceof Uint8Array) div = 255;
    }
    for (let i = 0; i < n * it; i++) out[i] = a.array[i] / div;
    g.setAttribute(k, new THREE.BufferAttribute(out, it));
  }
  return g;
}

export function mergeByMaterial(root, keepNames) {
  root.updateMatrixWorld(true);
  const buckets = new Map(), keep = [];
  root.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    if (Array.isArray(o.material)) { keep.push(o); return; }
    if (keepNames && keepNames.some(n => (o.name || '').toLowerCase().includes(n))) { keep.push(o); return; }
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g = toFloat(g);
    g.applyMatrix4(o.matrixWorld);
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') g.deleteAttribute(a);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const n = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  const out = new THREE.Group();
  let merged = 0;
  for (const [mat, geos] of buckets) {
    const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!g) { continue; }
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true; m.receiveShadow = true; m.name = 'merged_' + (mat.name || merged);
    out.add(m); merged++;
  }
  for (const o of keep) { o.updateMatrixWorld(true); out.add(o); }
  return { group: out, draws: merged + keep.length, kept: keep.length };
}
