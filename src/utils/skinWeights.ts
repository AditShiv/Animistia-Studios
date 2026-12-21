import * as THREE from 'three';
import type { WeightBrushMode, WeightStats } from '../types/studio';

interface MeshWeightSnapshot {
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
}

const baseWeightCache = new Map<string, MeshWeightSnapshot[]>();
const versionWeightCache = new Map<string, MeshWeightSnapshot[]>();
const adjacencyCache = new WeakMap<THREE.BufferGeometry, number[][]>();

let weightVersionCounter = 1;

function makeVersionKey(objectId: string, version: string): string {
  return `${objectId}::${version}`;
}

export function collectSkinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const result: THREE.SkinnedMesh[] = [];
  root.traverse((child) => {
    if (
      (child as THREE.SkinnedMesh).isSkinnedMesh &&
      !child.userData.isRigHelper &&
      !child.userData.isHelperProxy
    ) {
      const sm = child as THREE.SkinnedMesh;
      if (sm.geometry?.attributes?.skinIndex && sm.geometry?.attributes?.skinWeight) {
        result.push(sm);
      }
    }
  });
  return result;
}

function readSnapshot(root: THREE.Object3D): MeshWeightSnapshot[] {
  return collectSkinnedMeshes(root).map((sm) => {
    const idxAttr = sm.geometry.attributes.skinIndex;
    const wtAttr = sm.geometry.attributes.skinWeight;
    return {
      skinIndex: new Uint16Array(idxAttr.array as ArrayLike<number>),
      skinWeight: new Float32Array(wtAttr.array as ArrayLike<number>),
    };
  });
}

function writeSnapshot(root: THREE.Object3D, snaps: MeshWeightSnapshot[]): boolean {
  const meshes = collectSkinnedMeshes(root);
  if (meshes.length === 0 || meshes.length !== snaps.length) return false;
  let applied = false;
  meshes.forEach((sm, i) => {
    const snap = snaps[i];
    const idxAttr = sm.geometry.attributes.skinIndex as THREE.BufferAttribute;
    const wtAttr = sm.geometry.attributes.skinWeight as THREE.BufferAttribute;
    if (
      idxAttr.array.length === snap.skinIndex.length &&
      wtAttr.array.length === snap.skinWeight.length
    ) {
      (idxAttr.array as Uint16Array).set(snap.skinIndex);
      (wtAttr.array as Float32Array).set(snap.skinWeight);
      idxAttr.needsUpdate = true;
      wtAttr.needsUpdate = true;
      applied = true;
    }
  });
  return applied;
}

export function captureBaseWeights(objectId: string, root: THREE.Object3D): void {
  const snaps = readSnapshot(root);
  if (snaps.length > 0) {
    baseWeightCache.set(objectId, snaps);
  } else {
    baseWeightCache.delete(objectId);
  }
}

export function saveWeightVersion(objectId: string, root: THREE.Object3D): string {
  const version = `wv_${Date.now().toString(36)}_${weightVersionCounter++}`;
  const snaps = readSnapshot(root);
  if (snaps.length > 0) {
    versionWeightCache.set(makeVersionKey(objectId, version), snaps);
  }
  return version;
}

export function applyWeightVersion(
  objectId: string,
  root: THREE.Object3D,
  version: string | undefined
): boolean {
  if (!version) {
    const base = baseWeightCache.get(objectId);
    if (!base) return false;
    return writeSnapshot(root, base);
  }
  const snap = versionWeightCache.get(makeVersionKey(objectId, version));
  if (!snap) return false;
  return writeSnapshot(root, snap);
}

export function resetToBaseWeights(objectId: string, root: THREE.Object3D): boolean {
  const base = baseWeightCache.get(objectId);
  if (!base) return false;
  return writeSnapshot(root, base);
}

export function clearWeightCacheForObject(objectId: string): void {
  baseWeightCache.delete(objectId);
  const prefix = `${objectId}::`;
  for (const key of Array.from(versionWeightCache.keys())) {
    if (key.startsWith(prefix)) {
      versionWeightCache.delete(key);
    }
  }
}

