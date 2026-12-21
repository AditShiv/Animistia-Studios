import * as THREE from 'three';
import type { MeshDiagnosticStats } from '../types/studio';

interface EdgeEntry {
  aKey: string;
  bKey: string;
  aPos: THREE.Vector3;
  bPos: THREE.Vector3;
  /** Triangles touching this undirected edge, with traversal direction matching aKey -> bKey */
  tris: Array<{ triIdx: number; forward: boolean }>;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _cross = new THREE.Vector3();

function quantizePos(x: number, y: number, z: number): string {
  return `${Math.round(x * 10000)}_${Math.round(y * 10000)}_${Math.round(z * 10000)}`;
}

function makeEdgeKey(k1: string, k2: string): { key: string; aKey: string; bKey: string; forward: boolean } {
  if (k1 < k2) {
    return { key: `${k1}|${k2}`, aKey: k1, bKey: k2, forward: true };
  }
  return { key: `${k2}|${k1}`, aKey: k2, bKey: k1, forward: false };
}

interface SingleMeshDiagnostic {
  totalTriangles: number;
  invertedFlags: Uint8Array;
  nonManifoldFlags: Uint8Array;
  boundaryPositions: number[];
  unnormalizedVertices: number;
}

function analyzeSingleMesh(mesh: THREE.Mesh | THREE.SkinnedMesh): SingleMeshDiagnostic {
  const geo = mesh.geometry;
  const posAttr = geo?.attributes?.position;
  if (!posAttr || posAttr.count < 3) {
    return {
      totalTriangles: 0,
      invertedFlags: new Uint8Array(0),
      nonManifoldFlags: new Uint8Array(0),
      boundaryPositions: [],
      unnormalizedVertices: 0,
    };
  }

  const index = geo.index;
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3);
  const invertedFlags = new Uint8Array(triCount);
  const nonManifoldFlags = new Uint8Array(triCount);
  const boundaryPositions: number[] = [];

