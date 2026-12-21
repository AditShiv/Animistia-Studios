import * as THREE from 'three';
import type { AutoRigJointDef, BoneInfo, Vec3Tuple } from '../types/studio';
import type { GlbBounds } from './glbRegistry';

const DEFAULT_BOUNDS: GlbBounds = {
  min: [-0.45, 0, -0.25],
  max: [0.45, 1.6, 0.25],
};

function r3(n: number): number {
  return Number(n.toFixed(3));
}

function clampNum(v: number, min: number, max: number): number {
  if (min > max) return (min + max) * 0.5;
  return Math.max(min, Math.min(max, v));
}

function clampTupleToRange(
  p: Vec3Tuple,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  inset = 0
): Vec3Tuple {
  const ix = Math.min(inset, Math.max(0, (maxX - minX) * 0.25));
  const iy = Math.min(inset, Math.max(0, (maxY - minY) * 0.25));
  const iz = Math.min(inset, Math.max(0, (maxZ - minZ) * 0.25));
  return [
    clampNum(p[0], minX + ix, maxX - ix),
    clampNum(p[1], minY + iy, maxY - iy),
    clampNum(p[2], minZ + iz, maxZ - iz),
  ];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = clampNum(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx];
}

function median(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 0.5);
}

/**
 * Estimate a full humanoid skeleton (root/hips, spine, chest, neck, head, jaw,
 * eyes, left/right shoulders, elbows, wrists, fingers, hips, knees, ankles, toes)
 * proportional to the normalized mesh bounding box (used as a fallback when no
 * mesh vertices are available).
 */
export function estimateHumanoidJoints(bounds?: GlbBounds | null): AutoRigJointDef[] {
  const b = bounds ?? DEFAULT_BOUNDS;
  const minX = b.min[0];
  const maxX = b.max[0];
  const minY = b.min[1];
  const maxY = b.max[1];
  const minZ = b.min[2];
  const maxZ = b.max[2];

  const groundY = Math.abs(minY) < 0.01 ? 0 : minY;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const h = Math.max(0.4, maxY - groundY);
  const w = Math.max(0.28, maxX - minX);
  const d = Math.max(0.16, maxZ - minZ);
  const inset = Math.min(0.018, h * 0.012);

  // Conservative bounds-fitted span ending at the palm rather than past fingertips
  const halfArmSpan = Math.min(w * 0.44, h * 0.42);
  const shoulderX = clampNum(Math.min(w * 0.16, h * 0.12), h * 0.06, halfArmSpan * 0.55);
  const hipX = clampNum(shoulderX * 0.62, h * 0.04, Math.min(w * 0.14, h * 0.1));
  const faceZ = clampNum(cz + Math.min(d * 0.28, h * 0.09), cz, maxZ - inset);
  const eyeX = clampNum(h * 0.024, 0.015, Math.min(w * 0.08, h * 0.036));

  const elbowX = shoulderX + (halfArmSpan - shoulderX) * 0.4;
  const wristX = shoulderX + (halfArmSpan - shoulderX) * 0.72;
  const palmEndX = shoulderX + (halfArmSpan - shoulderX) * 0.86;

  // Detect wide T-pose vs narrower A-pose / arms-down silhouette
  const isWide = w > h * 0.68;
  const elbowY = groundY + h * (isWide ? 0.79 : 0.66);
  const wristY = groundY + h * (isWide ? 0.78 : 0.53);
  const fingerY = groundY + h * (isWide ? 0.775 : 0.48);
  const toeY = groundY + Math.max(0.012, h * 0.012);
  const toeZ = clampNum(cz + Math.min(Math.max(0.05, d * 0.28), h * 0.1), cz, maxZ - inset);

  const clampPt = (p: Vec3Tuple): Vec3Tuple => {
    const c = clampTupleToRange(p, minX, maxX, groundY, maxY, minZ, maxZ, inset);
    return [r3(c[0]), r3(c[1]), r3(c[2])];
  };

  const joints: AutoRigJointDef[] = [
    // Core (centered along torso X/Z midline)
    { id: 'root', name: 'Root', parentId: null, depth: 0, position: [r3(cx), r3(groundY), r3(cz)], group: 'core' },
    { id: 'hips', name: 'Hips', parentId: 'root', depth: 1, position: [r3(cx), r3(groundY + h * 0.5), r3(cz)], group: 'core' },
    { id: 'spine', name: 'Spine', parentId: 'hips', depth: 2, position: [r3(cx), r3(groundY + h * 0.61), r3(cz)], group: 'core' },
    { id: 'chest', name: 'Chest', parentId: 'spine', depth: 3, position: [r3(cx), r3(groundY + h * 0.73), r3(cz)], group: 'core' },

    // Head, Jaw & Eyes (neck & head centered on torso X/Z midline)
    { id: 'neck', name: 'Neck', parentId: 'chest', depth: 4, position: [r3(cx), r3(groundY + h * 0.83), r3(cz)], group: 'head' },
    { id: 'head', name: 'Head', parentId: 'neck', depth: 5, position: [r3(cx), r3(groundY + h * 0.9), r3(cz)], group: 'head' },
    { id: 'jaw', name: 'Jaw', parentId: 'head', depth: 6, position: clampPt([cx, groundY + h * 0.87, cz + (faceZ - cz) * 0.72]), group: 'head' },
    { id: 'eye_l', name: 'Eye_L', parentId: 'head', depth: 6, position: clampPt([cx + eyeX, groundY + h * 0.925, faceZ]), group: 'head' },
    { id: 'eye_r', name: 'Eye_R', parentId: 'head', depth: 6, position: clampPt([cx - eyeX, groundY + h * 0.925, faceZ]), group: 'head' },

    // Left Arm (+X)
    { id: 'shoulder_l', name: 'Shoulder_L', parentId: 'chest', depth: 4, position: clampPt([cx + shoulderX, groundY + h * 0.79, cz]), group: 'leftArm' },
    { id: 'elbow_l', name: 'Elbow_L', parentId: 'shoulder_l', depth: 5, position: clampPt([cx + elbowX, elbowY, cz - d * 0.03]), group: 'leftArm' },
    { id: 'wrist_l', name: 'Wrist_L', parentId: 'elbow_l', depth: 6, position: clampPt([cx + wristX, wristY, cz]), group: 'leftArm' },
    { id: 'thumb_l', name: 'Thumb_L', parentId: 'wrist_l', depth: 7, position: clampPt([cx + (wristX + palmEndX) * 0.5, wristY - h * 0.015, cz + Math.min(d * 0.14, h * 0.035)]), group: 'leftArm' },
    { id: 'fingers_l', name: 'Fingers_L', parentId: 'wrist_l', depth: 7, position: clampPt([cx + palmEndX, fingerY, cz]), group: 'leftArm' },

    // Right Arm (-X)
    { id: 'shoulder_r', name: 'Shoulder_R', parentId: 'chest', depth: 4, position: clampPt([cx - shoulderX, groundY + h * 0.79, cz]), group: 'rightArm' },
    { id: 'elbow_r', name: 'Elbow_R', parentId: 'shoulder_r', depth: 5, position: clampPt([cx - elbowX, elbowY, cz - d * 0.03]), group: 'rightArm' },
    { id: 'wrist_r', name: 'Wrist_R', parentId: 'elbow_r', depth: 6, position: clampPt([cx - wristX, wristY, cz]), group: 'rightArm' },
    { id: 'thumb_r', name: 'Thumb_R', parentId: 'wrist_r', depth: 7, position: clampPt([cx - (wristX + palmEndX) * 0.5, wristY - h * 0.015, cz + Math.min(d * 0.14, h * 0.035)]), group: 'rightArm' },
    { id: 'fingers_r', name: 'Fingers_R', parentId: 'wrist_r', depth: 7, position: clampPt([cx - palmEndX, fingerY, cz]), group: 'rightArm' },

    // Left Leg (+X)
    { id: 'hip_l', name: 'Hip_L', parentId: 'hips', depth: 2, position: clampPt([cx + hipX, groundY + h * 0.48, cz]), group: 'leftLeg' },
    { id: 'knee_l', name: 'Knee_L', parentId: 'hip_l', depth: 3, position: clampPt([cx + hipX * 1.04, groundY + h * 0.26, cz + d * 0.03]), group: 'leftLeg' },
    { id: 'ankle_l', name: 'Ankle_L', parentId: 'knee_l', depth: 4, position: clampPt([cx + hipX * 1.06, groundY + h * 0.06, cz - d * 0.02]), group: 'leftLeg' },
    { id: 'toe_l', name: 'Toe_L', parentId: 'ankle_l', depth: 5, position: clampPt([cx + hipX * 1.06, toeY, toeZ]), group: 'leftLeg' },

    // Right Leg (-X)
    { id: 'hip_r', name: 'Hip_R', parentId: 'hips', depth: 2, position: clampPt([cx - hipX, groundY + h * 0.48, cz]), group: 'rightLeg' },
    { id: 'knee_r', name: 'Knee_R', parentId: 'hip_r', depth: 3, position: clampPt([cx - hipX * 1.04, groundY + h * 0.26, cz + d * 0.03]), group: 'rightLeg' },
    { id: 'ankle_r', name: 'Ankle_R', parentId: 'knee_r', depth: 4, position: clampPt([cx - hipX * 1.06, groundY + h * 0.06, cz - d * 0.02]), group: 'rightLeg' },
    { id: 'toe_r', name: 'Toe_R', parentId: 'ankle_r', depth: 5, position: clampPt([cx - hipX * 1.06, toeY, toeZ]), group: 'rightLeg' },
  ];

  return joints;
}