export function findBoneIndexInMesh(
  skinnedMesh: THREE.SkinnedMesh,
  boneId: string | null
): number {
  if (!boneId || !skinnedMesh.skeleton?.bones) return -1;
  return skinnedMesh.skeleton.bones.findIndex(
    (b) => b && (b.userData.boneId === boneId || b.name === boneId)
  );
}

function getVertexInfluences(
  idxArr: Uint16Array | Uint8Array | Int32Array | ArrayLike<number>,
  wtArr: Float32Array | ArrayLike<number>,
  vIdx: number
): Map<number, number> {
  const base = vIdx * 4;
  const map = new Map<number, number>();
  for (let k = 0; k < 4; k++) {
    const w = wtArr[base + k];
    if (w > 1e-6) {
      const b = idxArr[base + k];
      map.set(b, (map.get(b) ?? 0) + w);
    }
  }
  return map;
}

function setVertexInfluences(
  idxArr: Uint16Array | Uint8Array | Int32Array,
  wtArr: Float32Array,
  vIdx: number,
  weights: Map<number, number>
): void {
  const ranked: Array<[number, number]> = [];
  weights.forEach((w, b) => {
    if (Number.isFinite(w) && w > 1e-6) ranked.push([b, w]);
  });
  ranked.sort((a, b) => b[1] - a[1]);

  const base = vIdx * 4;
  if (ranked.length === 0) {
    // Preserve current primary bone slot so mesh never collapses to origin
    wtArr[base] = 1;
    wtArr[base + 1] = 0;
    wtArr[base + 2] = 0;
    wtArr[base + 3] = 0;
    return;
  }

  const top = ranked.slice(0, 4);
  let sum = 0;
  for (let i = 0; i < top.length; i++) sum += top[i][1];
  if (!Number.isFinite(sum) || sum <= 1e-8) {
    idxArr[base] = top[0][0];
    wtArr[base] = 1;
    for (let k = 1; k < 4; k++) {
      idxArr[base + k] = 0;
      wtArr[base + k] = 0;
    }
    return;
  }

  let running = 0;
  for (let k = 0; k < 4; k++) {
    if (k < top.length) {
      idxArr[base + k] = top[k][0];
      const nw = top[k][1] / sum;
      wtArr[base + k] = nw;
      running += nw;
    } else {
      idxArr[base + k] = 0;
      wtArr[base + k] = 0;
    }
  }
  // Absorb floating-point drift strictly into slot 0 so sum === 1.0
  const residual = 1 - running;
  if (Math.abs(residual) > 0) {
    wtArr[base] = Math.max(0, wtArr[base] + residual);
  }
}