  // Count unnormalized skin weights on SkinnedMesh
  let unnormalizedVertices = 0;
  const wtAttr = geo.attributes.skinWeight;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh && wtAttr) {
    const wtArr = wtAttr.array as ArrayLike<number>;
    for (let v = 0; v < posAttr.count; v++) {
      const base = v * 4;
      const sum =
        (wtArr[base] ?? 0) +
        (wtArr[base + 1] ?? 0) +
        (wtArr[base + 2] ?? 0) +
        (wtArr[base + 3] ?? 0);
      if (!Number.isFinite(sum) || Math.abs(sum - 1) > 0.002) {
        unnormalizedVertices += 1;
      }
    }
  }

  const edges = new Map<string, EdgeEntry>();
  const triEdgeDirs: Array<Array<{ key: string; forward: boolean }>> = Array.from(
    { length: triCount },
    () => []
  );
  const triSignedVols = new Float64Array(triCount);

  const getIdx = (corner: number) => (index ? index.getX(corner) : corner);

  for (let t = 0; t < triCount; t++) {
    const i0 = getIdx(t * 3);
    const i1 = getIdx(t * 3 + 1);
    const i2 = getIdx(t * 3 + 2);

    _pA.fromBufferAttribute(posAttr, i0);
    _pB.fromBufferAttribute(posAttr, i1);
    _pC.fromBufferAttribute(posAttr, i2);

    // Signed tetrahedron volume contribution relative to origin
    _cross.crossVectors(_pB, _pC);
    triSignedVols[t] = _pA.dot(_cross) / 6;

    const k0 = quantizePos(_pA.x, _pA.y, _pA.z);
    const k1 = quantizePos(_pB.x, _pB.y, _pB.z);
    const k2 = quantizePos(_pC.x, _pC.y, _pC.z);

    // Skip degenerate zero-edge triangles
    if (k0 === k1 || k1 === k2 || k2 === k0) continue;

    const corners: Array<[string, string, THREE.Vector3, THREE.Vector3]> = [
      [k0, k1, _pA, _pB],
      [k1, k2, _pB, _pC],
      [k2, k0, _pC, _pA],
    ];

    for (let e = 0; e < 3; e++) {
      const [cA, cB, posA, posB] = corners[e];
      const info = makeEdgeKey(cA, cB);
      let entry = edges.get(info.key);
      if (!entry) {
        entry = {
          aKey: info.aKey,
          bKey: info.bKey,
          aPos: info.forward ? posA.clone() : posB.clone(),
          bPos: info.forward ? posB.clone() : posA.clone(),
          tris: [],
        };
        edges.set(info.key, entry);
      }
      entry.tris.push({ triIdx: t, forward: info.forward });
      triEdgeDirs[t].push({ key: info.key, forward: info.forward });
    }
  }

  // Build adjacency for manifold edges and flag non-manifold / open boundary edges
  const adj: Array<Array<{ nb: number; sameDir: boolean }>> = Array.from(
    { length: triCount },
    () => []
  );

  edges.forEach((entry) => {
    const n = entry.tris.length;
    if (n === 1) {
      boundaryPositions.push(
        entry.aPos.x,
        entry.aPos.y,
        entry.aPos.z,
        entry.bPos.x,
        entry.bPos.y,
        entry.bPos.z
      );
    } else if (n === 2) {
      const t0 = entry.tris[0];
      const t1 = entry.tris[1];
      // For consistent winding, adjacent triangles MUST traverse the shared edge in OPPOSITE directions
      const sameDir = t0.forward === t1.forward;
      adj[t0.triIdx].push({ nb: t1.triIdx, sameDir });
      adj[t1.triIdx].push({ nb: t0.triIdx, sameDir });
    } else if (n > 2) {
      for (let i = 0; i < n; i++) {
        nonManifoldFlags[entry.tris[i].triIdx] = 1;
      }
    }
  });

  // Flood-fill each connected component to find inconsistent / inverted winding
  const visited = new Uint8Array(triCount);
  const parity = new Uint8Array(triCount); // 0 = seed winding, 1 = flipped relative to seed

  for (let start = 0; start < triCount; start++) {
    if (visited[start]) continue;
    const queue: number[] = [start];
    visited[start] = 1;
    parity[start] = 0;
    let qHead = 0;
    const comp: number[] = [];
    let count0 = 0;
    let count1 = 0;
    let hasBoundary = false;

    while (qHead < queue.length) {
      const cur = queue[qHead++];
      comp.push(cur);
      if (parity[cur] === 0) count0 += 1;
      else count1 += 1;

      const curEdges = triEdgeDirs[cur];
      for (let i = 0; i < curEdges.length; i++) {
        const ent = edges.get(curEdges[i].key);
        if (ent && ent.tris.length === 1) hasBoundary = true;
      }

      const nbs = adj[cur];
      for (let i = 0; i < nbs.length; i++) {
        const { nb, sameDir } = nbs[i];
        if (!visited[nb]) {
          visited[nb] = 1;
          parity[nb] = sameDir ? (1 - parity[cur]) : parity[cur];
          queue.push(nb);
        }
      }
    }

    // Majority orientation defines the expected outward winding on open shells
    let expectedParity = count1 > count0 ? 1 : 0;

    // On closed shells, also verify total oriented signed volume is positive
    if (!hasBoundary && comp.length >= 4) {
      let signedVol = 0;
      for (let i = 0; i < comp.length; i++) {
        const ti = comp[i];
        const sign = parity[ti] === expectedParity ? 1 : -1;
        signedVol += triSignedVols[ti] * sign;
      }
      if (signedVol < -1e-6) {
        expectedParity = 1 - expectedParity;
      }
    }

    for (let i = 0; i < comp.length; i++) {
      const ti = comp[i];
      if (parity[ti] !== expectedParity) {
        invertedFlags[ti] = 1;
      }
    }
  }

  return {
    totalTriangles: triCount,
    invertedFlags,
    nonManifoldFlags,
    boundaryPositions,
    unnormalizedVertices,
  };
}