/**
 * Sample actual character mesh vertices in normalized wrapper space to fit:
 * - true min/max bounding box & ground plane (Y = 0 when normalized)
 * - torso X/Z midline for pelvis, spine, chest, neck, and head
 * - arm silhouette joints (shoulder/elbow/wrist/palm, never past fingertips)
 * - left/right leg centers for hips, knees, ankles, and grounded toes.
 * Does NOT create bones or compute/normalize skin weights.
 */
export function fitHumanoidJointsToMesh(
  wrapper: THREE.Group,
  fallbackBounds?: GlbBounds | null
): AutoRigJointDef[] {
  wrapper.updateMatrixWorld(true);
  const invWrapper = new THREE.Matrix4().copy(wrapper.matrixWorld).invert();

  const meshes: THREE.Mesh[] = [];
  let totalVerts = 0;

  wrapper.traverse((node) => {
    const anyNode = node as THREE.Mesh & { isBone?: boolean };
    if (!anyNode.isMesh || anyNode.isBone || !anyNode.visible) return;
    const ud = anyNode.userData ?? {};
    if (
      ud.isAutoRigHelper ||
      ud.isDiagnosticOverlay ||
      ud.isWeightOverlay ||
      ud.isProxy ||
      ud.isBoneOverlay
    ) {
      return;
    }
    const posAttr = anyNode.geometry?.getAttribute?.('position');
    if (!posAttr || posAttr.count === 0) return;
    meshes.push(anyNode);
    totalVerts += posAttr.count;
  });

  if (meshes.length === 0 || totalVerts < 8) {
    return estimateHumanoidJoints(fallbackBounds);
  }

  const maxSamples = 12000;
  const stride = Math.max(1, Math.ceil(totalVerts / maxSamples));
  const samples: number[] = []; // flat [x, y, z, ...]

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const toWrapper = new THREE.Matrix4();
  const tmp = new THREE.Vector3();

  for (const mesh of meshes) {
    const posAttr = mesh.geometry.getAttribute('position');
    toWrapper.multiplyMatrices(invWrapper, mesh.matrixWorld);
    for (let i = 0; i < posAttr.count; i += stride) {
      tmp.fromBufferAttribute(posAttr, i).applyMatrix4(toWrapper);
      if (!Number.isFinite(tmp.x) || !Number.isFinite(tmp.y) || !Number.isFinite(tmp.z)) {
        continue;
      }
      samples.push(tmp.x, tmp.y, tmp.z);
      if (tmp.x < minX) minX = tmp.x;
      if (tmp.x > maxX) maxX = tmp.x;
      if (tmp.y < minY) minY = tmp.y;
      if (tmp.y > maxY) maxY = tmp.y;
      if (tmp.z < minZ) minZ = tmp.z;
      if (tmp.z > maxZ) maxZ = tmp.z;
    }
  }

  const count = Math.floor(samples.length / 3);
  if (count < 8 || !Number.isFinite(minX)) {
    return estimateHumanoidJoints(fallbackBounds);
  }

  const groundY = Math.abs(minY) < 0.01 ? 0 : minY;
  const h = Math.max(0.25, maxY - groundY);
  const w = Math.max(0.16, maxX - minX);
  const d = Math.max(0.1, maxZ - minZ);
  const boxCx = (minX + maxX) * 0.5;
  const boxCz = (minZ + maxZ) * 0.5;
  const inset = Math.min(0.016, h * 0.01);

  const clampGlobal = (p: Vec3Tuple): Vec3Tuple => {
    const c = clampTupleToRange(p, minX, maxX, groundY, maxY, minZ, maxZ, inset);
    return [r3(c[0]), r3(c[1]), r3(c[2])];
  };

  // 1. Torso X/Z midline from central waist-to-chest vertices (ignores outstretched arms)
  const coreXs: number[] = [];
  const coreZs: number[] = [];
  const coreBandMinY = groundY + h * 0.48;
  const coreBandMaxY = groundY + h * 0.76;
  const coreMaxHalfX = Math.max(w * 0.24, h * 0.14);

  for (let i = 0; i < count; i++) {
    const x = samples[i * 3];
    const y = samples[i * 3 + 1];
    const z = samples[i * 3 + 2];
    if (y >= coreBandMinY && y <= coreBandMaxY && Math.abs(x - boxCx) <= coreMaxHalfX) {
      coreXs.push(x);
      coreZs.push(z);
    }
  }

  const torsoX = median(coreXs, boxCx);
  const torsoZ = median(coreZs, boxCz);

  // Measure chest/ribcage half-width cleanly below typical T-pose arm height
  const chestAbsXs: number[] = [];
  const chestMinY = groundY + h * 0.6;
  const chestMaxY = groundY + h * 0.74;
  const chestCap = Math.min(w * 0.28, h * 0.165);
  for (let i = 0; i < count; i++) {
    const x = samples[i * 3];
    const y = samples[i * 3 + 1];
    const ax = Math.abs(x - torsoX);
    if (y >= chestMinY && y <= chestMaxY && ax <= chestCap) {
      chestAbsXs.push(ax);
    }
  }
  chestAbsXs.sort((a, b) => a - b);
  const rawTorsoHalfW =
    chestAbsXs.length >= 10
      ? percentile(chestAbsXs, 0.85)
      : Math.min(w * 0.18, h * 0.11);
  const torsoHalfW = clampNum(rawTorsoHalfW, h * 0.06, Math.min(h * 0.155, w * 0.34));

  // 2. Neck height (narrowest band between chest & head) and head front Z for jaw/eyes
  let neckY = groundY + h * 0.83;
  let bestNeckWidth = Infinity;
  const neckWindow = Math.max(h * 0.015, 0.02);
  for (let frac = 0.78; frac <= 0.865; frac += 0.015) {
    const cySlice = groundY + h * frac;
    const xs: number[] = [];
    for (let i = 0; i < count; i++) {
      const x = samples[i * 3];
      const y = samples[i * 3 + 1];
      if (Math.abs(y - cySlice) <= neckWindow && Math.abs(x - torsoX) <= torsoHalfW * 1.15) {
        xs.push(Math.abs(x - torsoX));
      }
    }
    if (xs.length >= 6) {
      xs.sort((a, b) => a - b);
      const sw = percentile(xs, 0.9);
      if (sw < bestNeckWidth) {
        bestNeckWidth = sw;
        neckY = cySlice;
      }
    }
  }

  const headZs: number[] = [];
  const headAbsXs: number[] = [];
  const headMinY = Math.max(neckY + h * 0.02, groundY + h * 0.85);
  const headMaxY = groundY + h * 0.985;
  const headXCap = Math.max(h * 0.14, torsoHalfW * 1.15);
  for (let i = 0; i < count; i++) {
    const x = samples[i * 3];
    const y = samples[i * 3 + 1];
    const z = samples[i * 3 + 2];
    if (y >= headMinY && y <= headMaxY && Math.abs(x - torsoX) <= headXCap) {
      headZs.push(z);
      headAbsXs.push(Math.abs(x - torsoX));
    }
  }
  headZs.sort((a, b) => a - b);
  headAbsXs.sort((a, b) => a - b);
  const headHalfW = headAbsXs.length >= 8 ? percentile(headAbsXs, 0.88) : h * 0.065;
  const headFrontZ = clampNum(
    headZs.length >= 8 ? percentile(headZs, 0.92) : torsoZ + Math.min(d * 0.3, h * 0.08),
    torsoZ + h * 0.02,
    Math.min(maxZ - inset, torsoZ + h * 0.14)
  );
  const eyeX = clampNum(headHalfW * 0.36, h * 0.018, h * 0.032);
  const headY = clampNum(Math.max(neckY + h * 0.06, groundY + h * 0.9), groundY + h * 0.86, maxY - h * 0.06);
  const jawY = clampNum(headY - h * 0.03, neckY + h * 0.015, headY - h * 0.012);
  const eyeY = clampNum(headY + h * 0.022, headY + h * 0.01, maxY - h * 0.03);

  // 3. Arm silhouette fitting per side (shoulder -> elbow -> wrist -> palm end, never past fingertips)
  const fitArmSide = (sideSign: 1 | -1) => {
    const sideLabel = sideSign > 0 ? 'l' : 'r';
    const sideCap = sideSign > 0 ? 'L' : 'R';
    const armGroup = sideSign > 0 ? 'leftArm' : 'rightArm';

    const outerBound = sideSign > 0 ? maxX - torsoX : torsoX - minX;
    const armMinOffset = Math.max(torsoHalfW * 0.94, h * 0.045);

    const armPts: Vec3Tuple[] = [];
    let aMinX = Infinity;
    let aMaxX = -Infinity;
    let aMinY = Infinity;
    let aMaxY = -Infinity;
    let aMinZ = Infinity;
    let aMaxZ = -Infinity;

    for (let i = 0; i < count; i++) {
      const x = samples[i * 3];
      const y = samples[i * 3 + 1];
      const z = samples[i * 3 + 2];
      const dx = sideSign * (x - torsoX);
      if (y >= groundY + h * 0.36 && y <= groundY + h * 0.88 && dx >= armMinOffset) {
        armPts.push([x, y, z]);
        if (x < aMinX) aMinX = x;
        if (x > aMaxX) aMaxX = x;
        if (y < aMinY) aMinY = y;
        if (y > aMaxY) aMaxY = y;
        if (z < aMinZ) aMinZ = z;
        if (z > aMaxZ) aMaxZ = z;
      }
    }

    const baseShoulderY = clampNum(neckY - h * 0.04, groundY + h * 0.72, groundY + h * 0.83);
    const defaultShoulderOffset = clampNum(torsoHalfW * 0.95, h * 0.06, Math.min(outerBound * 0.55, h * 0.145));
    const seedShoulder: Vec3Tuple = [
      torsoX + sideSign * defaultShoulderOffset,
      baseShoulderY,
      torsoZ,
    ];

    let shoulder: Vec3Tuple;
    let elbow: Vec3Tuple;
    let wrist: Vec3Tuple;
    let thumb: Vec3Tuple;
    let fingers: Vec3Tuple;

    const armSpanX =
      armPts.length >= 12 ? (sideSign > 0 ? aMaxX - torsoX : torsoX - aMinX) : outerBound;

    if (armPts.length >= 12 && armSpanX > defaultShoulderOffset + h * 0.06) {
      // Measure 3D distance from seed shoulder to find stable distal end (immune to outlier tips)
      const withDist = armPts.map((pt) => {
        const dx = pt[0] - seedShoulder[0];
        const dy = pt[1] - seedShoulder[1];
        const dz = pt[2] - seedShoulder[2];
        return { pt, dist: Math.hypot(dx, dy, dz) };
      });
      withDist.sort((a, b) => a.dist - b.dist);
      const distalDist = percentile(
        withDist.map((item) => item.dist),
        0.95
      );

      if (distalDist >= h * 0.09) {
        const tipStart = Math.floor(withDist.length * 0.88);
        const tipEnd = Math.max(tipStart + 1, Math.floor(withDist.length * 0.97));
        const tip: Vec3Tuple = [0, 0, 0];
        let tipN = 0;
        for (let i = tipStart; i < tipEnd; i++) {
          tip[0] += withDist[i].pt[0];
          tip[1] += withDist[i].pt[1];
          tip[2] += withDist[i].pt[2];
          tipN++;
        }
        tip[0] /= tipN;
        tip[1] /= tipN;
        tip[2] /= tipN;

        const dirX = tip[0] - seedShoulder[0];
        const dirY = tip[1] - seedShoulder[1];
        const dirZ = tip[2] - seedShoulder[2];
        const len = Math.max(0.001, Math.hypot(dirX, dirY, dirZ));
        const ux = dirX / len;
        const uy = dirY / len;
        const uz = dirZ / len;

        const sliceAt = (tMin: number, tMax: number, fallbackT: number): Vec3Tuple => {
          let sx = 0;
          let sy = 0;
          let sz = 0;
          let sn = 0;
          for (const item of armPts) {
            const t =
              ((item[0] - seedShoulder[0]) * ux +
                (item[1] - seedShoulder[1]) * uy +
                (item[2] - seedShoulder[2]) * uz) /
              len;
            if (t >= tMin && t <= tMax) {
              sx += item[0];
              sy += item[1];
              sz += item[2];
              sn++;
            }
          }
          if (sn >= 3) {
            return [sx / sn, sy / sn, sz / sn];
          }
          return [
            seedShoulder[0] + dirX * fallbackT,
            seedShoulder[1] + dirY * fallbackT,
            seedShoulder[2] + dirZ * fallbackT,
          ];
        };

        // Refine shoulder at proximal edge clamped cleanly to torso/arm junction
        const rawSh = sliceAt(-0.08, 0.14, 0);
        const shOffset = clampNum(
          sideSign * (rawSh[0] - torsoX),
          torsoHalfW * 0.78,
          Math.max(torsoHalfW * 1.06, armSpanX * 0.36)
        );
        shoulder = clampGlobal([
          torsoX + sideSign * shOffset,
          clampNum(rawSh[1], groundY + h * 0.72, groundY + h * 0.84),
          clampNum(rawSh[2], torsoZ - d * 0.25, torsoZ + d * 0.25),
        ]);

        const armInset = Math.min(inset, h * 0.008);
        const clampArm = (p: Vec3Tuple): Vec3Tuple => {
          const c = clampTupleToRange(p, aMinX, aMaxX, aMinY, aMaxY, aMinZ, aMaxZ, armInset);
          return [r3(c[0]), r3(c[1]), r3(c[2])];
        };

        elbow = clampArm(sliceAt(0.32, 0.48, 0.4));
        wrist = clampArm(sliceAt(0.66, 0.8, 0.73));
        // End palm/fingers joint inside the hand (0.78..0.88), never past fingertips
        let rawPalm = sliceAt(0.78, 0.88, 0.84);
        const palmDist = Math.hypot(
          rawPalm[0] - seedShoulder[0],
          rawPalm[1] - seedShoulder[1],
          rawPalm[2] - seedShoulder[2]
        );
        const maxPalmDist = distalDist * 0.88;
        if (palmDist > maxPalmDist && palmDist > 0.001) {
          const scale = maxPalmDist / palmDist;
          rawPalm = [
            seedShoulder[0] + (rawPalm[0] - seedShoulder[0]) * scale,
            seedShoulder[1] + (rawPalm[1] - seedShoulder[1]) * scale,
            seedShoulder[2] + (rawPalm[2] - seedShoulder[2]) * scale,
          ];
        }
        fingers = clampArm(rawPalm);
        thumb = clampArm([
          (wrist[0] + fingers[0]) * 0.5,
          (wrist[1] + fingers[1]) * 0.5 - h * 0.014,
          (wrist[2] + fingers[2]) * 0.5 + Math.min(d * 0.14, h * 0.03),
        ]);
      } else {
        // Short/tucked arm fallback clamped strictly inside arm/mesh bounds
        const maxArmX = Math.max(defaultShoulderOffset + h * 0.03, armSpanX * 0.86);
        const armInset = Math.min(inset, h * 0.008);
        const clampArm = (p: Vec3Tuple): Vec3Tuple => {
          const c = clampTupleToRange(p, aMinX, aMaxX, aMinY, aMaxY, aMinZ, aMaxZ, armInset);
          return [r3(c[0]), r3(c[1]), r3(c[2])];
        };
        shoulder = seedShoulder;
        elbow = clampArm([torsoX + sideSign * (defaultShoulderOffset + (maxArmX - defaultShoulderOffset) * 0.4), groundY + h * 0.66, torsoZ - d * 0.03]);
        wrist = clampArm([torsoX + sideSign * (defaultShoulderOffset + (maxArmX - defaultShoulderOffset) * 0.72), groundY + h * 0.54, torsoZ]);
        fingers = clampArm([torsoX + sideSign * maxArmX, groundY + h * 0.49, torsoZ]);
        thumb = clampArm([(wrist[0] + fingers[0]) * 0.5, wrist[1] - h * 0.014, torsoZ + Math.min(d * 0.12, h * 0.025)]);
      }
    } else {
      // Narrow / arms-against-body fallback
      const isWide = w > h * 0.68;
      const maxPalmSpan = clampNum(Math.min(outerBound * 0.86, h * 0.42), defaultShoulderOffset + h * 0.04, outerBound - inset);
      shoulder = clampGlobal(seedShoulder);
      elbow = clampGlobal([
        torsoX + sideSign * (defaultShoulderOffset + (maxPalmSpan - defaultShoulderOffset) * 0.42),
        groundY + h * (isWide ? 0.79 : 0.66),
        torsoZ - d * 0.03,
      ]);
      wrist = clampGlobal([
        torsoX + sideSign * (defaultShoulderOffset + (maxPalmSpan - defaultShoulderOffset) * 0.78),
        groundY + h * (isWide ? 0.78 : 0.53),
        torsoZ,
      ]);
      fingers = clampGlobal([
        torsoX + sideSign * maxPalmSpan,
        groundY + h * (isWide ? 0.775 : 0.48),
        torsoZ,
      ]);
      thumb = clampGlobal([
        (wrist[0] + fingers[0]) * 0.5,
        wrist[1] - h * 0.014,
        torsoZ + Math.min(d * 0.14, h * 0.03),
      ]);
    }

    return [
      { id: `shoulder_${sideLabel}`, name: `Shoulder_${sideCap}`, parentId: 'chest', depth: 4, position: clampGlobal(shoulder), group: armGroup },
      { id: `elbow_${sideLabel}`, name: `Elbow_${sideCap}`, parentId: `shoulder_${sideLabel}`, depth: 5, position: elbow, group: armGroup },
      { id: `wrist_${sideLabel}`, name: `Wrist_${sideCap}`, parentId: `elbow_${sideLabel}`, depth: 6, position: wrist, group: armGroup },
      { id: `thumb_${sideLabel}`, name: `Thumb_${sideCap}`, parentId: `wrist_${sideLabel}`, depth: 7, position: thumb, group: armGroup },
      { id: `fingers_${sideLabel}`, name: `Fingers_${sideCap}`, parentId: `wrist_${sideLabel}`, depth: 7, position: fingers, group: armGroup },
    ] as AutoRigJointDef[];
  };

  // 4. Leg center fitting per side (hip -> knee -> ankle -> grounded toe)
  const fitLegSide = (sideSign: 1 | -1) => {
    const sideLabel = sideSign > 0 ? 'l' : 'r';
    const sideCap = sideSign > 0 ? 'L' : 'R';
    const legGroup = sideSign > 0 ? 'leftLeg' : 'rightLeg';

    const legPts: Vec3Tuple[] = [];
    let lMinX = Infinity;
    let lMaxX = -Infinity;
    let lMinZ = Infinity;
    let lMaxZ = -Infinity;

    for (let i = 0; i < count; i++) {
      const x = samples[i * 3];
      const y = samples[i * 3 + 1];
      const z = samples[i * 3 + 2];
      const dx = sideSign * (x - torsoX);
      if (y >= groundY && y <= groundY + h * 0.5 && dx > h * 0.008) {
        legPts.push([x, y, z]);
        if (x < lMinX) lMinX = x;
        if (x > lMaxX) lMaxX = x;
        if (z < lMinZ) lMinZ = z;
        if (z > lMaxZ) lMaxZ = z;
      }
    }

    const fallbackX = torsoX + sideSign * clampNum(torsoHalfW * 0.58, h * 0.045, h * 0.1);
    const sliceLegXZ = (yMin: number, yMax: number, fx: number, fz: number): [number, number] => {
      let sx = 0;
      let sz = 0;
      let sn = 0;
      for (const pt of legPts) {
        if (pt[1] >= yMin && pt[1] <= yMax) {
          sx += pt[0];
          sz += pt[2];
          sn++;
        }
      }
      if (sn >= 3) {
        return [sx / sn, sz / sn];
      }
      return [fx, fz];
    };

    const [hipXRaw, hipZRaw] = sliceLegXZ(groundY + h * 0.43, groundY + h * 0.5, fallbackX, torsoZ);
    const hipOffset = clampNum(
      sideSign * (hipXRaw - torsoX),
      h * 0.035,
      Math.max(torsoHalfW * 0.9, h * 0.09)
    );
    const hip: Vec3Tuple = clampGlobal([
      torsoX + sideSign * hipOffset,
      groundY + h * 0.48,
      hipZRaw,
    ]);

    const [kneeXRaw, kneeZRaw] = sliceLegXZ(groundY + h * 0.22, groundY + h * 0.3, hip[0], torsoZ + d * 0.02);
    const knee: Vec3Tuple = clampGlobal([kneeXRaw, groundY + h * 0.26, kneeZRaw]);

    const [ankleXRaw, ankleZRaw] = sliceLegXZ(groundY + h * 0.035, groundY + h * 0.095, knee[0], torsoZ);
    const ankle: Vec3Tuple = clampGlobal([ankleXRaw, groundY + h * 0.06, ankleZRaw]);

    // Foot front extent for toe placement aligned cleanly to ground plane
    const footZs: number[] = [];
    for (const pt of legPts) {
      if (pt[1] <= groundY + h * 0.065) {
        footZs.push(pt[2]);
      }
    }
    footZs.sort((a, b) => a - b);
    const footMaxZ =
      footZs.length >= 4
        ? percentile(footZs, 0.94)
        : Number.isFinite(lMaxZ)
        ? lMaxZ
        : torsoZ + Math.min(d * 0.3, h * 0.09);
    const toeZ = clampNum(
      ankle[2] + (footMaxZ - ankle[2]) * 0.78,
      ankle[2] + h * 0.015,
      maxZ - inset
    );
    const toeX = Number.isFinite(lMinX)
      ? clampNum(ankle[0], lMinX + inset * 0.5, lMaxX - inset * 0.5)
      : ankle[0];
    const toeY = groundY + Math.max(0.012, h * 0.012);
    const toe: Vec3Tuple = clampGlobal([toeX, toeY, toeZ]);

    return [
      { id: `hip_${sideLabel}`, name: `Hip_${sideCap}`, parentId: 'hips', depth: 2, position: hip, group: legGroup },
      { id: `knee_${sideLabel}`, name: `Knee_${sideCap}`, parentId: `hip_${sideLabel}`, depth: 3, position: knee, group: legGroup },
      { id: `ankle_${sideLabel}`, name: `Ankle_${sideCap}`, parentId: `knee_${sideLabel}`, depth: 4, position: ankle, group: legGroup },
      { id: `toe_${sideLabel}`, name: `Toe_${sideCap}`, parentId: `ankle_${sideLabel}`, depth: 5, position: toe, group: legGroup },
    ] as AutoRigJointDef[];
  };

  // Assemble core (strictly along torso X/Z midline), head, arms, and legs
  const spineY = groundY + h * 0.61;
  const chestY = groundY + h * 0.73;
  const hipsY = groundY + h * 0.5;

  return [
    { id: 'root', name: 'Root', parentId: null, depth: 0, position: [r3(torsoX), r3(groundY), r3(torsoZ)], group: 'core' },
    { id: 'hips', name: 'Hips', parentId: 'root', depth: 1, position: [r3(torsoX), r3(hipsY), r3(torsoZ)], group: 'core' },
    { id: 'spine', name: 'Spine', parentId: 'hips', depth: 2, position: [r3(torsoX), r3(spineY), r3(torsoZ)], group: 'core' },
    { id: 'chest', name: 'Chest', parentId: 'spine', depth: 3, position: [r3(torsoX), r3(chestY), r3(torsoZ)], group: 'core' },

    { id: 'neck', name: 'Neck', parentId: 'chest', depth: 4, position: [r3(torsoX), r3(neckY), r3(torsoZ)], group: 'head' },
    { id: 'head', name: 'Head', parentId: 'neck', depth: 5, position: [r3(torsoX), r3(headY), r3(torsoZ)], group: 'head' },
    { id: 'jaw', name: 'Jaw', parentId: 'head', depth: 6, position: clampGlobal([torsoX, jawY, torsoZ + (headFrontZ - torsoZ) * 0.72]), group: 'head' },
    { id: 'eye_l', name: 'Eye_L', parentId: 'head', depth: 6, position: clampGlobal([torsoX + eyeX, eyeY, headFrontZ]), group: 'head' },
    { id: 'eye_r', name: 'Eye_R', parentId: 'head', depth: 6, position: clampGlobal([torsoX - eyeX, eyeY, headFrontZ]), group: 'head' },

    ...fitArmSide(1),
    ...fitArmSide(-1),
    ...fitLegSide(1),
    ...fitLegSide(-1),
  ];
}

