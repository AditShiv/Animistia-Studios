import * as THREE from 'three';
import type {
  BoneKeyframe,
  BoneTransform,
  CurveChannelKey,
  EasingType,
  Keyframe,
  ObjectKind,
  SceneObjectData,
  StudioProject,
  Vec3Tuple,
} from '../types/studio';

const _eulerA = new THREE.Euler();
const _eulerB = new THREE.Euler();
const _eulerOut = new THREE.Euler();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();

export function applyEasing(t: number, easing: EasingType): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'easeIn':
      return x * x * x;
    case 'easeOut':
      return 1 - Math.pow(1 - x, 3);
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'linear':
    default:
      return x;
  }
}

export function lerpVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function getChannelEasing(
  obj: SceneObjectData,
  channel: CurveChannelKey
): EasingType {
  return obj.channelEasing?.[channel] ?? obj.easing;
}

export function getKeyframeChannelValue(
  kf: Keyframe,
  channel: CurveChannelKey
): number {
  switch (channel) {
    case 'positionX':
      return kf.position[0];
    case 'positionY':
      return kf.position[1];
    case 'positionZ':
      return kf.position[2];
    case 'rotationX':
      return kf.rotation[0];
    case 'rotationY':
      return kf.rotation[1];
    case 'rotationZ':
      return kf.rotation[2];
    case 'scaleX':
      return kf.scale[0];
    case 'scaleY':
      return kf.scale[1];
    case 'scaleZ':
      return kf.scale[2];
  }
}

export function setKeyframeChannelValue(
  kf: Keyframe,
  channel: CurveChannelKey,
  value: number
): Keyframe {
  const next: Keyframe = {
    frame: kf.frame,
    position: [...kf.position] as Vec3Tuple,
    rotation: [...kf.rotation] as Vec3Tuple,
    scale: [...kf.scale] as Vec3Tuple,
  };
  switch (channel) {
    case 'positionX':
      next.position[0] = value;
      break;
    case 'positionY':
      next.position[1] = value;
      break;
    case 'positionZ':
      next.position[2] = value;
      break;
    case 'rotationX':
      next.rotation[0] = value;
      break;
    case 'rotationY':
      next.rotation[1] = value;
      break;
    case 'rotationZ':
      next.rotation[2] = value;
      break;
    case 'scaleX':
      next.scale[0] = Math.max(0.05, value);
      break;
    case 'scaleY':
      next.scale[1] = Math.max(0.05, value);
      break;
    case 'scaleZ':
      next.scale[2] = Math.max(0.05, value);
      break;
  }
  return next;
}

export function interpolateRotationDeg(
  aDeg: Vec3Tuple,
  bDeg: Vec3Tuple,
  t: number
): Vec3Tuple {
  _eulerA.set(
    THREE.MathUtils.degToRad(aDeg[0]),
    THREE.MathUtils.degToRad(aDeg[1]),
    THREE.MathUtils.degToRad(aDeg[2]),
    'XYZ'
  );
  _eulerB.set(
    THREE.MathUtils.degToRad(bDeg[0]),
    THREE.MathUtils.degToRad(bDeg[1]),
    THREE.MathUtils.degToRad(bDeg[2]),
    'XYZ'
  );
  _quatA.setFromEuler(_eulerA);
  _quatB.setFromEuler(_eulerB);
  _quatA.slerp(_quatB, t);
  _eulerOut.setFromQuaternion(_quatA, 'XYZ');
  return [
    THREE.MathUtils.radToDeg(_eulerOut.x),
    THREE.MathUtils.radToDeg(_eulerOut.y),
    THREE.MathUtils.radToDeg(_eulerOut.z),
  ];
}