function buildDiagnosticOverlayForMesh(
  mesh: THREE.Mesh | THREE.SkinnedMesh,
  diag: SingleMeshDiagnostic
): { overlayObjects: THREE.Object3D[] } {
  const srcGeo = mesh.geometry;
  const posAttr = srcGeo.attributes.position;
  const index = srcGeo.index;
  const triCount = diag.totalTriangles;
  const overlayObjects: THREE.Object3D[] = [];

  if (triCount === 0 || !mesh.parent) return { overlayObjects };

  // Build non-indexed overlay geometry containing ONLY flagged triangles (inverted / non-manifold)
  const flagPositions: number[] = [];
  const flagColors: number[] = [];
  const flagSkinIndices: number[] = [];
  const flagSkinWeights: number[] = [];
  const isSkinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh && Boolean(srcGeo.attributes.skinIndex && srcGeo.attributes.skinWeight);
  const srcSI = isSkinned ? srcGeo.attributes.skinIndex : null;
  const srcSW = isSkinned ? srcGeo.attributes.skinWeight : null;

  const getIdx = (corner: number) => (index ? index.getX(corner) : corner);

  for (let t = 0; t < triCount; t++) {
    const isNM = diag.nonManifoldFlags[t] === 1;
    const isInv = diag.invertedFlags[t] === 1;
    if (!isNM && !isInv) continue;

    // Magenta for non-manifold, bright crimson/red for inverted winding
    const cr = isNM ? 0.91 : 0.94;
    const cg = isNM ? 0.47 : 0.27;
    const cb = isNM ? 0.98 : 0.27;

    for (let c = 0; c < 3; c++) {
      const vi = getIdx(t * 3 + c);
      flagPositions.push(posAttr.getX(vi), posAttr.getY(vi), posAttr.getZ(vi));
      flagColors.push(cr, cg, cb);
      if (srcSI && srcSW) {
        flagSkinIndices.push(srcSI.getX(vi), srcSI.getY(vi), srcSI.getZ(vi), srcSI.getW(vi));
        flagSkinWeights.push(srcSW.getX(vi), srcSW.getY(vi), srcSW.getZ(vi), srcSW.getW(vi));
      }
    }
  }

  if (flagPositions.length > 0) {
    const triGeo = new THREE.BufferGeometry();
    triGeo.setAttribute('position', new THREE.Float32BufferAttribute(flagPositions, 3));
    triGeo.setAttribute('color', new THREE.Float32BufferAttribute(flagColors, 3));
    triGeo.computeVertexNormals();

    const triMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    if (isSkinned && srcSI && srcSW) {
      const sm = mesh as THREE.SkinnedMesh;
      triGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(flagSkinIndices, 4));
      triGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(flagSkinWeights, 4));
      const overlayMesh = new THREE.SkinnedMesh(triGeo, triMat);
      overlayMesh.position.copy(sm.position);
      overlayMesh.rotation.copy(sm.rotation);
      overlayMesh.scale.copy(sm.scale);
      overlayMesh.renderOrder = 950;
      overlayMesh.userData.isRigHelper = true;
      overlayMesh.userData.isDiagnosticOverlay = true;
      overlayMesh.bind(sm.skeleton, sm.bindMatrix);
      mesh.parent.add(overlayMesh);
      overlayObjects.push(overlayMesh);
    } else {
      const overlayMesh = new THREE.Mesh(triGeo, triMat);
      overlayMesh.position.copy(mesh.position);
      overlayMesh.rotation.copy(mesh.rotation);
      overlayMesh.scale.copy(mesh.scale);
      overlayMesh.renderOrder = 950;
      overlayMesh.userData.isRigHelper = true;
      overlayMesh.userData.isDiagnosticOverlay = true;
      mesh.parent.add(overlayMesh);
      overlayObjects.push(overlayMesh);
    }
  }

  // Highlight open boundary edges (wrist cuffs, open seams, holes) in cyan
  if (diag.boundaryPositions.length > 0) {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(diag.boundaryPositions, 3)
    );
    const lineMat = new THREE.LineBasicMaterial({
      color: '#22d3ee',
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    const lineObj = new THREE.LineSegments(lineGeo, lineMat);
    lineObj.position.copy(mesh.position);
    lineObj.rotation.copy(mesh.rotation);
    lineObj.scale.copy(mesh.scale);
    lineObj.renderOrder = 955;
    lineObj.userData.isRigHelper = true;
    lineObj.userData.isDiagnosticOverlay = true;
    mesh.parent.add(lineObj);
    overlayObjects.push(lineObj);
  }

  return { overlayObjects };
}

export function clearDiagnosticOverlays(root: THREE.Object3D): void {
  const toRemove: THREE.Object3D[] = [];
  root.traverse((child) => {
    if (child.userData.isDiagnosticOverlay) {
      toRemove.push(child);
    }
  });
  for (const obj of toRemove) {
    obj.parent?.remove(obj);
    const meshLike = obj as THREE.Mesh;
    meshLike.geometry?.dispose?.();
    if (Array.isArray(meshLike.material)) {
      meshLike.material.forEach((m) => m.dispose());
    } else {
      meshLike.material?.dispose?.();
    }
  }
}

export function applyDiagnosticOverlay(
  root: THREE.Object3D,
  enabled: boolean
): MeshDiagnosticStats | null {
  clearDiagnosticOverlays(root);
  if (!enabled) return null;

  const targetMeshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
  root.traverse((child) => {
    if (
      (child as THREE.Mesh).isMesh &&
      !child.userData.isRigHelper &&
      !child.userData.isHelperProxy &&
      !child.userData.isDiagnosticOverlay
    ) {
      targetMeshes.push(child as THREE.Mesh | THREE.SkinnedMesh);
    }
  });

  if (targetMeshes.length === 0) return null;

  let totalTriangles = 0;
  let invertedTriangles = 0;
  let nonManifoldTriangles = 0;
  let boundaryEdges = 0;
  let unnormalizedVertices = 0;

  for (const m of targetMeshes) {
    const diag = analyzeSingleMesh(m);
    totalTriangles += diag.totalTriangles;
    unnormalizedVertices += diag.unnormalizedVertices;
    boundaryEdges += Math.floor(diag.boundaryPositions.length / 6);
    for (let i = 0; i < diag.totalTriangles; i++) {
      if (diag.invertedFlags[i] === 1) invertedTriangles += 1;
      if (diag.nonManifoldFlags[i] === 1) nonManifoldTriangles += 1;
    }
    buildDiagnosticOverlayForMesh(m, diag);
  }

  return {
    totalTriangles,
    invertedTriangles,
    nonManifoldTriangles,
    boundaryEdges,
    unnormalizedVertices,
  };
}