function swapLeftRightToken(text: string): string | null {
  // Trailing separator L/R: _l/_r, .L/.R, -l/-r
  const sepEnd = text.match(/([_.-])(l|r)$/i);
  if (sepEnd) {
    const sep = sepEnd[1];
    const side = sepEnd[2];
    const swapped =
      side === 'l' ? 'r' : side === 'L' ? 'R' : side === 'r' ? 'l' : 'L';
    return text.slice(0, -sepEnd[0].length) + sep + swapped;
  }

  // Embedded Left/Right token (e.g. LeftArm, mixamorig:RightShoulder, arm_left_01)
  if (/(^|[_.:-\s])left(?=[_.:-\s0-9A-Z]|$)/i.test(text)) {
    return text.replace(/(^|[_.:-\s])(left)(?=[_.:-\s0-9A-Z]|$)/i, (_m, p, tok) => {
      const rep = tok === 'LEFT' ? 'RIGHT' : tok === 'Left' ? 'Right' : 'right';
      return `${p}${rep}`;
    });
  }
  if (/(^|[_.:-\s])right(?=[_.:-\s0-9A-Z]|$)/i.test(text)) {
    return text.replace(/(^|[_.:-\s])(right)(?=[_.:-\s0-9A-Z]|$)/i, (_m, p, tok) => {
      const rep = tok === 'RIGHT' ? 'LEFT' : tok === 'Right' ? 'Left' : 'left';
      return `${p}${rep}`;
    });
  }

  // Embedded _L_ / _R_ or .L. / .R.
  const midMatch = text.match(/([_.-])(l|r)([_.-])/i);
  if (midMatch && midMatch.index !== undefined) {
    const side = midMatch[2];
    const swapped =
      side === 'l' ? 'r' : side === 'L' ? 'R' : side === 'r' ? 'l' : 'L';
    return (
      text.slice(0, midMatch.index) +
      midMatch[1] +
      swapped +
      midMatch[3] +
      text.slice(midMatch.index + midMatch[0].length)
    );
  }

  return null;
}