export function evaluateObjectAtFrame(
  obj: SceneObjectData,
  frame: number
): { position: Vec3Tuple; rotation: Vec3Tuple; scale: Vec3Tuple } {
  const kfs = obj.keyframes;
  if (!kfs || kfs.length === 0) {
    return {
      position: obj.position,
      rotation: obj.rotation,
      scale: obj.scale,
    };
  }

  if (kfs.length === 1 || frame <= kfs[0].frame) {
    return {
      position: kfs[0].position,
      rotation: kfs[0].rotation,
      scale: kfs[0].scale,
    };
  }

  const last = kfs[kfs.length - 1];
  if (frame >= last.frame) {
    return {
      position: last.position,
      rotation: last.rotation,
      scale: last.scale,
    };
  }

  for (let i = 0; i < kfs.length - 1; i++) {
    const k0 = kfs[i];
    const k1 = kfs[i + 1];
    if (frame >= k0.frame && frame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) {
        return {
          position: k1.position,
          rotation: k1.rotation,
          scale: k1.scale,
        };
      }
      const rawT = (frame - k0.frame) / span;
      const tPX = applyEasing(rawT, getChannelEasing(obj, 'positionX'));
      const tPY = applyEasing(rawT, getChannelEasing(obj, 'positionY'));
      const tPZ = applyEasing(rawT, getChannelEasing(obj, 'positionZ'));

      const eRX = getChannelEasing(obj, 'rotationX');
      const eRY = getChannelEasing(obj, 'rotationY');
      const eRZ = getChannelEasing(obj, 'rotationZ');

      let rotation: Vec3Tuple;
      if (eRX === eRY && eRY === eRZ) {
        rotation = interpolateRotationDeg(
          k0.rotation,
          k1.rotation,
          applyEasing(rawT, eRX)
        );
      } else {
        const tRX = applyEasing(rawT, eRX);
        const tRY = applyEasing(rawT, eRY);
        const tRZ = applyEasing(rawT, eRZ);
        rotation = [
          k0.rotation[0] + (k1.rotation[0] - k0.rotation[0]) * tRX,
          k0.rotation[1] + (k1.rotation[1] - k0.rotation[1]) * tRY,
          k0.rotation[2] + (k1.rotation[2] - k0.rotation[2]) * tRZ,
        ];
      }

      const tSX = applyEasing(rawT, getChannelEasing(obj, 'scaleX'));
      const tSY = applyEasing(rawT, getChannelEasing(obj, 'scaleY'));
      const tSZ = applyEasing(rawT, getChannelEasing(obj, 'scaleZ'));

      return {
        position: [
          k0.position[0] + (k1.position[0] - k0.position[0]) * tPX,
          k0.position[1] + (k1.position[1] - k0.position[1]) * tPY,
          k0.position[2] + (k1.position[2] - k0.position[2]) * tPZ,
        ],
        rotation,
        scale: [
          k0.scale[0] + (k1.scale[0] - k0.scale[0]) * tSX,
          k0.scale[1] + (k1.scale[1] - k0.scale[1]) * tSY,
          k0.scale[2] + (k1.scale[2] - k0.scale[2]) * tSZ,
        ],
      };
    }
  }

  return {
    position: obj.position,
    rotation: obj.rotation,
    scale: obj.scale,
  };
}

export function evaluateBoneRotationAtFrame(
  kfs: BoneKeyframe[] | undefined,
  fallbackRotation: Vec3Tuple,
  easing: EasingType,
  frame: number
): Vec3Tuple {
  if (!kfs || kfs.length === 0) return fallbackRotation;
  if (kfs.length === 1 || frame <= kfs[0].frame) return kfs[0].rotation;
  const last = kfs[kfs.length - 1];
  if (frame >= last.frame) return last.rotation;

  for (let i = 0; i < kfs.length - 1; i++) {
    const k0 = kfs[i];
    const k1 = kfs[i + 1];
    if (frame >= k0.frame && frame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) return k1.rotation;
      const t = applyEasing((frame - k0.frame) / span, easing);
      return interpolateRotationDeg(k0.rotation, k1.rotation, t);
    }
  }
  return fallbackRotation;
}