function getMeshAdjacency(geo: THREE.BufferGeometry): number[][] {
  const cached = adjacencyCache.get(geo);
  if (cached) return cached;

  const posAttr = geo.attributes.position;
  const count = posAttr.count;
  const adjSets: Array<Set<number>> = Array.from({ length: count }, () => new Set<number>());

  const index = geo.index;
  if (index) {
    const arr = index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      adjSets[a].add(b).add(c);
      adjSets[b].add(a).add(c);
      adjSets[c].add(a).add(b);
    }
  } else {
    for (let i = 0; i + 2 < count; i += 3) {
      const a = i;
      const b = i + 1;
      const c = i + 2;
      adjSets[a].add(b).add(c);
      adjSets[b].add(a).add(c);
      adjSets[c].add(a).add(b);
    }
  }

  // Also link duplicate seam vertices sharing the same spatial position (quantized)
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 1000)}_${Math.round(posAttr.getY(i) * 1000)}_${Math.round(posAttr.getZ(i) * 1000)}`;
    const list = buckets.get(key);
    if (list) list.push(i);
    else buckets.set(key, [i]);
  }
  buckets.forEach((group) => {
    if (group.length < 2 || group.length > 16) return;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        adjSets[group[i]].add(group[j]);
        adjSets[group[j]].add(group[i]);
      }
    }
  });

  const adj = adjSets.map((s) => Array.from(s));
  adjacencyCache.set(geo, adj);
  return adj;
}

export function normalizeMeshWeights(sm: THREE.SkinnedMesh): number {
  const idxAttr = sm.geometry.attributes.skinIndex as THREE.BufferAttribute;
  const wtAttr = sm.geometry.attributes.skinWeight as THREE.BufferAttribute;
  const idxArr = idxAttr.array as Uint16Array | Uint8Array | Int32Array;
  const wtArr = wtAttr.array as Float32Array;
  const count = sm.geometry.attributes.position.count;
  let fixedCount = 0;

  for (let v = 0; v < count; v++) {
    const base = v * 4;
    const rawSum =
      wtArr[base] + wtArr[base + 1] + wtArr[base + 2] + wtArr[base + 3];
    const hasInvalid =
      !Number.isFinite(rawSum) ||
      wtArr[base] < 0 ||
      wtArr[base + 1] < 0 ||
      wtArr[base + 2] < 0 ||
      wtArr[base + 3] < 0 ||
      Math.abs(rawSum - 1) > 0.001;
    if (hasInvalid) fixedCount += 1;
    const map = getVertexInfluences(idxArr, wtArr, v);
    setVertexInfluences(idxArr, wtArr, v, map);
  }
  idxAttr.needsUpdate = true;
  wtAttr.needsUpdate = true;
  return fixedCount;
}

export function normalizeAllSkinWeightsInRoot(root: THREE.Object3D): number {
  const meshes = collectSkinnedMeshes(root);
  let totalFixed = 0;
  for (const sm of meshes) {
    totalFixed += normalizeMeshWeights(sm);
  }
  return totalFixed;
}

export function pruneSmallWeights(sm: THREE.SkinnedMesh, threshold = 0.02): number {
  return clearStrayWeights(sm, Math.max(0.005, Math.min(0.5, threshold)));
}

export function clearStrayWeights(sm: THREE.SkinnedMesh, threshold = 0.08): number {
  const idxAttr = sm.geometry.attributes.skinIndex as THREE.BufferAttribute;
  const wtAttr = sm.geometry.attributes.skinWeight as THREE.BufferAttribute;
  const idxArr = idxAttr.array as Uint16Array | Uint8Array | Int32Array;
  const wtArr = wtAttr.array as Float32Array;
  const count = sm.geometry.attributes.position.count;
  let cleared = 0;

  for (let v = 0; v < count; v++) {
    const base = v * 4;
    let bestK = 0;
    let bestW = -1;
    for (let k = 0; k < 4; k++) {
      if (wtArr[base + k] > bestW) {
        bestW = wtArr[base + k];
        bestK = k;
      }
    }

    const kept = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
      const w = wtArr[base + k];
      if (w <= 1e-6) continue;
      if (k !== bestK && w < threshold) {
        cleared += 1;
        continue;
      }
      const b = idxArr[base + k];
      kept.set(b, (kept.get(b) ?? 0) + w);
    }
    setVertexInfluences(idxArr, wtArr, v, kept);
  }

  idxAttr.needsUpdate = true;
  wtAttr.needsUpdate = true;
  return cleared;
}

export function smoothMeshWeights(
  sm: THREE.SkinnedMesh,
  boneIndex: number | null,
  strength = 0.5,
  iterations = 1
): void {
  const adj = getMeshAdjacency(sm.geometry);
  const idxAttr = sm.geometry.attributes.skinIndex as THREE.BufferAttribute;
  const wtAttr = sm.geometry.attributes.skinWeight as THREE.BufferAttribute;
  const idxArr = idxAttr.array as Uint16Array | Uint8Array | Int32Array;
  const wtArr = wtAttr.array as Float32Array;
  const count = sm.geometry.attributes.position.count;
  const s = Math.max(0.05, Math.min(1.0, strength));

  for (let iter = 0; iter < iterations; iter++) {
    const prevIdx = new Uint16Array(idxArr);
    const prevWt = new Float32Array(wtArr);

    for (let v = 0; v < count; v++) {
      const neighbors = adj[v];
      if (!neighbors || neighbors.length === 0) continue;

      const cur = getVertexInfluences(prevIdx, prevWt, v);
      const avg = new Map<number, number>();

      for (let n = 0; n < neighbors.length; n++) {
        const nb = getVertexInfluences(prevIdx, prevWt, neighbors[n]);
        nb.forEach((w, b) => {
          avg.set(b, (avg.get(b) ?? 0) + w / neighbors.length);
        });
      }

      if (boneIndex !== null && boneIndex >= 0) {
        // Focused smooth on the selected bone while keeping other bones balanced
        const curB = cur.get(boneIndex) ?? 0;
        const avgB = avg.get(boneIndex) ?? 0;
        if (curB === 0 && avgB === 0) continue;
        const nextB = Math.max(0, Math.min(1, curB * (1 - s) + avgB * s));
        const otherSum = 1 - curB;
        const targetOther = 1 - nextB;
        const next = new Map<number, number>();
        if (nextB > 1e-6) next.set(boneIndex, nextB);
        if (otherSum > 1e-6) {
          cur.forEach((w, b) => {
            if (b !== boneIndex) next.set(b, (w / otherSum) * targetOther);
          });
        } else if (targetOther > 1e-6) {
          avg.forEach((w, b) => {
            if (b !== boneIndex) next.set(b, w * targetOther);
          });
        }
        setVertexInfluences(idxArr, wtArr, v, next);
      } else {
        const blended = new Map<number, number>();
        cur.forEach((w, b) => blended.set(b, w * (1 - s)));
        avg.forEach((w, b) => blended.set(b, (blended.get(b) ?? 0) + w * s));
        setVertexInfluences(idxArr, wtArr, v, blended);
      }
    }
  }

  idxAttr.needsUpdate = true;
  wtAttr.needsUpdate = true;
}

export function scaleBoneInfluence(
  sm: THREE.SkinnedMesh,
  boneIndex: number,
  multiplier: number
): void {
  if (boneIndex < 0) return;
  const idxAttr = sm.geometry.attributes.skinIndex as THREE.BufferAttribute;
  const wtAttr = sm.geometry.attributes.skinWeight as THREE.BufferAttribute;
  const idxArr = idxAttr.array as Uint16Array | Uint8Array | Int32Array;
  const wtArr = wtAttr.array as Float32Array;
  const count = sm.geometry.attributes.position.count;
  const mult = Math.max(0, Math.min(2.5, multiplier));

  for (let v = 0; v < count; v++) {
    const map = getVertexInfluences(idxArr, wtArr, v);
    const curW = map.get(boneIndex);
    if (curW === undefined) continue;
    const scaled = curW * mult;
    if (scaled <= 1e-5) {
      map.delete(boneIndex);
    } else {
      map.set(boneIndex, scaled);
    }
    setVertexInfluences(idxArr, wtArr, v, map);
  }

  idxAttr.needsUpdate = true;
  wtAttr.needsUpdate = true;
}

export function applyWeightBrushStroke(
  sm: THREE.SkinnedMesh,
  hitLocalPoint: THREE.Vector3,
  boneIndex: number,
  mode: WeightBrushMode,
  radius: number,
  strength: number
): boolean {
  if (boneIndex < 0) return false;
  const posAttr = sm.geometry.attributes.position;
  const idxAttr = sm.geometry.attributes.skinIndex as THREE.BufferAttribute;
  const wtAttr = sm.geometry.attributes.skinWeight as THREE.BufferAttribute;
  const idxArr = idxAttr.array as Uint16Array | Uint8Array | Int32Array;
  const wtArr = wtAttr.array as Float32Array;
  const count = posAttr.count;

  const r = Math.max(0.02, radius);
  const rSq = r * r;
  const s = Math.max(0.05, Math.min(1.0, strength));
  const adj = mode === 'smooth' ? getMeshAdjacency(sm.geometry) : null;
  const prevIdx = mode === 'smooth' ? new Uint16Array(idxArr) : null;
  const prevWt = mode === 'smooth' ? new Float32Array(wtArr) : null;

  let touched = false;

  for (let v = 0; v < count; v++) {
    const dx = posAttr.getX(v) - hitLocalPoint.x;
    const dy = posAttr.getY(v) - hitLocalPoint.y;
    const dz = posAttr.getZ(v) - hitLocalPoint.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq > rSq) continue;

    const falloff = 1 - Math.sqrt(dSq) / r;
    const amt = falloff * falloff * s;
    if (amt <= 1e-4) continue;

    touched = true;
    const cur = getVertexInfluences(idxArr, wtArr, v);

    if (mode === 'add') {
      const prevB = cur.get(boneIndex) ?? 0;
      const nextB = Math.min(1, prevB + amt * 0.45);
      const otherSum = Math.max(0, 1 - prevB);
      const targetOther = Math.max(0, 1 - nextB);
      const next = new Map<number, number>();
      next.set(boneIndex, nextB);
      if (otherSum > 1e-6) {
        cur.forEach((w, b) => {
          if (b !== boneIndex) next.set(b, (w / otherSum) * targetOther);
        });
      }
      setVertexInfluences(idxArr, wtArr, v, next);
    } else if (mode === 'subtract') {
      const prevB = cur.get(boneIndex) ?? 0;
      if (prevB <= 1e-5) continue;
      const nextB = Math.max(0, prevB - amt * 0.5);
      if (nextB <= 1e-5) cur.delete(boneIndex);
      else cur.set(boneIndex, nextB);
      setVertexInfluences(idxArr, wtArr, v, cur);
    } else if (mode === 'erase') {
      const prevB = cur.get(boneIndex) ?? 0;
      if (prevB > 0 && prevB < 0.25 && cur.size > 1) {
        cur.delete(boneIndex);
        setVertexInfluences(idxArr, wtArr, v, cur);
      } else if (prevB > 0 && falloff > 0.3 && cur.size > 1) {
        const nextB = Math.max(0, prevB - amt * 0.85);
        if (nextB <= 0.05) cur.delete(boneIndex);
        else cur.set(boneIndex, nextB);
        setVertexInfluences(idxArr, wtArr, v, cur);
      }
    } else if (mode === 'smooth' && adj && prevIdx && prevWt) {
      const neighbors = adj[v];
      if (!neighbors || neighbors.length === 0) continue;
      const curSnap = getVertexInfluences(prevIdx, prevWt, v);
      const avg = new Map<number, number>();
      for (let n = 0; n < neighbors.length; n++) {
        const nb = getVertexInfluences(prevIdx, prevWt, neighbors[n]);
        nb.forEach((w, b) => {
          avg.set(b, (avg.get(b) ?? 0) + w / neighbors.length);
        });
      }
      const curB = curSnap.get(boneIndex) ?? 0;
      const avgB = avg.get(boneIndex) ?? 0;
      const blend = Math.min(1, amt * 0.85);
      const nextB = Math.max(0, Math.min(1, curB * (1 - blend) + avgB * blend));
      const otherSum = 1 - curB;
      const targetOther = 1 - nextB;
      const next = new Map<number, number>();
      if (nextB > 1e-6) next.set(boneIndex, nextB);
      if (otherSum > 1e-6) {
        curSnap.forEach((w, b) => {
          if (b !== boneIndex) next.set(b, (w / otherSum) * targetOther);
        });
      } else if (targetOther > 1e-6) {
        avg.forEach((w, b) => {
          if (b !== boneIndex) next.set(b, w * targetOther);
        });
      }
      setVertexInfluences(idxArr, wtArr, v, next);
    }
  }

  if (touched) {
    idxAttr.needsUpdate = true;
    wtAttr.needsUpdate = true;
  }
  return touched;
}

const _cZero = new THREE.Color('#232a36');
const _cLow = new THREE.Color('#2563eb');
const _cMid = new THREE.Color('#10b981');
const _cHigh = new THREE.Color('#f59e0b');
const _cMax = new THREE.Color('#ef4444');
const _tmpColor = new THREE.Color();

function sampleWeightColor(w: number, out: THREE.Color): void {
  const t = Math.max(0, Math.min(1, w));
  if (t <= 0.005) {
    out.copy(_cZero);
  } else if (t < 0.28) {
    out.copy(_cZero).lerp(_cLow, t / 0.28);
  } else if (t < 0.55) {
    out.copy(_cLow).lerp(_cMid, (t - 0.28) / 0.27);
  } else if (t < 0.82) {
    out.copy(_cMid).lerp(_cHigh, (t - 0.55) / 0.27);
  } else {
    out.copy(_cHigh).lerp(_cMax, (t - 0.82) / 0.18);
  }
}

export function updateWeightHeatmap(
  root: THREE.Object3D,
  boneId: string | null,
  enabled: boolean
): void {
  const meshes = collectSkinnedMeshes(root);
  for (const sm of meshes) {
    if (!enabled || !boneId) {
      if (sm.userData.weightHeatmapActive) {
        sm.userData.weightHeatmapActive = false;
        if (sm.userData.weightHeatmapSavedMat) {
          sm.material = sm.userData.weightHeatmapSavedMat;
          sm.userData.weightHeatmapSavedMat = undefined;
        }
      }
      continue;
    }

    const boneIndex = findBoneIndexInMesh(sm, boneId);
    const posAttr = sm.geometry.attributes.position;
    const count = posAttr.count;
    let colorAttr = sm.geometry.attributes.color as THREE.BufferAttribute | undefined;
    if (!colorAttr || colorAttr.count !== count) {
      colorAttr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      sm.geometry.setAttribute('color', colorAttr);
    }

    const idxArr = sm.geometry.attributes.skinIndex.array;
    const wtArr = sm.geometry.attributes.skinWeight.array;
    const colors = colorAttr.array as Float32Array;

    for (let v = 0; v < count; v++) {
      let w = 0;
      if (boneIndex >= 0) {
        const base = v * 4;
        for (let k = 0; k < 4; k++) {
          if (idxArr[base + k] === boneIndex) {
            w += wtArr[base + k];
          }
        }
      }
      sampleWeightColor(w, _tmpColor);
      const ci = v * 3;
      colors[ci] = _tmpColor.r;
      colors[ci + 1] = _tmpColor.g;
      colors[ci + 2] = _tmpColor.b;
    }
    colorAttr.needsUpdate = true;

    if (!sm.userData.weightHeatmapMat) {
      sm.userData.weightHeatmapMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });
    }
    if (!sm.userData.weightHeatmapActive) {
      sm.userData.weightHeatmapSavedMat = sm.material;
      sm.userData.weightHeatmapActive = true;
    }
    sm.material = sm.userData.weightHeatmapMat;
  }
}

export function computeBoneWeightStats(
  root: THREE.Object3D,
  boneId: string | null,
  strayThreshold = 0.08
): WeightStats | null {
  const meshes = collectSkinnedMeshes(root);
  if (meshes.length === 0) return null;

  let vertexCount = 0;
  let affectedCount = 0;
  let strayCount = 0;
  let maxWeight = 0;

  for (const sm of meshes) {
    const boneIndex = findBoneIndexInMesh(sm, boneId);
    const count = sm.geometry.attributes.position.count;
    vertexCount += count;
    const idxArr = sm.geometry.attributes.skinIndex.array;
    const wtArr = sm.geometry.attributes.skinWeight.array;

    for (let v = 0; v < count; v++) {
      const base = v * 4;
      let wForBone = 0;
      let hasStray = false;
      for (let k = 0; k < 4; k++) {
        const w = wtArr[base + k];
        if (w > 1e-5 && w < strayThreshold) hasStray = true;
        if (boneIndex >= 0 && idxArr[base + k] === boneIndex) {
          wForBone += w;
        }
      }
      if (hasStray) strayCount += 1;
      if (wForBone > 0.005) affectedCount += 1;
      if (wForBone > maxWeight) maxWeight = wForBone;
    }
  }

  return {
    vertexCount,
    affectedCount,
    strayCount,
    maxWeight: Number(maxWeight.toFixed(2)),
  };
}