export function getJointSide(joint: AutoRigJointDef): 'L' | 'R' | 'C' {
  if (joint.group === 'leftArm' || joint.group === 'leftLeg') return 'L';
  if (joint.group === 'rightArm' || joint.group === 'rightLeg') return 'R';
  if (/([_.-]l$|left)/i.test(joint.id) || /([_.-]l$|left)/i.test(joint.name)) {
    return 'L';
  }
  if (/([_.-]r$|right)/i.test(joint.id) || /([_.-]r$|right)/i.test(joint.name)) {
    return 'R';
  }
  return 'C';
}

export function getMirroredJointId(
  jointId: string,
  joints?: AutoRigJointDef[]
): string | null {
  const direct = swapLeftRightToken(jointId);
  if (direct) {
    if (!joints || joints.some((j) => j.id === direct)) return direct;
  }
  if (joints) {
    const src = joints.find((j) => j.id === jointId);
    if (src) {
      const swappedName = swapLeftRightToken(src.name);
      if (swappedName) {
        const match = joints.find(
          (j) => j.id !== jointId && j.name.toLowerCase() === swappedName.toLowerCase()
        );
        if (match) return match.id;
      }
    }
  }
  return null;
}

export function findMirroredBoneId(
  boneId: string,
  bones: BoneInfo[]
): string | null {
  const src = bones.find((b) => b.id === boneId);
  if (!src) return null;
  const swappedName = swapLeftRightToken(src.name);
  if (swappedName) {
    const match = bones.find(
      (b) => b.id !== boneId && b.name.toLowerCase() === swappedName.toLowerCase()
    );
    if (match) return match.id;
  }
  const swappedId = swapLeftRightToken(boneId);
  if (swappedId) {
    const match = bones.find((b) => b.id === swappedId);
    if (match) return match.id;
  }
  return null;
}

export type SymmetrizeDirection = 'leftToRight' | 'rightToLeft' | 'average';