export function evaluateBonePositionAtFrame(
  kfs: BoneKeyframe[] | undefined,
  fallbackPosition: Vec3Tuple,
  easing: EasingType,
  frame: number
): Vec3Tuple {
  if (!kfs || kfs.length === 0) return fallbackPosition;
  const getPos = (k: BoneKeyframe): Vec3Tuple => k.position ?? [0, 0, 0];
  if (kfs.length === 1 || frame <= kfs[0].frame) return getPos(kfs[0]);
  const last = kfs[kfs.length - 1];
  if (frame >= last.frame) return getPos(last);

  for (let i = 0; i < kfs.length - 1; i++) {
    const k0 = kfs[i];
    const k1 = kfs[i + 1];
    if (frame >= k0.frame && frame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) return getPos(k1);
      const t = applyEasing((frame - k0.frame) / span, easing);
      const p0 = getPos(k0);
      const p1 = getPos(k1);
      return [
        p0[0] + (p1[0] - p0[0]) * t,
        p0[1] + (p1[1] - p0[1]) * t,
        p0[2] + (p1[2] - p0[2]) * t,
      ];
    }
  }
  return fallbackPosition;
}

export function evaluateBonePosesAtFrame(
  obj: SceneObjectData,
  frame: number
): Record<string, BoneTransform> {
  const result: Record<string, BoneTransform> = { ...(obj.bonePoses ?? {}) };
  if (!obj.bones || obj.bones.length === 0 || !obj.boneKeyframes) {
    return result;
  }
  for (const bone of obj.bones) {
    const kfs = obj.boneKeyframes[bone.id];
    if (!kfs || kfs.length === 0) continue;
    const fallbackRot = obj.bonePoses?.[bone.id]?.rotation ?? bone.restRotation;
    const fallbackPos = obj.bonePoses?.[bone.id]?.position ?? [0, 0, 0];
    result[bone.id] = {
      rotation: evaluateBoneRotationAtFrame(kfs, fallbackRot, obj.easing, frame),
      position: evaluateBonePositionAtFrame(kfs, fallbackPos, obj.easing, frame),
    };
  }
  return result;
}

export function upsertKeyframe(
  keyframes: Keyframe[],
  newKeyframe: Keyframe
): Keyframe[] {
  const roundedFrame = Math.round(newKeyframe.frame);
  const filtered = keyframes.filter((k) => k.frame !== roundedFrame);
  return [
    ...filtered,
    {
      frame: roundedFrame,
      position: [...newKeyframe.position] as Vec3Tuple,
      rotation: [...newKeyframe.rotation] as Vec3Tuple,
      scale: [...newKeyframe.scale] as Vec3Tuple,
    },
  ].sort((a, b) => a.frame - b.frame);
}

export function removeKeyframeAtFrame(
  keyframes: Keyframe[],
  frame: number
): Keyframe[] {
  const roundedFrame = Math.round(frame);
  return keyframes.filter((k) => k.frame !== roundedFrame);
}

export function upsertBoneKeyframe(
  keyframes: BoneKeyframe[],
  frame: number,
  rotation: Vec3Tuple,
  position?: Vec3Tuple
): BoneKeyframe[] {
  const roundedFrame = Math.round(frame);
  const filtered = keyframes.filter((k) => k.frame !== roundedFrame);
  return [
    ...filtered,
    {
      frame: roundedFrame,
      rotation: [...rotation] as Vec3Tuple,
      ...(position ? { position: [...position] as Vec3Tuple } : {}),
    },
  ].sort((a, b) => a.frame - b.frame);
}

export function removeBoneKeyframeAtFrame(
  keyframes: BoneKeyframe[],
  frame: number
): BoneKeyframe[] {
  const roundedFrame = Math.round(frame);
  return keyframes.filter((k) => k.frame !== roundedFrame);
}

export function createObjectTemplate(
  kind: ObjectKind,
  index: number
): SceneObjectData {
  const id = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const labelMap: Record<ObjectKind, string> = {
    cube: 'Cube',
    sphere: 'Sphere',
    cylinder: 'Cylinder',
    plane: 'Plane',
    cone: 'Cone',
    pointLight: 'Point Light',
    camera: 'Camera',
    glb: 'Model',
  };

  const defaultY =
    kind === 'plane'
      ? 0.02
      : kind === 'pointLight'
      ? 3.2
      : kind === 'camera'
      ? 2.2
      : 0.6;

  const defaultZ = kind === 'camera' ? 4.5 : 0;

  return {
    id,
    name: `${labelMap[kind]} ${String(index).padStart(2, '0')}`,
    kind,
    visible: true,
    position: [0, defaultY, defaultZ],
    rotation: kind === 'plane' ? [-90, 0, 0] : [0, 0, 0],
    scale: [1, 1, 1],
    material: {
      color:
        kind === 'cube'
          ? '#d97706'
          : kind === 'sphere'
          ? '#3b82f6'
          : kind === 'cylinder'
          ? '#94a3b8'
          : kind === 'cone'
          ? '#10b981'
          : '#64748b',
      roughness: 0.35,
      metalness: 0.2,
    },
    light: kind === 'pointLight' ? { color: '#ffedd5', intensity: 12 } : undefined,
    camera: kind === 'camera' ? { fov: 45 } : undefined,
    easing: 'easeInOut',
    keyframes: [],
  };
}