/**
 * Snap mismatched left/right joint markers symmetrically across the character's X axis.
 * Core/center joints without a mirrored pair are centered cleanly onto X = centerX.
 */
export function symmetrizeJoints(
  joints: AutoRigJointDef[],
  direction: SymmetrizeDirection = 'leftToRight'
): AutoRigJointDef[] {
  const root = joints.find((j) => j.id === 'root');
  const hips = joints.find((j) => j.id === 'hips');
  const centerX = root ? root.position[0] : hips ? hips.position[0] : 0;

  const byId = new Map<string, AutoRigJointDef>();
  for (const j of joints) byId.set(j.id, j);

  const updates = new Map<string, Vec3Tuple>();

  for (const j of joints) {
    const mirrorId = getMirroredJointId(j.id, joints);
    if (!mirrorId || !byId.has(mirrorId)) {
      updates.set(j.id, [r3(centerX), j.position[1], j.position[2]]);
      continue;
    }

    const side = getJointSide(j);
    const partner = byId.get(mirrorId)!;

    if (direction === 'leftToRight') {
      if (side === 'L') {
        const p = j.position;
        updates.set(j.id, [r3(p[0]), r3(p[1]), r3(p[2])]);
        updates.set(partner.id, [r3(2 * centerX - p[0]), r3(p[1]), r3(p[2])]);
      }
    } else if (direction === 'rightToLeft') {
      if (side === 'R') {
        const p = j.position;
        updates.set(j.id, [r3(p[0]), r3(p[1]), r3(p[2])]);
        updates.set(partner.id, [r3(2 * centerX - p[0]), r3(p[1]), r3(p[2])]);
      }
    } else {
      // Average both sides symmetrically
      if (side === 'L') {
        const lp = j.position;
        const rp = partner.position;
        const avgAbsX = Math.abs(lp[0] - centerX) * 0.5 + Math.abs(rp[0] - centerX) * 0.5;
        const signL = lp[0] >= centerX ? 1 : -1;
        const avgY = (lp[1] + rp[1]) * 0.5;
        const avgZ = (lp[2] + rp[2]) * 0.5;
        updates.set(j.id, [r3(centerX + signL * avgAbsX), r3(avgY), r3(avgZ)]);
        updates.set(partner.id, [r3(centerX - signL * avgAbsX), r3(avgY), r3(avgZ)]);
      }
    }
  }

  return joints.map((j) => {
    const nextPos = updates.get(j.id);
    return nextPos ? { ...j, position: nextPos } : j;
  });
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (abLenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  const dz = pz - (az + abz * t);
  return dx * dx + dy * dy + dz * dz;
}

interface CreasePlane {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
  /** Half-width of the smoothstep hinge seam along this plane */
  halfWidth: number;
}

interface AxisSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
}

interface ChainEntry {
  boneIndex: number;
  creaseToNext: CreasePlane | null;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-7) return x >= edge0 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

function signedAlong(c: CreasePlane, px: number, py: number, pz: number): number {
  return (px - c.ox) * c.dx + (py - c.oy) * c.dy + (pz - c.oz) * c.dz;
}

function minDistToSegments(
  segs: AxisSegment[],
  px: number,
  py: number,
  pz: number
): number {
  let bestSq = Infinity;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const dSq = pointToSegmentDistSq(px, py, pz, s.ax, s.ay, s.az, s.bx, s.by, s.bz);
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

function jointDist(a: AutoRigJointDef | undefined, b: AutoRigJointDef | undefined): number {
  if (!a || !b) return 0.1;
  return Math.hypot(
    b.position[0] - a.position[0],
    b.position[1] - a.position[1],
    b.position[2] - a.position[2]
  );
}

/**
 * Assign rigid bone ownership along an ordered proximal -> distal chain.
 * Outside each narrow crease plane band [-halfWidth, +halfWidth], the vertex
 * receives 100% rigid weight (1.0) on a single bone so limbs bend like real
 * jointed bones instead of collapsing into a slime/U-shape.
 */
function evaluateRigidChain(
  chain: ChainEntry[],
  px: number,
  py: number,
  pz: number
): Array<{ idx: number; w: number }> {
  if (chain.length === 0) return [{ idx: 0, w: 1 }];
  if (chain.length === 1) return [{ idx: chain[0].boneIndex, w: 1 }];

  for (let i = 0; i < chain.length - 1; i++) {
    const curr = chain[i];
    const next = chain[i + 1];
    const crease = curr.creaseToNext;
    if (!crease) continue;

    const s = signedAlong(crease, px, py, pz);
    const hw = crease.halfWidth;
    if (s <= -hw) {
      return [{ idx: curr.boneIndex, w: 1 }];
    }
    if (s < hw) {
      const u = smoothstep(-hw, hw, s);
      const wCurr = 1 - u;
      const wNext = u;
      if (wNext < 0.02) return [{ idx: curr.boneIndex, w: 1 }];
      if (wCurr < 0.02) return [{ idx: next.boneIndex, w: 1 }];
      return [
        { idx: curr.boneIndex, w: wCurr },
        { idx: next.boneIndex, w: wNext },
      ];
    }
  }

  return [{ idx: chain[chain.length - 1].boneIndex, w: 1 }];
}

function buildBisectorCrease(
  prevJ: AutoRigJointDef | undefined,
  jointJ: AutoRigJointDef | undefined,
  nextJ: AutoRigJointDef | undefined,
  halfWidth: number
): CreasePlane | null {
  if (!jointJ || (!prevJ && !nextJ)) return null;
  const dir = new THREE.Vector3();
  if (prevJ && nextJ) {
    const d1 = new THREE.Vector3(
      jointJ.position[0] - prevJ.position[0],
      jointJ.position[1] - prevJ.position[1],
      jointJ.position[2] - prevJ.position[2]
    );
    const d2 = new THREE.Vector3(
      nextJ.position[0] - jointJ.position[0],
      nextJ.position[1] - jointJ.position[1],
      nextJ.position[2] - jointJ.position[2]
    );
    if (d1.lengthSq() > 1e-8) d1.normalize();
    if (d2.lengthSq() > 1e-8) d2.normalize();
    dir.addVectors(d1, d2);
    if (dir.lengthSq() < 1e-6) {
      dir.copy(d2.lengthSq() > 1e-8 ? d2 : d1);
    }
    if (dir.lengthSq() < 1e-8) return null;
    dir.normalize();
  } else if (prevJ) {
    dir.set(
      jointJ.position[0] - prevJ.position[0],
      jointJ.position[1] - prevJ.position[1],
      jointJ.position[2] - prevJ.position[2]
    );
    if (dir.lengthSq() < 1e-8) return null;
    dir.normalize();
  } else if (nextJ) {
    dir.set(
      nextJ.position[0] - jointJ.position[0],
      nextJ.position[1] - jointJ.position[1],
      nextJ.position[2] - jointJ.position[2]
    );
    if (dir.lengthSq() < 1e-8) return null;
    dir.normalize();
  }
  return {
    ox: jointJ.position[0],
    oy: jointJ.position[1],
    oz: jointJ.position[2],
    dx: dir.x,
    dy: dir.y,
    dz: dir.z,
    halfWidth: Math.max(0.0008, halfWidth),
  };
}

function buildHorizontalOutwardCrease(
  originJ: AutoRigJointDef | undefined,
  fromJ: AutoRigJointDef | undefined,
  sideSign: 1 | -1,
  halfWidth: number
): CreasePlane | null {
  if (!originJ) return null;
  let dx = fromJ ? originJ.position[0] - fromJ.position[0] : sideSign;
  let dz = fromJ ? originJ.position[2] - fromJ.position[2] : 0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) {
    dx = sideSign;
    dz = 0;
  } else {
    dx /= len;
    dz /= len;
  }
  return {
    ox: originJ.position[0],
    oy: originJ.position[1],
    oz: originJ.position[2],
    dx,
    dy: 0,
    dz,
    halfWidth: Math.max(0.001, halfWidth),
  };
}

/**
 * Generates a real Three.js Bone/Skeleton hierarchy from editable joint guides
 * and binds crisp, anatomically-isolated rigid-hinge skin weights onto each mesh
 * (falling back cleanly to proxy/bone parenting if a mesh cannot be skinned).
 */
export function buildBoundRigOnClone(
  wrapper: THREE.Group,
  joints: AutoRigJointDef[],
  skinFalloff = 3.0,
  smoothWristAnkle = true
): {
  bindingMode: 'skinned' | 'proxy';
  bones: BoneInfo[];
} {
  // 1. Build THREE.Bone hierarchy inside wrapper local space
  const boneById = new Map<string, THREE.Bone>();
  const jointById = new Map<string, AutoRigJointDef>();
  const boneIndexById = new Map<string, number>();
  const orderedBones: THREE.Bone[] = [];

  joints.forEach((j, idx) => {
    jointById.set(j.id, j);
    boneIndexById.set(j.id, idx);
  });

  for (const j of joints) {
    const bone = new THREE.Bone();
    bone.name = j.name;
    bone.userData.boneId = j.id;
    bone.userData.boneName = j.name;
    bone.userData.restRotation = [0, 0, 0] as Vec3Tuple;

    const parentDef = j.parentId ? jointById.get(j.parentId) : null;
    const parentBone = j.parentId ? boneById.get(j.parentId) : null;
    if (parentBone && parentDef) {
      bone.position.set(
        j.position[0] - parentDef.position[0],
        j.position[1] - parentDef.position[1],
        j.position[2] - parentDef.position[2]
      );
      parentBone.add(bone);
    } else {
      bone.position.set(j.position[0], j.position[1], j.position[2]);
      wrapper.add(bone);
    }
    bone.userData.restPosition = [
      Number(bone.position.x.toFixed(4)),
      Number(bone.position.y.toFixed(4)),
      Number(bone.position.z.toFixed(4)),
    ] as Vec3Tuple;

    boneById.set(j.id, bone);
    orderedBones.push(bone);
  }

  wrapper.updateMatrixWorld(true);

  const skeleton = new THREE.Skeleton(orderedBones);

  // Measure overall character proportions for scale-aware zones & hinges
  const rootJ = jointById.get('root');
  const hipsJ = jointById.get('hips');
  const spineJ = jointById.get('spine');
  const chestJ = jointById.get('chest');
  const neckJ = jointById.get('neck');
  const headJ = jointById.get('head');
  const jawJ = jointById.get('jaw');
  const eyeLJ = jointById.get('eye_l');
  const eyeRJ = jointById.get('eye_r');

  const shoulderLJ = jointById.get('shoulder_l');
  const elbowLJ = jointById.get('elbow_l');
  const wristLJ = jointById.get('wrist_l');
  const thumbLJ = jointById.get('thumb_l');
  const fingersLJ = jointById.get('fingers_l');

  const shoulderRJ = jointById.get('shoulder_r');
  const elbowRJ = jointById.get('elbow_r');
  const wristRJ = jointById.get('wrist_r');
  const thumbRJ = jointById.get('thumb_r');
  const fingersRJ = jointById.get('fingers_r');

  const hipLJ = jointById.get('hip_l');
  const kneeLJ = jointById.get('knee_l');
  const ankleLJ = jointById.get('ankle_l');
  const toeLJ = jointById.get('toe_l');

  const hipRJ = jointById.get('hip_r');
  const kneeRJ = jointById.get('knee_r');
  const ankleRJ = jointById.get('ankle_r');
  const toeRJ = jointById.get('toe_r');

  const centerX = rootJ ? rootJ.position[0] : hipsJ ? hipsJ.position[0] : 0;
  const charHeight = Math.max(
    0.5,
    (headJ ? headJ.position[1] : 1.45) - (rootJ ? rootJ.position[1] : 0)
  );
  const hipsY = hipsJ ? hipsJ.position[1] : charHeight * 0.51;
  const neckY = neckJ ? neckJ.position[1] : charHeight * 0.82;
  const headZ = headJ ? headJ.position[2] : 0;
  const headCenterX = headJ ? headJ.position[0] : centerX;

  const shoulderSpanHalf =
    shoulderLJ && shoulderRJ
      ? Math.max(0.08, Math.abs(shoulderLJ.position[0] - shoulderRJ.position[0]) * 0.5)
      : charHeight * 0.14;
  // Wide enough to protect the entire head/ears/hair, narrow enough to never swallow raised shoulders
  const headMaxWidth = Math.max(
    charHeight * 0.1,
    Math.min(shoulderSpanHalf * 0.92, charHeight * 0.16)
  );

  // Map skinFalloff slider (1.5 soft -> 3.0 crisp default -> 5.0 pure mechanical hinge)
  const stiffnessT = Math.max(0, Math.min(1, (skinFalloff - 1.5) / 3.5));
  const rawLimbHinge = charHeight * (0.0005 + 0.016 * Math.pow(1 - stiffnessT, 2.5));
  const rawTorsoHinge = charHeight * (0.002 + 0.02 * Math.pow(1 - stiffnessT, 2.2));

  const clampHinge = (raw: number, segLenA: number, segLenB: number) =>
    Math.max(0.0008, Math.min(raw, Math.min(segLenA, segLenB) * 0.25));

  // Helper to push an axis segment for zone distance comparison
  const makeSeg = (
    a: AutoRigJointDef | undefined,
    b: AutoRigJointDef | undefined
  ): AxisSegment | null => {
    if (!a || !b) return null;
    return {
      ax: a.position[0],
      ay: a.position[1],
      az: a.position[2],
      bx: b.position[0],
      by: b.position[1],
      bz: b.position[2],
    };
  };

  // Build anatomical zone axis sets
  const torsoSegs: AxisSegment[] = [];
  const pushIf = (arr: AxisSegment[], seg: AxisSegment | null) => {
    if (seg) arr.push(seg);
  };
  pushIf(torsoSegs, makeSeg(hipsJ, spineJ));
  pushIf(torsoSegs, makeSeg(spineJ, chestJ));
  pushIf(torsoSegs, makeSeg(chestJ, neckJ));

  const leftArmSegs: AxisSegment[] = [];
  pushIf(leftArmSegs, makeSeg(shoulderLJ, elbowLJ));
  pushIf(leftArmSegs, makeSeg(elbowLJ, wristLJ));
  pushIf(leftArmSegs, makeSeg(wristLJ, fingersLJ));
  pushIf(leftArmSegs, makeSeg(wristLJ, thumbLJ));

  const rightArmSegs: AxisSegment[] = [];
  pushIf(rightArmSegs, makeSeg(shoulderRJ, elbowRJ));
  pushIf(rightArmSegs, makeSeg(elbowRJ, wristRJ));
  pushIf(rightArmSegs, makeSeg(wristRJ, fingersRJ));
  pushIf(rightArmSegs, makeSeg(wristRJ, thumbRJ));

  const leftLegSegs: AxisSegment[] = [];
  pushIf(leftLegSegs, makeSeg(hipLJ, kneeLJ));
  pushIf(leftLegSegs, makeSeg(kneeLJ, ankleLJ));
  pushIf(leftLegSegs, makeSeg(ankleLJ, toeLJ));

  const rightLegSegs: AxisSegment[] = [];
  pushIf(rightLegSegs, makeSeg(hipRJ, kneeRJ));
  pushIf(rightLegSegs, makeSeg(kneeRJ, ankleRJ));
  pushIf(rightLegSegs, makeSeg(ankleRJ, toeRJ));

  // Precompute bone indices
  const idxHips = boneIndexById.get('hips') ?? 0;
  const idxSpine = boneIndexById.get('spine') ?? idxHips;
  const idxChest = boneIndexById.get('chest') ?? idxSpine;
  const idxNeck = boneIndexById.get('neck') ?? idxChest;
  const idxHead = boneIndexById.get('head') ?? idxNeck;
  const idxJaw = boneIndexById.get('jaw');
  const idxEyeL = boneIndexById.get('eye_l');
  const idxEyeR = boneIndexById.get('eye_r');

  const idxShoulderL = boneIndexById.get('shoulder_l');
  const idxElbowL = boneIndexById.get('elbow_l');
  const idxWristL = boneIndexById.get('wrist_l');
  const idxThumbL = boneIndexById.get('thumb_l');

  const idxShoulderR = boneIndexById.get('shoulder_r');
  const idxElbowR = boneIndexById.get('elbow_r');
  const idxWristR = boneIndexById.get('wrist_r');
  const idxThumbR = boneIndexById.get('thumb_r');

  const idxHipL = boneIndexById.get('hip_l');
  const idxKneeL = boneIndexById.get('knee_l');
  const idxAnkleL = boneIndexById.get('ankle_l');

  const idxHipR = boneIndexById.get('hip_r');
  const idxKneeR = boneIndexById.get('knee_r');
  const idxAnkleR = boneIndexById.get('ankle_r');

  // Precompute rigid crease-plane chains for every anatomical limb/region
  const torsoChain: ChainEntry[] = [];
  if (boneIndexById.has('hips')) {
    torsoChain.push({
      boneIndex: idxHips,
      creaseToNext: buildBisectorCrease(
        hipsJ,
        spineJ,
        chestJ,
        clampHinge(rawTorsoHinge, jointDist(hipsJ, spineJ), jointDist(spineJ, chestJ))
      ),
    });
  }
  if (boneIndexById.has('spine')) {
    torsoChain.push({
      boneIndex: idxSpine,
      creaseToNext: buildBisectorCrease(
        spineJ,
        chestJ,
        neckJ,
        clampHinge(rawTorsoHinge, jointDist(spineJ, chestJ), jointDist(chestJ, neckJ))
      ),
    });
  }
  if (boneIndexById.has('chest')) {
    torsoChain.push({
      boneIndex: idxChest,
      creaseToNext: buildBisectorCrease(
        chestJ,
        neckJ,
        headJ,
        clampHinge(rawTorsoHinge * 0.75, jointDist(chestJ, neckJ), jointDist(neckJ, headJ))
      ),
    });
  }
  if (boneIndexById.has('neck')) {
    torsoChain.push({
      boneIndex: idxNeck,
      creaseToNext: buildBisectorCrease(
        neckJ,
        headJ,
        undefined,
        clampHinge(rawLimbHinge * 0.9, jointDist(neckJ, headJ), charHeight * 0.1)
      ),
    });
  }
  if (boneIndexById.has('head')) {
    torsoChain.push({ boneIndex: idxHead, creaseToNext: null });
  }

  const leftArmChain: ChainEntry[] = [];
  const shoulderCreaseL = buildHorizontalOutwardCrease(
    shoulderLJ,
    chestJ,
    1,
    clampHinge(rawTorsoHinge * 0.85, shoulderSpanHalf, jointDist(shoulderLJ, elbowLJ))
  );
  if (idxShoulderL !== undefined) {
    leftArmChain.push({
      boneIndex: idxShoulderL,
      creaseToNext: buildBisectorCrease(
        shoulderLJ,
        elbowLJ,
        wristLJ,
        clampHinge(rawLimbHinge, jointDist(shoulderLJ, elbowLJ), jointDist(elbowLJ, wristLJ))
      ),
    });
  }
  if (idxElbowL !== undefined) {
    const wristHalf = smoothWristAnkle
      ? Math.max(rawLimbHinge * 2.4, charHeight * 0.015)
      : rawLimbHinge;
    leftArmChain.push({
      boneIndex: idxElbowL,
      creaseToNext: buildBisectorCrease(
        elbowLJ,
        wristLJ,
        fingersLJ,
        Math.max(
          0.001,
          Math.min(wristHalf, Math.min(jointDist(elbowLJ, wristLJ), jointDist(wristLJ, fingersLJ)) * (smoothWristAnkle ? 0.34 : 0.25))
        )
      ),
    });
  }
  if (idxWristL !== undefined) {
    leftArmChain.push({ boneIndex: idxWristL, creaseToNext: null });
  }

  const rightArmChain: ChainEntry[] = [];
  const shoulderCreaseR = buildHorizontalOutwardCrease(
    shoulderRJ,
    chestJ,
    -1,
    clampHinge(rawTorsoHinge * 0.85, shoulderSpanHalf, jointDist(shoulderRJ, elbowRJ))
  );
  if (idxShoulderR !== undefined) {
    rightArmChain.push({
      boneIndex: idxShoulderR,
      creaseToNext: buildBisectorCrease(
        shoulderRJ,
        elbowRJ,
        wristRJ,
        clampHinge(rawLimbHinge, jointDist(shoulderRJ, elbowRJ), jointDist(elbowRJ, wristRJ))
      ),
    });
  }
  if (idxElbowR !== undefined) {
    const wristHalf = smoothWristAnkle
      ? Math.max(rawLimbHinge * 2.4, charHeight * 0.015)
      : rawLimbHinge;
    rightArmChain.push({
      boneIndex: idxElbowR,
      creaseToNext: buildBisectorCrease(
        elbowRJ,
        wristRJ,
        fingersRJ,
        Math.max(
          0.001,
          Math.min(wristHalf, Math.min(jointDist(elbowRJ, wristRJ), jointDist(wristRJ, fingersRJ)) * (smoothWristAnkle ? 0.34 : 0.25))
        )
      ),
    });
  }
  if (idxWristR !== undefined) {
    rightArmChain.push({ boneIndex: idxWristR, creaseToNext: null });
  }

  const leftLegChain: ChainEntry[] = [];
  const hipCreaseL = buildBisectorCrease(
    hipsJ,
    hipLJ,
    kneeLJ,
    clampHinge(rawTorsoHinge * 0.85, jointDist(hipsJ, hipLJ), jointDist(hipLJ, kneeLJ))
  );
  if (idxHipL !== undefined) {
    leftLegChain.push({
      boneIndex: idxHipL,
      creaseToNext: buildBisectorCrease(
        hipLJ,
        kneeLJ,
        ankleLJ,
        clampHinge(rawLimbHinge, jointDist(hipLJ, kneeLJ), jointDist(kneeLJ, ankleLJ))
      ),
    });
  }
  if (idxKneeL !== undefined) {
    const ankleHalf = smoothWristAnkle
      ? Math.max(rawLimbHinge * 2.4, charHeight * 0.016)
      : rawLimbHinge;
    leftLegChain.push({
      boneIndex: idxKneeL,
      creaseToNext: buildBisectorCrease(
        kneeLJ,
        ankleLJ,
        toeLJ,
        Math.max(
          0.001,
          Math.min(ankleHalf, Math.min(jointDist(kneeLJ, ankleLJ), jointDist(ankleLJ, toeLJ)) * (smoothWristAnkle ? 0.34 : 0.25))
        )
      ),
    });
  }
  if (idxAnkleL !== undefined) {
    leftLegChain.push({ boneIndex: idxAnkleL, creaseToNext: null });
  }

  const rightLegChain: ChainEntry[] = [];
  const hipCreaseR = buildBisectorCrease(
    hipsJ,
    hipRJ,
    kneeRJ,
    clampHinge(rawTorsoHinge * 0.85, jointDist(hipsJ, hipRJ), jointDist(hipRJ, kneeRJ))
  );
  if (idxHipR !== undefined) {
    rightLegChain.push({
      boneIndex: idxHipR,
      creaseToNext: buildBisectorCrease(
        hipRJ,
        kneeRJ,
        ankleRJ,
        clampHinge(rawLimbHinge, jointDist(hipRJ, kneeRJ), jointDist(kneeRJ, ankleRJ))
      ),
    });
  }
  if (idxKneeR !== undefined) {
    const ankleHalf = smoothWristAnkle
      ? Math.max(rawLimbHinge * 2.4, charHeight * 0.016)
      : rawLimbHinge;
    rightLegChain.push({
      boneIndex: idxKneeR,
      creaseToNext: buildBisectorCrease(
        kneeRJ,
        ankleRJ,
        toeRJ,
        Math.max(
          0.001,
          Math.min(ankleHalf, Math.min(jointDist(kneeRJ, ankleRJ), jointDist(ankleRJ, toeRJ)) * (smoothWristAnkle ? 0.34 : 0.25))
        )
      ),
    });
  }
  if (idxAnkleR !== undefined) {
    rightLegChain.push({ boneIndex: idxAnkleR, creaseToNext: null });
  }

  // Tight optional radius pockets for facial/thumb leaf tips
  const eyeMaxR = Math.max(0.016, charHeight * 0.017);
  const jawMaxR = Math.max(0.022, charHeight * 0.028);
  const thumbMaxR = Math.max(0.018, charHeight * 0.022);

  // Collect standard non-skinned meshes inside wrapper
  const meshCandidates: THREE.Mesh[] = [];
  wrapper.traverse((child) => {
    if (
      (child as THREE.Mesh).isMesh &&
      !(child as THREE.SkinnedMesh).isSkinnedMesh &&
      !child.userData.isRigHelper &&
      !child.userData.isHelperProxy
    ) {
      meshCandidates.push(child as THREE.Mesh);
    }
  });

  const invWrapperMat = new THREE.Matrix4().copy(wrapper.matrixWorld).invert();
  const toWrapperMat = new THREE.Matrix4();
  const v = new THREE.Vector3();

  let skinnedCount = 0;

  try {
    for (const mesh of meshCandidates) {
      const srcGeo = mesh.geometry;
      const posAttr = srcGeo?.attributes?.position;
      if (!posAttr || posAttr.count === 0 || !mesh.parent) {
        continue;
      }

      const geo = srcGeo.clone();
      const count = posAttr.count;
      const skinIndices = new Uint16Array(count * 4);
      const skinWeights = new Float32Array(count * 4);

      toWrapperMat.multiplyMatrices(invWrapperMat, mesh.matrixWorld);

      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(toWrapperMat);
        const px = v.x;
        const py = v.y;
        const pz = v.z;

        let influences: Array<{ idx: number; w: number }>;

        // Step 1: Classify vertex strictly into one anatomical zone
        const horizFromHead = Math.hypot(px - headCenterX, (pz - headZ) * 0.85);
        const inHeadZone =
          py >= neckY - charHeight * 0.008 && horizFromHead <= headMaxWidth;

        if (inHeadZone) {
          // Head protection: arms, shoulders, legs, and lower torso NEVER touch head vertices
          const distNeck = neckJ
            ? Math.hypot(px - neckJ.position[0], py - neckJ.position[1], pz - neckJ.position[2])
            : Infinity;
          const distHead = headJ
            ? Math.hypot(px - headJ.position[0], py - headJ.position[1], pz - headJ.position[2])
            : 0;

          // Tight optional facial leaf pockets (only when well inside the head)
          if (idxEyeL !== undefined && eyeLJ) {
            const d = Math.hypot(px - eyeLJ.position[0], py - eyeLJ.position[1], pz - eyeLJ.position[2]);
            if (d <= eyeMaxR) {
              influences = [{ idx: idxEyeL, w: 1 }];
            } else if (idxEyeR !== undefined && eyeRJ && Math.hypot(px - eyeRJ.position[0], py - eyeRJ.position[1], pz - eyeRJ.position[2]) <= eyeMaxR) {
              influences = [{ idx: idxEyeR, w: 1 }];
            } else if (idxJaw !== undefined && jawJ && Math.hypot(px - jawJ.position[0], py - jawJ.position[1], pz - jawJ.position[2]) <= jawMaxR) {
              influences = [{ idx: idxJaw, w: 1 }];
            } else if (py < neckY + charHeight * 0.025 && distNeck < distHead) {
              influences = [{ idx: idxNeck, w: 1 }];
            } else {
              influences = [{ idx: idxHead, w: 1 }];
            }
          } else if (idxEyeR !== undefined && eyeRJ && Math.hypot(px - eyeRJ.position[0], py - eyeRJ.position[1], pz - eyeRJ.position[2]) <= eyeMaxR) {
            influences = [{ idx: idxEyeR, w: 1 }];
          } else if (idxJaw !== undefined && jawJ && Math.hypot(px - jawJ.position[0], py - jawJ.position[1], pz - jawJ.position[2]) <= jawMaxR) {
            influences = [{ idx: idxJaw, w: 1 }];
          } else if (py < neckY + charHeight * 0.025 && distNeck < distHead) {
            influences = [{ idx: idxNeck, w: 1 }];
          } else {
            influences = [{ idx: idxHead, w: 1 }];
          }
        } else {
          // Compare closest distance to each major limb chain vs torso axis
          const dTorso = torsoSegs.length > 0 ? minDistToSegments(torsoSegs, px, py, pz) : Infinity;
          const dArmL =
            leftArmSegs.length > 0 && px >= centerX - 0.01
              ? minDistToSegments(leftArmSegs, px, py, pz)
              : Infinity;
          const dArmR =
            rightArmSegs.length > 0 && px <= centerX + 0.01
              ? minDistToSegments(rightArmSegs, px, py, pz)
              : Infinity;
          const dLegL =
            leftLegSegs.length > 0 && px >= centerX - 0.008 && py <= hipsY + charHeight * 0.04
              ? minDistToSegments(leftLegSegs, px, py, pz)
              : Infinity;
          const dLegR =
            rightLegSegs.length > 0 && px <= centerX + 0.008 && py <= hipsY + charHeight * 0.04
              ? minDistToSegments(rightLegSegs, px, py, pz)
              : Infinity;

          const armLScore = dArmL;
          const armRScore = dArmR;
          const legLScore = dLegL;
          const legRScore = dLegR;
          const torsoScore = dTorso;

          const minScore = Math.min(armLScore, armRScore, legLScore, legRScore, torsoScore);

          if (minScore === armLScore && leftArmChain.length > 0) {
            // Left Arm zone — check optional thumb pocket first, otherwise rigid arm chain
            if (
              idxThumbL !== undefined &&
              thumbLJ &&
              idxWristL !== undefined &&
              Math.hypot(px - thumbLJ.position[0], py - thumbLJ.position[1], pz - thumbLJ.position[2]) <= thumbMaxR
            ) {
              influences = [{ idx: idxThumbL, w: 1 }];
            } else {
              influences = evaluateRigidChain(leftArmChain, px, py, pz);
              // Clean armpit seam between chest and shoulder_l (never affects elbow/wrist!)
              if (
                shoulderCreaseL &&
                influences.length === 1 &&
                influences[0].idx === idxShoulderL
              ) {
                const sSh = signedAlong(shoulderCreaseL, px, py, pz);
                if (sSh < shoulderCreaseL.halfWidth) {
                  const u = smoothstep(-shoulderCreaseL.halfWidth, shoulderCreaseL.halfWidth, sSh);
                  if (u <= 0.02) {
                    influences = [{ idx: idxChest, w: 1 }];
                  } else if (u < 0.98) {
                    influences = [
                      { idx: idxChest, w: 1 - u },
                      { idx: idxShoulderL, w: u },
                    ];
                  }
                }
              }
            }
          } else if (minScore === armRScore && rightArmChain.length > 0) {
            // Right Arm zone — check optional thumb pocket first, otherwise rigid arm chain
            if (
              idxThumbR !== undefined &&
              thumbRJ &&
              idxWristR !== undefined &&
              Math.hypot(px - thumbRJ.position[0], py - thumbRJ.position[1], pz - thumbRJ.position[2]) <= thumbMaxR
            ) {
              influences = [{ idx: idxThumbR, w: 1 }];
            } else {
              influences = evaluateRigidChain(rightArmChain, px, py, pz);
              if (
                shoulderCreaseR &&
                influences.length === 1 &&
                influences[0].idx === idxShoulderR
              ) {
                const sSh = signedAlong(shoulderCreaseR, px, py, pz);
                if (sSh < shoulderCreaseR.halfWidth) {
                  const u = smoothstep(-shoulderCreaseR.halfWidth, shoulderCreaseR.halfWidth, sSh);
                  if (u <= 0.02) {
                    influences = [{ idx: idxChest, w: 1 }];
                  } else if (u < 0.98) {
                    influences = [
                      { idx: idxChest, w: 1 - u },
                      { idx: idxShoulderR, w: u },
                    ];
                  }
                }
              }
            }
          } else if (minScore === legLScore && leftLegChain.length > 0) {
            influences = evaluateRigidChain(leftLegChain, px, py, pz);
            if (
              hipCreaseL &&
              influences.length === 1 &&
              influences[0].idx === idxHipL &&
              py >= hipsY - charHeight * 0.04
            ) {
              const sHip = signedAlong(hipCreaseL, px, py, pz);
              if (sHip < hipCreaseL.halfWidth) {
                const u = smoothstep(-hipCreaseL.halfWidth, hipCreaseL.halfWidth, sHip);
                if (u <= 0.02) {
                  influences = [{ idx: idxHips, w: 1 }];
                } else if (u < 0.98) {
                  influences = [
                    { idx: idxHips, w: 1 - u },
                    { idx: idxHipL, w: u },
                  ];
                }
              }
            }
          } else if (minScore === legRScore && rightLegChain.length > 0) {
            influences = evaluateRigidChain(rightLegChain, px, py, pz);
            if (
              hipCreaseR &&
              influences.length === 1 &&
              influences[0].idx === idxHipR &&
              py >= hipsY - charHeight * 0.04
            ) {
              const sHip = signedAlong(hipCreaseR, px, py, pz);
              if (sHip < hipCreaseR.halfWidth) {
                const u = smoothstep(-hipCreaseR.halfWidth, hipCreaseR.halfWidth, sHip);
                if (u <= 0.02) {
                  influences = [{ idx: idxHips, w: 1 }];
                } else if (u < 0.98) {
                  influences = [
                    { idx: idxHips, w: 1 - u },
                    { idx: idxHipR, w: u },
                  ];
                }
              }
            }
          } else {
            // Torso zone — rigid spine/chest/hips/neck segmentation
            influences = evaluateRigidChain(torsoChain, px, py, pz);
          }
        }

        // Normalize strictly to 1.0 across up to 4 slots with residual absorbed into slot 0
        let normSum = 0;
        for (let k = 0; k < influences.length; k++) {
          const w = Number.isFinite(influences[k].w) && influences[k].w > 0 ? influences[k].w : 0;
          influences[k].w = w;
          normSum += w;
        }
        if (normSum <= 1e-8) {
          influences = [{ idx: idxHips, w: 1 }];
          normSum = 1;
        }

        const base = i * 4;
        let running = 0;
        for (let k = 0; k < 4; k++) {
          if (k < influences.length) {
            skinIndices[base + k] = influences[k].idx;
            const nw = influences[k].w / normSum;
            skinWeights[base + k] = nw;
            running += nw;
          } else {
            skinIndices[base + k] = 0;
            skinWeights[base + k] = 0;
          }
        }
        const residual = 1 - running;
        if (Math.abs(residual) > 0) {
          skinWeights[base] = Math.max(0, skinWeights[base] + residual);
        }
      }

      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

      const skinnedMesh = new THREE.SkinnedMesh(geo, mesh.material);
      skinnedMesh.name = mesh.name;
      skinnedMesh.castShadow = mesh.castShadow;
      skinnedMesh.receiveShadow = mesh.receiveShadow;
      skinnedMesh.position.copy(mesh.position);
      skinnedMesh.rotation.copy(mesh.rotation);
      skinnedMesh.scale.copy(mesh.scale);
      skinnedMesh.userData = { ...mesh.userData };

      // Clone original material reference so shading switches stay isolated
      const orig = mesh.userData.originalMaterial as unknown;
      if (Array.isArray(orig)) {
        const valid = orig.filter(
          (m): m is THREE.Material => Boolean(m && typeof (m as THREE.Material).clone === 'function')
        );
        if (valid.length > 0) {
          skinnedMesh.userData.originalMaterial = valid.map((m) => m.clone());
        } else {
          delete skinnedMesh.userData.originalMaterial;
        }
      } else if (orig && typeof (orig as THREE.Material).clone === 'function') {
        skinnedMesh.userData.originalMaterial = (orig as THREE.Material).clone();
      } else if (mesh.material) {
        skinnedMesh.userData.originalMaterial = Array.isArray(mesh.material)
          ? mesh.material.map((m) => m.clone())
          : mesh.material.clone();
      }

      const parent = mesh.parent;
      parent.add(skinnedMesh);
      parent.remove(mesh);

      // Compute bind matrix cleanly at rest pose
      wrapper.updateMatrixWorld(true);
      skinnedMesh.bind(skeleton);
      skinnedCount += 1;
    }
  } catch {
    // Fall through cleanly to proxy parenting fallback below
    skinnedCount = 0;
  }

  const boneInfos: BoneInfo[] = joints.map((j) => {
    const b = boneById.get(j.id);
    const restPos: Vec3Tuple = b
      ? [
          Number(b.position.x.toFixed(4)),
          Number(b.position.y.toFixed(4)),
          Number(b.position.z.toFixed(4)),
        ]
      : [0, 0, 0];
    return {
      id: j.id,
      name: j.name,
      parentId: j.parentId,
      depth: j.depth,
      restRotation: [0, 0, 0],
      restPosition: restPos,
    };
  });

  if (skinnedCount > 0) {
    return { bindingMode: 'skinned', bones: boneInfos };
  }

  // Fallback: attach non-skinnable meshes to nearest bone preserving world transform
  wrapper.updateMatrixWorld(true);
  for (const mesh of meshCandidates) {
    if (!mesh.parent) continue;
    const box = new THREE.Box3().setFromObject(mesh);
    const center = box.getCenter(new THREE.Vector3()).applyMatrix4(invWrapperMat);
    let nearestBone = orderedBones[0];
    let nearestDistSq = Infinity;
    joints.forEach((j, idx) => {
      if (j.id === 'root') return;
      const dx = center.x - j.position[0];
      const dy = center.y - j.position[1];
      const dz = center.z - j.position[2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        nearestBone = orderedBones[idx];
      }
    });
    if (nearestBone) {
      nearestBone.attach(mesh);
    }
  }

  return { bindingMode: 'proxy', bones: boneInfos };
}