export function createDefaultProject(): StudioProject {
  return {
    name: 'Studio Turntable Shot 01',
    fps: 24,
    totalFrames: 240,
    lighting: {
      backdropColor: '#13161c',
      ambientIntensity: 0.35,
      hemiSkyColor: '#9db4d8',
      hemiGroundColor: '#25211e',
      hemiIntensity: 0.55,
      keyColor: '#fff2e0',
      keyIntensity: 2.2,
    },
    objects: [
      {
        id: 'hero_cube_01',
        name: 'Hero Cube',
        kind: 'cube',
        visible: true,
        position: [0, 0.5, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        material: {
          color: '#e07a24',
          roughness: 0.28,
          metalness: 0.35,
        },
        easing: 'easeInOut',
        keyframes: [
          {
            frame: 0,
            position: [-1.4, 0.5, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
          {
            frame: 48,
            position: [0, 1.45, 0],
            rotation: [0, 120, 18],
            scale: [1.05, 0.95, 1.05],
          },
          {
            frame: 96,
            position: [1.4, 0.5, 0],
            rotation: [0, 240, 0],
            scale: [1, 1, 1],
          },
          {
            frame: 144,
            position: [0, 0.5, 0.8],
            rotation: [12, 360, 0],
            scale: [1, 1, 1],
          },
        ],
      },
      {
        id: 'orb_accent_01',
        name: 'Chrome Sphere',
        kind: 'sphere',
        visible: true,
        position: [2.1, 0.45, -1.1],
        rotation: [0, 0, 0],
        scale: [0.9, 0.9, 0.9],
        material: {
          color: '#cbd5e1',
          roughness: 0.12,
          metalness: 0.92,
        },
        easing: 'easeInOut',
        keyframes: [
          {
            frame: 0,
            position: [2.1, 0.45, -1.1],
            rotation: [0, 0, 0],
            scale: [0.9, 0.9, 0.9],
          },
          {
            frame: 72,
            position: [2.1, 1.05, -1.1],
            rotation: [0, 180, 0],
            scale: [0.9, 0.9, 0.9],
          },
          {
            frame: 144,
            position: [2.1, 0.45, -1.1],
            rotation: [0, 360, 0],
            scale: [0.9, 0.9, 0.9],
          },
        ],
      },
      {
        id: 'pedestal_cyl_01',
        name: 'Stage Plinth',
        kind: 'cylinder',
        visible: true,
        position: [-2.2, 0.35, -1.2],
        rotation: [0, 0, 0],
        scale: [0.85, 0.7, 0.85],
        material: {
          color: '#3b4252',
          roughness: 0.65,
          metalness: 0.15,
        },
        easing: 'linear',
        keyframes: [],
      },
      {
        id: 'rim_point_01',
        name: 'Rim Point Light',
        kind: 'pointLight',
        visible: true,
        position: [-2.6, 2.8, -2.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        material: {
          color: '#60a5fa',
          roughness: 0.5,
          metalness: 0,
        },
        light: {
          color: '#7dd3fc',
          intensity: 16,
        },
        easing: 'linear',
        keyframes: [],
      },
      {
        id: 'shot_cam_01',
        name: 'Main Shot Camera',
        kind: 'camera',
        visible: true,
        position: [3.8, 2.2, 4.6],
        rotation: [-18, 38, 0],
        scale: [1, 1, 1],
        material: {
          color: '#94a3b8',
          roughness: 0.4,
          metalness: 0.5,
        },
        camera: {
          fov: 42,
        },
        easing: 'easeInOut',
        keyframes: [],
      },
    ],
  };
}
