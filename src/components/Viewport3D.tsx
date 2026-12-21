import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import JSZip from 'jszip';
import {
  Bone,
  Box,
  Brush,
  Camera,
  Diamond,
  Eye,
  EyeOff,
  Maximize2,
  Move,
  PanelRightClose,
  PanelRightOpen,
  RotateCw,
  X,
} from 'lucide-react';
import type {
  AutoRigJointDef,
  MeshDiagnosticStats,
  RenderExportConfig,
  SceneObjectData,
  ShadingMode,
  StudioLighting,
  TransformMode,
  Vec3Tuple,
  WeightBrushMode,
  WeightStats,
} from '../types/studio';
import { evaluateBonePosesAtFrame, evaluateObjectAtFrame } from '../utils/animation';
import { buildBoundRigOnClone } from '../utils/autoRig';
import { cloneGlbAsset, hasGlbAsset } from '../utils/glbRegistry';
import { applyDiagnosticOverlay, clearDiagnosticOverlays } from '../utils/meshDiagnostics';
import {
  applyWeightBrushStroke,
  applyWeightVersion,
  captureBaseWeights,
  clearStrayWeights,
  clearWeightCacheForObject,
  collectSkinnedMeshes,
  computeBoneWeightStats,
  findBoneIndexInMesh,
  normalizeMeshWeights,
  pruneSmallWeights,
  resetToBaseWeights,
  saveWeightVersion,
  scaleBoneInfluence,
  smoothMeshWeights,
  updateWeightHeatmap,
} from '../utils/skinWeights';

export type WeightOperationKind =
  | 'smooth'
  | 'normalize'
  | 'prune'
  | 'clearStray'
  | 'scaleBone'
  | 'resetBase';

export interface ViewportExportResult {
  cancelled: boolean;
  usedFallback?: boolean;
  message: string;
}

export interface ViewportHandle {
  renderShotExport: (
    config: RenderExportConfig,
    projectName: string,
    objects: SceneObjectData[],
    onProgress: (current: number, total: number, label: string) => void,
    isCancelled: () => boolean
  ) => Promise<ViewportExportResult>;
  runWeightOperation: (
    objectId: string,
    op: WeightOperationKind,
    boneId: string | null,
    param?: number
  ) => { version: string; stats: WeightStats | null; message: string } | null;
}

interface Viewport3DProps {
  objects: SceneObjectData[];
  selectedId: string | null;
  shadingMode: ShadingMode;
  transformMode: TransformMode;
  lighting: StudioLighting;
  inspectorOpen: boolean;
  isMobile: boolean;
  rigPoseMode: boolean;
  selectedBoneId: string | null;
  selectedGuideJointId: string | null;
  weightCleanupMode: boolean;
  weightBrushMode: WeightBrushMode;
  weightBrushRadius: number;
  weightBrushStrength: number;
  weightStrayThreshold: number;
  weightStats: WeightStats | null;
  boneMarkerScale: number;
  meshDiagnosticsEnabled: boolean;
  autoRigPrompt: { objectId: string; name: string } | null;
  cameraPresetRequest: {
    position: Vec3Tuple;
    target: Vec3Tuple;
    fov?: number;
    nonce: number;
  } | null;
  onSelectObject: (id: string | null) => void;
  onSelectBone: (objectId: string, boneId: string) => void;
  onSelectGuideJoint: (objectId: string, jointId: string) => void;
  onGuideJointMoveLive: (objectId: string, jointId: string, pos: Vec3Tuple) => void;
  onGuideJointMoveCommit: (objectId: string, jointId: string, pos: Vec3Tuple) => void;
  onStartAutoRig?: (objectId: string) => void;
  onBindAutoRig?: (objectId: string) => void;
  onCancelAutoRig?: (objectId: string) => void;
  onDismissAutoRigPrompt?: () => void;
  onWeightBrushCommit?: (objectId: string, version: string, stats: WeightStats | null) => void;
  onExitWeightCleanup?: () => void;
  onWeightStatsChange?: (stats: WeightStats | null) => void;
  onMeshDiagnosticsChange?: (stats: MeshDiagnosticStats | null) => void;
  onTransformCommit: (
    id: string,
    position: Vec3Tuple,
    rotationDeg: Vec3Tuple,
    scale: Vec3Tuple
  ) => void;
  onTransformLive: (
    id: string,
    position: Vec3Tuple,
    rotationDeg: Vec3Tuple,
    scale: Vec3Tuple
  ) => void;
  onBoneTransformLive: (
    objectId: string,
    boneId: string,
    rotationDeg: Vec3Tuple,
    positionOffset?: Vec3Tuple
  ) => void;
  onBoneTransformCommit: (
    objectId: string,
    boneId: string,
    rotationDeg: Vec3Tuple,
    positionOffset?: Vec3Tuple
  ) => void;
  onChangeShading: (mode: ShadingMode) => void;
  onChangeTransformMode: (mode: TransformMode) => void;
  onToggleInspector: () => void;
  onToggleRigPoseMode?: () => void;
  onToggleRigOverlay?: (objectId: string) => void;
  onQuickInsertKeyframe?: () => void;
}

const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();
const _euler = new THREE.Euler();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createObject3DFromData(data: SceneObjectData): THREE.Group {
  const group = new THREE.Group();
  group.userData.studioId = data.id;
  group.userData.kind = data.kind;
  group.userData.rigRevision = data.rigRevision ?? 0;

  if (data.kind === 'glb') {
    const glbClone = data.glbAssetId ? cloneGlbAsset(data.glbAssetId) : null;
    if (glbClone) {
      if (data.autoRig?.status === 'bound' && data.autoRig.joints.length > 0) {
        buildBoundRigOnClone(
          glbClone,
          data.autoRig.joints,
          data.autoRig.skinFalloff ?? 3.0,
          data.autoRig.smoothWristAnkle ?? true
        );
      }
      glbClone.traverse((child) => {
        child.userData.studioId = data.id;
      });
      group.add(glbClone);
      return group;
    }

    // Never silently substitute a solid square block if a GLB asset isn't loaded yet
    // or was missing from a legacy save made before persistent asset storage.
    group.userData.glbAssetMissing = true;
    const tempBox = new THREE.BoxGeometry(0.9, 1.6, 0.5);
    const edgeGeo = new THREE.EdgesGeometry(tempBox);
    tempBox.dispose();
    const lineMat = new THREE.LineDashedMaterial({
      color: '#f59e0b',
      dashSize: 0.08,
      gapSize: 0.06,
      transparent: true,
      opacity: 0.55,
    });
    const outline = new THREE.LineSegments(edgeGeo, lineMat);
    outline.computeLineDistances();
    outline.position.y = 0.8;
    outline.userData.studioId = data.id;
    outline.userData.isMissingGlbPlaceholder = true;
    outline.userData.isHelperProxy = true;
    group.add(outline);
    return group;
  }

  if (data.kind === 'pointLight') {
    const lightColor = data.light?.color || '#ffedd5';
    const intensity = data.light?.intensity ?? 12;
    const pointLight = new THREE.PointLight(lightColor, intensity, 25, 2);
    pointLight.castShadow = false;
    group.add(pointLight);

    // Visual proxy bulb + wireframe cage so it is selectable and visible in studio viewport
    const bulbMat = new THREE.MeshBasicMaterial({ color: lightColor });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), bulbMat);
    bulb.userData.studioId = data.id;
    bulb.userData.isHelperProxy = true;
    group.add(bulb);

    const cage = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28, 0),
      new THREE.MeshBasicMaterial({
        color: lightColor,
        wireframe: true,
        transparent: true,
        opacity: 0.65,
      })
    );
    cage.userData.studioId = data.id;
    cage.userData.isHelperProxy = true;
    group.add(cage);
    return group;
  }

  if (data.kind === 'camera') {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.45,
      metalness: 0.6,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.52), bodyMat);
    body.userData.studioId = data.id;
    body.userData.isHelperProxy = true;
    group.add(body);

    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.22, 16),
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.2,
        metalness: 0.85,
      })
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.34;
    lens.userData.studioId = data.id;
    lens.userData.isHelperProxy = true;
    group.add(lens);

    const frustum = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 0.85, 4, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        wireframe: true,
        transparent: true,
        opacity: 0.45,
      })
    );
    frustum.rotation.x = -Math.PI / 2;
    frustum.rotation.z = Math.PI / 4;
    frustum.position.z = -0.82;
    frustum.userData.studioId = data.id;
    frustum.userData.isHelperProxy = true;
    group.add(frustum);
    return group;
  }

  let geometry: THREE.BufferGeometry;
  switch (data.kind) {
    case 'sphere':
      geometry = new THREE.SphereGeometry(0.5, 32, 24);
      break;
    case 'cylinder':
      geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
      break;
    case 'plane':
      geometry = new THREE.PlaneGeometry(2, 2);
      break;
    case 'cone':
      geometry = new THREE.ConeGeometry(0.5, 1, 32);
      break;
    case 'cube':
    default:
      geometry = new THREE.BoxGeometry(1, 1, 1);
      break;
  }

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(data.material.color),
    roughness: data.material.roughness,
    metalness: data.material.metalness,
    side: data.kind === 'plane' ? THREE.DoubleSide : THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.studioId = data.id;
  mesh.userData.isPrimaryMesh = true;
  group.add(mesh);

  return group;
}

function applyShadingToGroup(
  group: THREE.Group,
  data: SceneObjectData,
  shadingMode: ShadingMode,
  isSelected: boolean
) {
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (mesh.userData.isRigHelper || mesh.userData.weightHeatmapActive) {
        return;
      }
      if (mesh.userData.isHelperProxy) {
        if (data.kind === 'pointLight') {
          const lightColor = data.light?.color || '#ffedd5';
          const mat = mesh.material as THREE.MeshBasicMaterial;
          mat.color.set(lightColor);
        }
        return;
      }

      if (data.kind === 'glb') {
        const orig = mesh.userData.originalMaterial as
          | THREE.Material
          | THREE.Material[]
          | undefined;
        if (shadingMode === 'wireframe') {
          mesh.material = new THREE.MeshBasicMaterial({
            color: isSelected ? '#fbbf24' : '#94a3b8',
            wireframe: true,
          });
        } else if (shadingMode === 'solid') {
          mesh.material = new THREE.MeshStandardMaterial({
            color: data.material.color,
            roughness: 0.78,
            metalness: 0.05,
            envMapIntensity: 0.15,
            emissive: isSelected ? new THREE.Color('#451a03') : new THREE.Color('#000000'),
          });
        } else if (orig) {
          mesh.material = orig;
          const applyTint = (m: THREE.Material) => {
            if (m instanceof THREE.MeshStandardMaterial) {
              m.color.set(data.material.color);
              m.roughness = data.material.roughness;
              m.metalness = data.material.metalness;
              m.envMapIntensity = 1.0;
              m.emissive.set(isSelected ? '#2b1404' : '#000000');
            }
          };
          if (Array.isArray(mesh.material)) mesh.material.forEach(applyTint);
          else applyTint(mesh.material);
        }
        return;
      }

      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat) return;
      if (shadingMode === 'wireframe') {
        mat.wireframe = true;
        mat.color.set(isSelected ? '#fbbf24' : data.material.color);
        mat.roughness = 0.9;
        mat.metalness = 0;
        mat.emissive.set('#000000');
      } else if (shadingMode === 'solid') {
        mat.wireframe = false;
        mat.color.set(data.material.color);
        mat.roughness = 0.78;
        mat.metalness = 0.04;
        mat.envMapIntensity = 0.15;
        mat.emissive.set(isSelected ? '#361603' : '#000000');
      } else {
        mat.wireframe = false;
        mat.color.set(data.material.color);
        mat.roughness = data.material.roughness;
        mat.metalness = data.material.metalness;
        mat.envMapIntensity = 1.0;
        mat.emissive.set(isSelected ? '#240f02' : '#000000');
      }
      mat.needsUpdate = true;
    } else if ((child as THREE.PointLight).isPointLight && data.light) {
      const pt = child as THREE.PointLight;
      pt.color.set(data.light.color);
      pt.intensity = shadingMode === 'rendered' ? data.light.intensity : data.light.intensity * 0.25;
    }
  });
}

function disposeGroupResources(group: THREE.Group) {
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material?.dispose();
      }
    }
  });
}

interface RigOverlayEntry {
  skeletonHelper: THREE.SkeletonHelper;
  jointGroup: THREE.Group;
  boneMap: Map<string, THREE.Bone>;
  jointMarkers: Map<string, THREE.Mesh>;
  boneBaseRadii: Map<string, number>;
  charHeight: number;
}

const _tempBoneWorldPos = new THREE.Vector3();
const _tempBoneParentPos = new THREE.Vector3();
const _tempBoneChildPos = new THREE.Vector3();
const _tempCharBox = new THREE.Box3();
const _tempCharSize = new THREE.Vector3();

function collectBoneMap(root: THREE.Object3D): Map<string, THREE.Bone> {
  const map = new Map<string, THREE.Bone>();
  root.traverse((child) => {
    if ((child as THREE.Bone).isBone && child.userData.boneId) {
      map.set(child.userData.boneId as string, child as THREE.Bone);
    }
  });
  return map;
}

function measureCharacterHeight(root: THREE.Object3D): number {
  _tempCharBox.makeEmpty();
  root.traverse((child) => {
    if (
      (child as THREE.Mesh).isMesh &&
      !child.userData.isRigHelper &&
      !child.userData.isHelperProxy &&
      !child.userData.isDiagnosticOverlay
    ) {
      _tempCharBox.expandByObject(child);
    }
  });
  if (_tempCharBox.isEmpty()) return 1.6;
  _tempCharBox.getSize(_tempCharSize);
  return Math.max(0.25, _tempCharSize.y, Math.max(_tempCharSize.x, _tempCharSize.z) * 0.65);
}

function computeBoneMarkerRadius(bone: THREE.Bone, charHeight: number): number {
  bone.getWorldPosition(_tempBoneWorldPos);
  let minLen = Infinity;
  if (bone.parent && (bone.parent as THREE.Bone).isBone) {
    bone.parent.getWorldPosition(_tempBoneParentPos);
    const d = _tempBoneWorldPos.distanceTo(_tempBoneParentPos);
    if (d > 1e-4) minLen = Math.min(minLen, d);
  }
  for (let i = 0; i < bone.children.length; i++) {
    const c = bone.children[i];
    if ((c as THREE.Bone).isBone) {
      c.getWorldPosition(_tempBoneChildPos);
      const d = _tempBoneWorldPos.distanceTo(_tempBoneChildPos);
      if (d > 1e-4) minLen = Math.min(minLen, d);
    }
  }
  const refLen = Number.isFinite(minLen) ? minLen : charHeight * 0.12;
  // Proportional to both local bone length and character height so hands/fingers stay uncluttered
  const raw = Math.min(refLen * 0.14, charHeight * 0.015);
  return THREE.MathUtils.clamp(raw, charHeight * 0.0045, charHeight * 0.016);
}

function createRigOverlay(
  group: THREE.Group,
  objectId: string
): RigOverlayEntry | null {
  const boneMap = collectBoneMap(group);
  if (boneMap.size === 0) return null;

  group.updateMatrixWorld(true);
  const charHeight = measureCharacterHeight(group);

  const skeletonHelper = new THREE.SkeletonHelper(group);
  skeletonHelper.userData.isRigHelper = true;
  skeletonHelper.renderOrder = 998;
  const helperMats = Array.isArray(skeletonHelper.material)
    ? skeletonHelper.material
    : [skeletonHelper.material];
  helperMats.forEach((m) => {
    m.depthTest = false;
    m.transparent = true;
    m.opacity = 0.85;
  });

  const jointGroup = new THREE.Group();
  jointGroup.userData.isRigHelper = true;

  // Unit sphere scaled per bone length & character height
  const jointGeo = new THREE.SphereGeometry(1, 12, 10);
  const jointMarkers = new Map<string, THREE.Mesh>();
  const boneBaseRadii = new Map<string, number>();

  boneMap.forEach((bone, boneId) => {
    const baseRadius = computeBoneMarkerRadius(bone, charHeight);
    boneBaseRadii.set(boneId, baseRadius);
    const mat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    const marker = new THREE.Mesh(jointGeo, mat);
    marker.scale.setScalar(baseRadius);
    marker.renderOrder = 999;
    marker.userData.isRigHelper = true;
    marker.userData.studioId = objectId;
    marker.userData.boneId = boneId;
    jointGroup.add(marker);
    jointMarkers.set(boneId, marker);
  });

  return { skeletonHelper, jointGroup, boneMap, jointMarkers, boneBaseRadii, charHeight };
}

function updateRigOverlayMarkers(
  entry: RigOverlayEntry,
  selectedBoneId: string | null,
  isSelectedObject: boolean,
  isMobile: boolean,
  boneMarkerScale = 1.0
) {
  // Touch uses generous screen-space hit-testing (36px), so keep spheres crisp and compact
  const mobileMul = isMobile ? 1.18 : 1.0;
  const scaleMul = mobileMul * Math.max(0.25, Math.min(2.5, boneMarkerScale));
  entry.boneMap.forEach((bone, boneId) => {
    const marker = entry.jointMarkers.get(boneId);
    if (!marker) return;
    bone.getWorldPosition(_tempBoneWorldPos);
    marker.position.copy(_tempBoneWorldPos);
    const baseR = entry.boneBaseRadii.get(boneId) ?? entry.charHeight * 0.011;
    const isBoneSelected = isSelectedObject && boneId === selectedBoneId;
    marker.scale.setScalar(baseR * scaleMul * (isBoneSelected ? 1.45 : 1.0));
    const mat = marker.material as THREE.MeshBasicMaterial;
    mat.color.set(isBoneSelected ? '#fbbf24' : '#38bdf8');
    mat.opacity = isBoneSelected ? 1.0 : 0.78;
  });
}

function pickSupportedVideoMime(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  const candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore unsupported mime probe errors
    }
  }
  return null;
}

interface GuideOverlayEntry {
  container: THREE.Group;
  lines: THREE.LineSegments;
  markers: Map<string, THREE.Mesh>;
  jointBaseRadii: Map<string, number>;
  jointDefs: AutoRigJointDef[];
}

function computeGuideJointRadii(joints: AutoRigJointDef[]): Map<string, number> {
  const byId = new Map<string, AutoRigJointDef>();
  let minY = Infinity;
  let maxY = -Infinity;
  for (const j of joints) {
    byId.set(j.id, j);
    if (j.position[1] < minY) minY = j.position[1];
    if (j.position[1] > maxY) maxY = j.position[1];
  }
  const charH = Math.max(0.4, Number.isFinite(maxY - minY) ? maxY - minY : 1.6);
  const radii = new Map<string, number>();

  for (const j of joints) {
    let minLen = Infinity;
    if (j.parentId && byId.has(j.parentId)) {
      const p = byId.get(j.parentId)!;
      const d = Math.hypot(j.position[0] - p.position[0], j.position[1] - p.position[1], j.position[2] - p.position[2]);
      if (d > 1e-4) minLen = Math.min(minLen, d);
    }
    for (const c of joints) {
      if (c.parentId === j.id) {
        const d = Math.hypot(j.position[0] - c.position[0], j.position[1] - c.position[1], j.position[2] - c.position[2]);
        if (d > 1e-4) minLen = Math.min(minLen, d);
      }
    }
    const refLen = Number.isFinite(minLen) ? minLen : charH * 0.1;
    radii.set(j.id, THREE.MathUtils.clamp(Math.min(refLen * 0.15, charH * 0.016), charH * 0.005, charH * 0.018));
  }
  return radii;
}

function createGuideOverlay(
  objectId: string,
  joints: AutoRigJointDef[]
): GuideOverlayEntry {
  const container = new THREE.Group();
  container.userData.isRigHelper = true;

  const lineGeo = new THREE.BufferGeometry();
  const lineMat = new THREE.LineBasicMaterial({
    color: '#fbbf24',
    depthTest: false,
    transparent: true,
    opacity: 0.9,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.userData.isRigHelper = true;
  lines.renderOrder = 1000;
  container.add(lines);

  const sphereGeo = new THREE.SphereGeometry(1, 12, 10);
  const markers = new Map<string, THREE.Mesh>();
  const jointBaseRadii = computeGuideJointRadii(joints);

  for (const j of joints) {
    const mat = new THREE.MeshBasicMaterial({
      color: j.group === 'leftArm' || j.group === 'leftLeg'
        ? '#38bdf8'
        : j.group === 'rightArm' || j.group === 'rightLeg'
        ? '#fb7185'
        : '#fbbf24',
      depthTest: false,
      transparent: true,
      opacity: 0.95,
    });
    const m = new THREE.Mesh(sphereGeo, mat);
    m.position.set(j.position[0], j.position[1], j.position[2]);
    m.scale.setScalar(jointBaseRadii.get(j.id) ?? 0.018);
    m.renderOrder = 1001;
    m.userData.isRigHelper = true;
    m.userData.studioId = objectId;
    m.userData.guideJointId = j.id;
    m.userData.jointGroup = j.group;
    container.add(m);
    markers.set(j.id, m);
  }

  const entry: GuideOverlayEntry = { container, lines, markers, jointBaseRadii, jointDefs: joints };
  updateGuideOverlayLines(entry);
  return entry;
}

function updateGuideOverlayLines(entry: GuideOverlayEntry) {
  const positions: number[] = [];
  for (const j of entry.jointDefs) {
    if (!j.parentId) continue;
    const pMarker = entry.markers.get(j.parentId);
    const cMarker = entry.markers.get(j.id);
    if (!pMarker || !cMarker) continue;
    positions.push(
      pMarker.position.x,
      pMarker.position.y,
      pMarker.position.z,
      cMarker.position.x,
      cMarker.position.y,
      cMarker.position.z
    );
  }
  entry.lines.geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  entry.lines.geometry.computeBoundingSphere();
}

function disposeGuideOverlay(entry: GuideOverlayEntry) {
  entry.lines.geometry.dispose();
  (entry.lines.material as THREE.Material).dispose();
  let geoDisposed = false;
  entry.markers.forEach((m) => {
    if (!geoDisposed) {
      m.geometry.dispose();
      geoDisposed = true;
    }
    (m.material as THREE.Material).dispose();
  });
}

const Viewport3D = forwardRef<ViewportHandle, Viewport3DProps>(function Viewport3D(
  {
    objects,
    selectedId,
    shadingMode,
    transformMode,
    lighting,
    inspectorOpen,
    isMobile,
    rigPoseMode,
    selectedBoneId,
    selectedGuideJointId,
    weightCleanupMode,
    weightBrushMode,
    weightBrushRadius,
    weightBrushStrength,
    weightStrayThreshold,
    weightStats,
    boneMarkerScale,
    meshDiagnosticsEnabled,
    autoRigPrompt,
    cameraPresetRequest,
    onSelectObject,
    onSelectBone,
    onSelectGuideJoint,
    onGuideJointMoveLive,
    onGuideJointMoveCommit,
    onStartAutoRig,
    onBindAutoRig,
    onCancelAutoRig,
    onDismissAutoRigPrompt,
    onWeightBrushCommit,
    onExitWeightCleanup,
    onWeightStatsChange,
    onMeshDiagnosticsChange,
    onTransformCommit,
    onTransformLive,
    onBoneTransformLive,
    onBoneTransformCommit,
    onChangeShading,
    onChangeTransformMode,
    onToggleInspector,
    onToggleRigPoseMode,
    onToggleRigOverlay,
    onQuickInsertKeyframe,
  },
  ref
) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Refs to keep Three.js instance stable across React renders
  const callbacksRef = useRef({
    onSelectObject,
    onSelectBone,
    onSelectGuideJoint,
    onGuideJointMoveLive,
    onGuideJointMoveCommit,
    onWeightBrushCommit,
    onWeightStatsChange,
    onMeshDiagnosticsChange,
    onTransformCommit,
    onTransformLive,
    onBoneTransformLive,
    onBoneTransformCommit,
  });
  callbacksRef.current = {
    onSelectObject,
    onSelectBone,
    onSelectGuideJoint,
    onGuideJointMoveLive,
    onGuideJointMoveCommit,
    onWeightBrushCommit,
    onWeightStatsChange,
    onMeshDiagnosticsChange,
    onTransformCommit,
    onTransformLive,
    onBoneTransformLive,
    onBoneTransformCommit,
  };

  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;

  const rigPoseModeRef = useRef<boolean>(rigPoseMode);
  rigPoseModeRef.current = rigPoseMode;

  const selectedBoneIdRef = useRef<string | null>(selectedBoneId);
  selectedBoneIdRef.current = selectedBoneId;

  const selectedGuideJointIdRef = useRef<string | null>(selectedGuideJointId);
  selectedGuideJointIdRef.current = selectedGuideJointId;

  const boneMarkerScaleRef = useRef<number>(boneMarkerScale);
  boneMarkerScaleRef.current = boneMarkerScale;

  const diagKeyRef = useRef<string>('');

  const weightCleanupRef = useRef({
    active: weightCleanupMode,
    mode: weightBrushMode,
    radius: weightBrushRadius,
    strength: weightBrushStrength,
    strayThreshold: weightStrayThreshold,
  });
  weightCleanupRef.current = {
    active: weightCleanupMode,
    mode: weightBrushMode,
    radius: weightBrushRadius,
    strength: weightBrushStrength,
    strayThreshold: weightStrayThreshold,
  };

  const isMobileRef = useRef<boolean>(isMobile);
  isMobileRef.current = isMobile;

  const isSoftwareGlRef = useRef<boolean>(false);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const brushRingRef = useRef<THREE.Mesh | null>(null);
  const appliedWeightVersionRef = useRef<Map<string, string | undefined>>(new Map());
  const objectMapRef = useRef<Map<string, THREE.Group>>(new Map());
  const rigOverlayMapRef = useRef<Map<string, RigOverlayEntry>>(new Map());
  const guideOverlayMapRef = useRef<Map<string, GuideOverlayEntry>>(new Map());
  const lightsRef = useRef<{
    ambient: THREE.AmbientLight;
    hemi: THREE.HemisphereLight;
    key: THREE.DirectionalLight;
    rim: THREE.DirectionalLight;
    floor: THREE.Mesh;
    grid: THREE.GridHelper;
    envTexture: THREE.Texture | null;
  } | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const camTransitionRef = useRef<{
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
    targetFov: number;
  }>({
    active: false,
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
    targetFov: 45,
  });

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    isSoftwareGlRef.current = isSoftwareGl;
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#13161c');
    scene.fog = new THREE.FogExp2('#13161c', 0.022);
    sceneRef.current = scene;

    // Procedural Studio Environment Map
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200);
    camera.position.set(5.4, 3.6, 6.2);
    cameraRef.current = camera;

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = !isSoftwareGl;
    orbit.dampingFactor = 0.07;
    orbit.target.set(0, 0.65, 0);
    orbit.minDistance = 1.2;
    orbit.maxDistance = 60;
    orbit.maxPolarAngle = Math.PI * 0.495;
    orbitRef.current = orbit;

    const transform = new TransformControls(camera, renderer.domElement);
    transform.setSize(0.85);
    const gizmoHelper = transform.getHelper();
    scene.add(gizmoHelper);
    transformRef.current = transform;

    // Studio 3-point lighting rig
    const ambient = new THREE.AmbientLight('#ffffff', 0.35);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight('#9db4d8', '#25211e', 0.55);
    hemi.position.set(0, 20, 0);
    scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff2e0', 2.2);
    key.position.set(6, 10, 6);
    key.castShadow = true;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 35;
    const d = 9;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key);

    const rim = new THREE.DirectionalLight('#8ab4f8', 0.75);
    rim.position.set(-6, 5, -6);
    scene.add(rim);

    // Shadow-receiving matte studio floor + non-fighting grid
    const floorGeo = new THREE.PlaneGeometry(60, 60);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#171a21',
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.25,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.005;
    floor.receiveShadow = true;
    floor.name = '__studio_floor__';
    scene.add(floor);

    const grid = new THREE.GridHelper(32, 32, '#3a4152', '#232732');
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMaterials.forEach((m) => {
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    });
    scene.add(grid);

    lightsRef.current = {
      ambient,
      hemi,
      key,
      rim,
      floor,
      grid,
      envTexture,
    };

    // On-demand render scheduler with software-WebGL afterDraw pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let isDisposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const requestRender = () => {
      if (isDisposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (isDisposed) return;
        renderDirty = false;
        const now = performance.now();
        const delta = Math.min((now - lastTime) / 1000, 0.1);
        lastTime = now;

        // Smooth camera preset transition if active
        const trans = camTransitionRef.current;
        if (trans.active) {
          camera.position.x = THREE.MathUtils.damp(
            camera.position.x,
            trans.targetPos.x,
            6,
            delta
          );
          camera.position.y = THREE.MathUtils.damp(
            camera.position.y,
            trans.targetPos.y,
            6,
            delta
          );
          camera.position.z = THREE.MathUtils.damp(
            camera.position.z,
            trans.targetPos.z,
            6,
            delta
          );
          orbit.target.x = THREE.MathUtils.damp(orbit.target.x, trans.targetLook.x, 6, delta);
          orbit.target.y = THREE.MathUtils.damp(orbit.target.y, trans.targetLook.y, 6, delta);
          orbit.target.z = THREE.MathUtils.damp(orbit.target.z, trans.targetLook.z, 6, delta);
          camera.fov = THREE.MathUtils.damp(camera.fov, trans.targetFov, 6, delta);
          camera.updateProjectionMatrix();

          const posDist = camera.position.distanceTo(trans.targetPos);
          const lookDist = orbit.target.distanceTo(trans.targetLook);
          if (posDist < 0.01 && lookDist < 0.01) {
            camera.position.copy(trans.targetPos);
            orbit.target.copy(trans.targetLook);
            camera.fov = trans.targetFov;
            camera.updateProjectionMatrix();
            trans.active = false;
          } else {
            renderDirty = true;
          }
        }

        const didOrbitMove = orbit.update();
        if (didOrbitMove && orbit.enableDamping) {
          // Keep settling damping smoothly
          renderDirty = true;
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !isDisposed) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;

    // Interactions
    let isGizmoDragging = false;
    let pointerDownPos = { x: 0, y: 0 };

    const onOrbitStart = () => {
      camTransitionRef.current.active = false;
    };
    const onOrbitChange = () => {
      requestRender();
    };
    orbit.addEventListener('start', onOrbitStart);
    orbit.addEventListener('change', onOrbitChange);

    const onDraggingChanged = (event: { value: unknown }) => {
      const dragging = Boolean(event.value);
      isGizmoDragging = dragging;
      orbit.enabled = !dragging;

      if (!dragging && transform.object) {
        const obj = transform.object;
        if (obj.userData.guideJointId && obj.userData.studioId) {
          callbacksRef.current.onGuideJointMoveCommit(
            obj.userData.studioId as string,
            obj.userData.guideJointId as string,
            [
              Number(obj.position.x.toFixed(3)),
              Number(obj.position.y.toFixed(3)),
              Number(obj.position.z.toFixed(3)),
            ]
          );
          return;
        }
        if (obj.userData.boneId && selectedIdRef.current) {
          const restPos = (obj.userData.restPosition as Vec3Tuple | undefined) ?? [
            obj.position.x,
            obj.position.y,
            obj.position.z,
          ];
          const posOffset: Vec3Tuple = [
            Number((obj.position.x - restPos[0]).toFixed(3)),
            Number((obj.position.y - restPos[1]).toFixed(3)),
            Number((obj.position.z - restPos[2]).toFixed(3)),
          ];
          callbacksRef.current.onBoneTransformCommit(
            selectedIdRef.current,
            obj.userData.boneId as string,
            [
              Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(2)),
            ],
            posOffset
          );
          return;
        }
        const id = obj.userData.studioId as string | undefined;
        if (id) {
          callbacksRef.current.onTransformCommit(
            id,
            [
              Number(obj.position.x.toFixed(3)),
              Number(obj.position.y.toFixed(3)),
              Number(obj.position.z.toFixed(3)),
            ],
            [
              Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(2)),
            ],
            [
              Number(obj.scale.x.toFixed(3)),
              Number(obj.scale.y.toFixed(3)),
              Number(obj.scale.z.toFixed(3)),
            ]
          );
        }
      }
    };

    const onObjectChange = () => {
      if (transform.object && isGizmoDragging) {
        const obj = transform.object;
        if (obj.userData.guideJointId && obj.userData.studioId) {
          const guide = guideOverlayMapRef.current.get(obj.userData.studioId as string);
          if (guide) updateGuideOverlayLines(guide);
          callbacksRef.current.onGuideJointMoveLive(
            obj.userData.studioId as string,
            obj.userData.guideJointId as string,
            [
              Number(obj.position.x.toFixed(3)),
              Number(obj.position.y.toFixed(3)),
              Number(obj.position.z.toFixed(3)),
            ]
          );
          requestRender();
          return;
        }
        if (obj.userData.boneId && selectedIdRef.current) {
          const rig = rigOverlayMapRef.current.get(selectedIdRef.current);
          if (rig) {
            updateRigOverlayMarkers(
              rig,
              obj.userData.boneId as string,
              true,
              isMobileRef.current,
              boneMarkerScaleRef.current
            );
          }
          const restPos = (obj.userData.restPosition as Vec3Tuple | undefined) ?? [
            obj.position.x,
            obj.position.y,
            obj.position.z,
          ];
          const posOffset: Vec3Tuple = [
            Number((obj.position.x - restPos[0]).toFixed(3)),
            Number((obj.position.y - restPos[1]).toFixed(3)),
            Number((obj.position.z - restPos[2]).toFixed(3)),
          ];
          callbacksRef.current.onBoneTransformLive(
            selectedIdRef.current,
            obj.userData.boneId as string,
            [
              Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(2)),
            ],
            posOffset
          );
          requestRender();
          return;
        }
        const id = obj.userData.studioId as string | undefined;
        if (id) {
          const rig = rigOverlayMapRef.current.get(id);
          if (rig) {
            updateRigOverlayMarkers(
              rig,
              selectedBoneIdRef.current,
              true,
              isMobileRef.current,
              boneMarkerScaleRef.current
            );
          }
          callbacksRef.current.onTransformLive(
            id,
            [
              Number(obj.position.x.toFixed(3)),
              Number(obj.position.y.toFixed(3)),
              Number(obj.position.z.toFixed(3)),
            ],
            [
              Number(THREE.MathUtils.radToDeg(obj.rotation.x).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.y).toFixed(2)),
              Number(THREE.MathUtils.radToDeg(obj.rotation.z).toFixed(2)),
            ],
            [
              Number(obj.scale.x.toFixed(3)),
              Number(obj.scale.y.toFixed(3)),
              Number(obj.scale.z.toFixed(3)),
            ]
          );
        }
      }
      requestRender();
    };

    transform.addEventListener('dragging-changed', onDraggingChanged);
    transform.addEventListener('objectChange', onObjectChange);
    transform.addEventListener('change', requestRender);

    // Lightweight 3D brush cursor ring for Weight Cleanup painting
    const ringGeo = new THREE.RingGeometry(0.88, 1.0, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
    });
    const brushRing = new THREE.Mesh(ringGeo, ringMat);
    brushRing.visible = false;
    brushRing.renderOrder = 1000;
    brushRing.userData.isRigHelper = true;
    scene.add(brushRing);
    brushRingRef.current = brushRing;

    let isPaintingWeights = false;
    let didPaintStrokeChange = false;
    const _localHit = new THREE.Vector3();
    const _worldNormal = new THREE.Vector3();
    const _normalMat = new THREE.Matrix3();
    const _zAxis = new THREE.Vector3(0, 0, 1);

    const getBrushColor = (mode: WeightBrushMode): string => {
      switch (mode) {
        case 'add':
          return '#34d399';
        case 'subtract':
          return '#fbbf24';
        case 'erase':
          return '#fb7185';
        case 'smooth':
        default:
          return '#38bdf8';
      }
    };

    const raycastWeightMesh = (e: PointerEvent) => {
      const targetId = selectedIdRef.current;
      if (!targetId) return null;
      const grp = objectMapRef.current.get(targetId);
      if (!grp || !grp.visible) return null;
      const skinnedMeshes = collectSkinnedMeshes(grp);
      if (skinnedMeshes.length === 0) return null;

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);

      const hits = _raycaster.intersectObjects(skinnedMeshes, false);
      if (hits.length === 0) return null;
      return { grp, hit: hits[0] };
    };

    const applyBrushAtEvent = (e: PointerEvent): boolean => {
      const wc = weightCleanupRef.current;
      const boneId = selectedBoneIdRef.current;
      if (!wc.active || !boneId) return false;
      const result = raycastWeightMesh(e);
      if (!result) {
        brushRing.visible = false;
        requestRender();
        return false;
      }
      const { grp, hit } = result;
      const sm = hit.object as THREE.SkinnedMesh;

      // Update 3D cursor ring on surface
      brushRing.visible = true;
      brushRing.position.copy(hit.point);
      if (hit.face) {
        _normalMat.getNormalMatrix(sm.matrixWorld);
        _worldNormal.copy(hit.face.normal).applyMatrix3(_normalMat).normalize();
        brushRing.position.addScaledVector(_worldNormal, 0.008);
        brushRing.quaternion.setFromUnitVectors(_zAxis, _worldNormal);
      }
      brushRing.scale.setScalar(wc.radius);
      (brushRing.material as THREE.MeshBasicMaterial).color.set(getBrushColor(wc.mode));

      const boneIndex = findBoneIndexInMesh(sm, boneId);
      if (boneIndex < 0) return false;
      _localHit.copy(hit.point);
      sm.worldToLocal(_localHit);

      const changed = applyWeightBrushStroke(
        sm,
        _localHit,
        boneIndex,
        wc.mode,
        wc.radius,
        wc.strength
      );
      if (changed) {
        didPaintStrokeChange = true;
        updateWeightHeatmap(grp, boneId, true);
      }
      requestRender();
      return true;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (weightCleanupRef.current.active && e.button === 0) {
        const result = raycastWeightMesh(e);
        if (result) {
          isPaintingWeights = true;
          didPaintStrokeChange = false;
          orbit.enabled = false;
          applyBrushAtEvent(e);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const wc = weightCleanupRef.current;
      if (!wc.active) {
        if (brushRing.visible) {
          brushRing.visible = false;
          requestRender();
        }
        return;
      }
      if (isPaintingWeights) {
        applyBrushAtEvent(e);
        return;
      }
      const result = raycastWeightMesh(e);
      if (!result) {
        if (brushRing.visible) {
          brushRing.visible = false;
          requestRender();
        }
        return;
      }
      const { hit } = result;
      const sm = hit.object as THREE.SkinnedMesh;
      brushRing.visible = true;
      brushRing.position.copy(hit.point);
      if (hit.face) {
        _normalMat.getNormalMatrix(sm.matrixWorld);
        _worldNormal.copy(hit.face.normal).applyMatrix3(_normalMat).normalize();
        brushRing.position.addScaledVector(_worldNormal, 0.008);
        brushRing.quaternion.setFromUnitVectors(_zAxis, _worldNormal);
      }
      brushRing.scale.setScalar(wc.radius);
      (brushRing.material as THREE.MeshBasicMaterial).color.set(getBrushColor(wc.mode));
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isPaintingWeights) {
        isPaintingWeights = false;
        orbit.enabled = true;
        const targetId = selectedIdRef.current;
        if (didPaintStrokeChange && targetId) {
          didPaintStrokeChange = false;
          const grp = objectMapRef.current.get(targetId);
          if (grp) {
            const version = saveWeightVersion(targetId, grp);
            appliedWeightVersionRef.current.set(targetId, version);
            const stats = computeBoneWeightStats(
              grp,
              selectedBoneIdRef.current,
              weightCleanupRef.current.strayThreshold
            );
            callbacksRef.current.onWeightBrushCommit?.(targetId, version, stats);
          }
        }
        return;
      }
      if (isGizmoDragging) return;
      if (weightCleanupRef.current.active) return; // Don't deselect while navigating in Weight Cleanup
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return; // Was an orbit/pan drag
      if (e.button !== 0) return;

      const rect = renderer.domElement.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      _pointer.x = (localX / rect.width) * 2 - 1;
      _pointer.y = -(localY / rect.height) * 2 + 1;

      const pickRadiusPx = isMobileRef.current ? 36 : 26;
      const _proj = new THREE.Vector3();
      const pickClosestMarker = (markers: THREE.Object3D[]): THREE.Object3D | null => {
        let bestObj: THREE.Object3D | null = null;
        let bestScore = Infinity;
        for (const m of markers) {
          m.getWorldPosition(_proj);
          _proj.project(camera);
          if (_proj.z < -1 || _proj.z > 1) continue;
          const sx = (_proj.x * 0.5 + 0.5) * rect.width;
          const sy = (-_proj.y * 0.5 + 0.5) * rect.height;
          const distPx = Math.hypot(sx - localX, sy - localY);
          if (distPx <= pickRadiusPx) {
            // Slight bias away from 'root' so clicks near hips/ankles pick those instead
            const idTag = String(
              m.userData.guideJointId ?? m.userData.boneId ?? ''
            ).toLowerCase();
            const rootPenalty = idTag === 'root' ? 6 : 0;
            const score = distPx + rootPenalty + _proj.z * 0.5;
            if (score < bestScore) {
              bestScore = score;
              bestObj = m;
            }
          }
        }
        return bestObj;
      };

      // Priority 1: Auto-Rig Guide Mode — pick closest joint marker in screen space
      if (selectedIdRef.current) {
        const grp = objectMapRef.current.get(selectedIdRef.current);
        grp?.updateMatrixWorld(true);
        const activeGuide = guideOverlayMapRef.current.get(selectedIdRef.current);
        if (activeGuide && activeGuide.container.visible) {
          const hit = pickClosestMarker(Array.from(activeGuide.markers.values()));
          if (hit && hit.userData.studioId && hit.userData.guideJointId) {
            callbacksRef.current.onSelectGuideJoint(
              hit.userData.studioId as string,
              hit.userData.guideJointId as string
            );
            return;
          }
        }
      }

      // Priority 2: Bound Rig Overlay — pick closest bone joint marker in screen space
      // (works whenever the joint overlay is visible, even if Pose Mode wasn't pre-enabled)
      if (selectedIdRef.current) {
        const activeRig = rigOverlayMapRef.current.get(selectedIdRef.current);
        if (activeRig && activeRig.jointGroup.visible) {
          activeRig.jointGroup.updateMatrixWorld(true);
          const hit = pickClosestMarker(activeRig.jointGroup.children);
          if (hit && hit.userData.studioId && hit.userData.boneId) {
            callbacksRef.current.onSelectBone(
              hit.userData.studioId as string,
              hit.userData.boneId as string
            );
            return;
          }
        }
      }

      _raycaster.setFromCamera(_pointer, camera);

      const candidates = Array.from(objectMapRef.current.values()).filter((g) => g.visible);
      const hits = _raycaster.intersectObjects(candidates, true);
      if (hits.length > 0) {
        let cur: THREE.Object3D | null = hits[0].object;
        while (cur && !cur.userData.studioId) {
          cur = cur.parent;
        }
        if (cur?.userData.studioId) {
          const hitId = cur.userData.studioId as string;
          // Avoid resetting active joint/bone selection when tapping near a joint on the same object
          if (hitId === selectedIdRef.current) {
            const hasGuide = Boolean(guideOverlayMapRef.current.get(hitId)?.container.visible);
            const hasRig = Boolean(rigOverlayMapRef.current.get(hitId)?.jointGroup.visible);
            if (hasGuide || (rigPoseModeRef.current && hasRig)) {
              return;
            }
          }
          callbacksRef.current.onSelectObject(hitId);
        }
      } else {
        callbacksRef.current.onSelectObject(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      if (isDisposed || !container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      orbit.removeEventListener('start', onOrbitStart);
      orbit.removeEventListener('change', onOrbitChange);
      transform.removeEventListener('dragging-changed', onDraggingChanged);
      transform.removeEventListener('objectChange', onObjectChange);
      transform.removeEventListener('change', requestRender);
      scene.remove(brushRing);
      ringGeo.dispose();
      ringMat.dispose();
      brushRingRef.current = null;
      transform.dispose();
      orbit.dispose();

      guideOverlayMapRef.current.forEach((guide) => {
        guide.container.parent?.remove(guide.container);
        disposeGuideOverlay(guide);
      });
      guideOverlayMapRef.current.clear();
      rigOverlayMapRef.current.forEach((rig) => {
        scene.remove(rig.skeletonHelper);
        scene.remove(rig.jointGroup);
        rig.skeletonHelper.dispose();
        rig.jointMarkers.forEach((m) => {
          (m.material as THREE.Material).dispose();
        });
        const firstMarker = rig.jointMarkers.values().next().value as THREE.Mesh | undefined;
        firstMarker?.geometry.dispose();
      });
      rigOverlayMapRef.current.clear();
      objectMapRef.current.forEach((grp) => disposeGroupResources(grp));
      objectMapRef.current.clear();
      floorGeo.dispose();
      floorMat.dispose();
      envTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Sync Scene Objects, Transforms, Materials, Bone Poses, Auto-Rig Guides, Rig Overlays, and Shading Mode
  useEffect(() => {
    const scene = sceneRef.current;
    const transform = transformRef.current;
    if (!scene || !transform) return;

    const existingMap = objectMapRef.current;
    const rigMap = rigOverlayMapRef.current;
    const guideMap = guideOverlayMapRef.current;
    const incomingIds = new Set(objects.map((o) => o.id));

    // Remove deleted objects & their rig / guide overlays
    existingMap.forEach((grp, id) => {
      if (!incomingIds.has(id)) {
        const guide = guideMap.get(id);
        if (guide) {
          if (transform.object && transform.object.userData.studioId === id && transform.object.userData.guideJointId) {
            transform.detach();
          }
          grp.remove(guide.container);
          disposeGuideOverlay(guide);
          guideMap.delete(id);
        }
        const rig = rigMap.get(id);
        if (rig) {
          if (transform.object && transform.object.userData.boneId) {
            rig.boneMap.forEach((b) => {
              if (transform.object === b) transform.detach();
            });
          }
          scene.remove(rig.skeletonHelper);
          scene.remove(rig.jointGroup);
          rig.skeletonHelper.dispose();
          rig.jointMarkers.forEach((m) => (m.material as THREE.Material).dispose());
          const firstMarker = rig.jointMarkers.values().next().value as THREE.Mesh | undefined;
          firstMarker?.geometry.dispose();
          rigMap.delete(id);
        }
        if (transform.object === grp) {
          transform.detach();
        }
        scene.remove(grp);
        disposeGroupResources(grp);
        existingMap.delete(id);
        appliedWeightVersionRef.current.delete(id);
        clearWeightCacheForObject(id);
      }
    });

    // Add or update objects (rebuilding GLB cleanly whenever rigRevision changes)
    objects.forEach((objData) => {
      let grp = existingMap.get(objData.id);
      const targetRev = objData.rigRevision ?? 0;
      const needsRebuild =
        !grp ||
        grp.userData.kind !== objData.kind ||
        (objData.kind === 'glb' && (grp.userData.rigRevision ?? 0) !== targetRev) ||
        (objData.kind === 'glb' &&
          Boolean(grp.userData.glbAssetMissing) &&
          hasGlbAsset(objData.glbAssetId));

      if (needsRebuild) {
        if (grp) {
          const oldGuide = guideMap.get(objData.id);
          if (oldGuide) {
            if (transform.object?.userData.guideJointId && transform.object.userData.studioId === objData.id) {
              transform.detach();
            }
            grp.remove(oldGuide.container);
            disposeGuideOverlay(oldGuide);
            guideMap.delete(objData.id);
          }
          const oldRig = rigMap.get(objData.id);
          if (oldRig) {
            if (transform.object?.userData.boneId) {
              oldRig.boneMap.forEach((b) => {
                if (transform.object === b) transform.detach();
              });
            }
            scene.remove(oldRig.skeletonHelper);
            scene.remove(oldRig.jointGroup);
            oldRig.skeletonHelper.dispose();
            rigMap.delete(objData.id);
          }
          if (transform.object === grp) transform.detach();
          scene.remove(grp);
          disposeGroupResources(grp);
        }
        grp = createObject3DFromData(objData);
        scene.add(grp);
        existingMap.set(objData.id, grp);
        if (objData.kind === 'glb') {
          captureBaseWeights(objData.id, grp);
          appliedWeightVersionRef.current.set(objData.id, undefined);
        }

        if (objData.kind === 'glb' && objData.bones && objData.bones.length > 0) {
          const rigEntry = createRigOverlay(grp, objData.id);
          if (rigEntry) {
            scene.add(rigEntry.skeletonHelper);
            scene.add(rigEntry.jointGroup);
            rigMap.set(objData.id, rigEntry);
          }
        }
      }

      if (!grp) return;
      grp.visible = objData.visible;

      // Avoid overwriting live gizmo object while actively dragging
      const isActivelyDragged = transform.object === grp && transform.dragging;
      if (!isActivelyDragged) {
        grp.position.set(objData.position[0], objData.position[1], objData.position[2]);
        _euler.set(
          THREE.MathUtils.degToRad(objData.rotation[0]),
          THREE.MathUtils.degToRad(objData.rotation[1]),
          THREE.MathUtils.degToRad(objData.rotation[2]),
          'XYZ'
        );
        grp.rotation.copy(_euler);
        grp.scale.set(
          Math.max(0.001, objData.scale[0]),
          Math.max(0.001, objData.scale[1]),
          Math.max(0.001, objData.scale[2])
        );
      }

      // Sync Auto-Rig Guide Joint Markers (pre-bind adjustment step)
      const isGuideMode = objData.kind === 'glb' && objData.autoRig?.status === 'guide';
      let guideEntry = guideMap.get(objData.id);
      if (isGuideMode && objData.autoRig) {
        if (!guideEntry) {
          guideEntry = createGuideOverlay(objData.id, objData.autoRig.joints);
          grp.add(guideEntry.container);
          guideMap.set(objData.id, guideEntry);
        }
        guideEntry.jointDefs = objData.autoRig.joints;
        guideEntry.container.visible = objData.visible;
        const mobileMul = isMobile ? 1.18 : 1.0;
        const scaleMul = mobileMul * Math.max(0.25, Math.min(2.5, boneMarkerScale));
        for (const j of objData.autoRig.joints) {
          const marker = guideEntry.markers.get(j.id);
          if (!marker) continue;
          const isBeingDragged = transform.object === marker && transform.dragging;
          if (!isBeingDragged) {
            marker.position.set(j.position[0], j.position[1], j.position[2]);
          }
          const baseR = guideEntry.jointBaseRadii.get(j.id) ?? 0.016;
          const isSelectedJoint =
            objData.id === selectedId && j.id === selectedGuideJointId;
          marker.scale.setScalar(baseR * scaleMul * (isSelectedJoint ? 1.45 : 1.0));
          const mat = marker.material as THREE.MeshBasicMaterial;
          if (isSelectedJoint) {
            mat.color.set('#ffffff');
          } else {
            mat.color.set(
              j.group === 'leftArm' || j.group === 'leftLeg'
                ? '#38bdf8'
                : j.group === 'rightArm' || j.group === 'rightLeg'
                ? '#fb7185'
                : '#fbbf24'
            );
          }
        }
        updateGuideOverlayLines(guideEntry);
      } else if (guideEntry) {
        if (transform.object?.userData.guideJointId && transform.object.userData.studioId === objData.id) {
          transform.detach();
        }
        grp.remove(guideEntry.container);
        disposeGuideOverlay(guideEntry);
        guideMap.delete(objData.id);
      }

      // Sync bone poses & rig overlay visibility
      const rig = rigMap.get(objData.id);
      if (rig) {
        if (objData.bonePoses) {
          rig.boneMap.forEach((bone, boneId) => {
            const isBoneDragged = transform.object === bone && transform.dragging;
            if (isBoneDragged) return;
            const pose = objData.bonePoses?.[boneId];
            if (pose) {
              bone.rotation.set(
                THREE.MathUtils.degToRad(pose.rotation[0]),
                THREE.MathUtils.degToRad(pose.rotation[1]),
                THREE.MathUtils.degToRad(pose.rotation[2]),
                'XYZ'
              );
              const restPos = bone.userData.restPosition as Vec3Tuple | undefined;
              if (restPos) {
                const off = pose.position ?? [0, 0, 0];
                bone.position.set(
                  restPos[0] + off[0],
                  restPos[1] + off[1],
                  restPos[2] + off[2]
                );
              }
            }
          });
        }
        grp.updateMatrixWorld(true);
        const showOverlay =
          objData.visible && (objData.showRigOverlay ?? rigPoseMode) && !isGuideMode;
        rig.skeletonHelper.visible = showOverlay;
        rig.jointGroup.visible = showOverlay;
        if (showOverlay) {
          updateRigOverlayMarkers(
            rig,
            selectedBoneId,
            objData.id === selectedId,
            isMobile,
            boneMarkerScale
          );
        }
      }

      // Sync Undo/Redo skin-weight version snapshot for SkinnedMesh GLBs
      if (objData.kind === 'glb') {
        const appliedVer = appliedWeightVersionRef.current.get(objData.id);
        if (appliedVer !== objData.weightVersion) {
          applyWeightVersion(objData.id, grp, objData.weightVersion);
          appliedWeightVersionRef.current.set(objData.id, objData.weightVersion);
        }
      }

      // Live Weight Cleanup heatmap overlay on selected rigged object
      const showHeatmap =
        weightCleanupMode && objData.id === selectedId && objData.visible;
      updateWeightHeatmap(grp, selectedBoneId, showHeatmap);

      applyShadingToGroup(grp, objData, shadingMode, objData.id === selectedId);
    });

    // Update live weight stats when Weight Cleanup mode is active
    if (weightCleanupMode && selectedId) {
      const targetGrp = existingMap.get(selectedId);
      const stats = targetGrp
        ? computeBoneWeightStats(targetGrp, selectedBoneId, weightStrayThreshold)
        : null;
      callbacksRef.current.onWeightStatsChange?.(stats);
    } else if (brushRingRef.current) {
      brushRingRef.current.visible = false;
    }

    // Sync inverted / non-manifold / open boundary winding diagnostic overlay
    const activeDiagObj = meshDiagnosticsEnabled && selectedId
      ? objects.find((o) => o.id === selectedId)
      : null;
    const nextDiagKey = activeDiagObj
      ? `${activeDiagObj.id}:${activeDiagObj.rigRevision ?? 0}:${activeDiagObj.weightVersion ?? ''}`
      : '';
    if (nextDiagKey !== diagKeyRef.current) {
      existingMap.forEach((g) => clearDiagnosticOverlays(g));
      diagKeyRef.current = nextDiagKey;
      if (activeDiagObj) {
        const targetGrp = existingMap.get(activeDiagObj.id);
        const stats = targetGrp ? applyDiagnosticOverlay(targetGrp, true) : null;
        callbacksRef.current.onMeshDiagnosticsChange?.(stats);
      } else {
        callbacksRef.current.onMeshDiagnosticsChange?.(null);
      }
    }

    // Attach TransformControls gizmo: disabled in Weight Cleanup > guide joint > posed bone > scene object
    if (selectedId && !weightCleanupMode) {
      const targetGroup = existingMap.get(selectedId);
      const activeObj = objects.find((o) => o.id === selectedId);
      const guide = guideMap.get(selectedId);
      const rig = rigMap.get(selectedId);

      const targetGuideMarker =
        activeObj?.autoRig?.status === 'guide' && selectedGuideJointId && guide
          ? guide.markers.get(selectedGuideJointId) ?? null
          : null;

      const targetBone =
        !targetGuideMarker && rigPoseMode && selectedBoneId && rig
          ? rig.boneMap.get(selectedBoneId) ?? null
          : null;

      if (targetGuideMarker && targetGroup?.visible) {
        transform.setMode('translate');
        if (transform.object !== targetGuideMarker) {
          transform.attach(targetGuideMarker);
        }
      } else if (targetBone && targetGroup?.visible) {
        transform.setMode(transformMode === 'translate' ? 'translate' : 'rotate');
        if (transform.object !== targetBone) {
          transform.attach(targetBone);
        }
      } else if (targetGroup && targetGroup.visible) {
        transform.setMode(transformMode);
        if (transform.object !== targetGroup) {
          transform.attach(targetGroup);
        }
      } else {
        transform.detach();
      }
    } else {
      transform.detach();
    }

    requestRenderRef.current();
  }, [
    objects,
    selectedId,
    selectedBoneId,
    selectedGuideJointId,
    rigPoseMode,
    transformMode,
    weightCleanupMode,
    weightStrayThreshold,
    boneMarkerScale,
    meshDiagnosticsEnabled,
    shadingMode,
    isMobile,
  ]);

  // Sync Transform Mode & Gizmo Size for Touch vs Desktop
  useEffect(() => {
    const transform = transformRef.current;
    if (transform) {
      const attached = transform.object;
      if (attached?.userData.guideJointId) {
        transform.setMode('translate');
      } else if (attached?.userData.boneId) {
        transform.setMode(transformMode === 'translate' ? 'translate' : 'rotate');
      } else {
        transform.setMode(transformMode);
      }
      transform.setSize(isMobile ? 1.15 : 0.85);
      requestRenderRef.current();
    }
  }, [transformMode, isMobile]);

  // Expose deterministic offline shot renderer + live weight-cleanup operations
  useImperativeHandle(
    ref,
    () => ({
      runWeightOperation: (objectId, op, boneId, param) => {
        const grp = objectMapRef.current.get(objectId);
        if (!grp) return null;
        const meshes = collectSkinnedMeshes(grp);
        if (meshes.length === 0) return null;

        let message = 'Updated skin weights';
        if (op === 'resetBase') {
          resetToBaseWeights(objectId, grp);
          message = 'Reset weights to initial bind';
        } else if (op === 'normalize') {
          let totalFixed = 0;
          for (const sm of meshes) totalFixed += normalizeMeshWeights(sm);
          message = totalFixed > 0
            ? `Normalized ${totalFixed} unnormalized vert${totalFixed === 1 ? 'ex' : 'ices'}`
            : 'All vertex weights already sum to 1.0';
        } else if (op === 'prune') {
          const threshold = param ?? 0.02;
          let totalPruned = 0;
          for (const sm of meshes) totalPruned += pruneSmallWeights(sm, threshold);
          message = `Pruned ${totalPruned} influence${totalPruned === 1 ? '' : 's'} (< ${Math.round(threshold * 100)}%) & normalized`;
        } else if (op === 'clearStray') {
          const threshold = param ?? weightCleanupRef.current.strayThreshold;
          let totalCleared = 0;
          for (const sm of meshes) totalCleared += clearStrayWeights(sm, threshold);
          message = `Cleared ${totalCleared} stray influence${totalCleared === 1 ? '' : 's'}`;
        } else if (op === 'smooth') {
          const strength = param ?? weightCleanupRef.current.strength;
          for (const sm of meshes) {
            const boneIndex = boneId ? findBoneIndexInMesh(sm, boneId) : -1;
            smoothMeshWeights(sm, boneIndex >= 0 ? boneIndex : null, strength, 1);
          }
          message = boneId ? 'Smoothed bone weights' : 'Smoothed all weights';
        } else if (op === 'scaleBone') {
          const mult = param ?? 1.0;
          if (!boneId) return null;
          for (const sm of meshes) {
            const boneIndex = findBoneIndexInMesh(sm, boneId);
            if (boneIndex >= 0) scaleBoneInfluence(sm, boneIndex, mult);
          }
          message = `Scaled bone influence (${mult.toFixed(2)}x)`;
        }

        const version = saveWeightVersion(objectId, grp);
        appliedWeightVersionRef.current.set(objectId, version);
        if (weightCleanupRef.current.active && selectedIdRef.current === objectId) {
          updateWeightHeatmap(grp, boneId, true);
        }
        const stats = computeBoneWeightStats(
          grp,
          boneId,
          weightCleanupRef.current.strayThreshold
        );
        requestRenderRef.current();
        return { version, stats, message };
      },
      renderShotExport: async (
        config,
        projectName,
        exportObjects,
        onProgress,
        isCancelled
      ): Promise<ViewportExportResult> => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const activeCam = cameraRef.current;
        const transform = transformRef.current;
        const container = canvasMountRef.current;

        if (!renderer || !scene || !activeCam || !transform || !container) {
          return { cancelled: false, message: 'Viewport is not ready for export.' };
        }

        const targetW = config.resolution === '1080p' ? 1920 : 1280;
        const targetH = config.resolution === '1080p' ? 1080 : 720;
        const total = Math.max(1, config.endFrame - config.startFrame + 1);
        const safeName =
          projectName
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-_]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'animistia_render';

        // Snapshot viewport state for clean restoration
        const origW = container.clientWidth || 800;
        const origH = container.clientHeight || 600;
        const origPixelRatio = renderer.getPixelRatio();
        const origAspect = activeCam.aspect;
        const gizmoHelper = transform.getHelper();
        const origGizmoVis = gizmoHelper.visible;
        const origAttached = transform.object;

        const hiddenHelpers: Array<{ obj: THREE.Object3D; vis: boolean }> = [];
        const savedTransforms: Array<{
          grp: THREE.Group;
          pos: THREE.Vector3;
          rot: THREE.Euler;
          scale: THREE.Vector3;
        }> = [];

        objectMapRef.current.forEach((grp) => {
          savedTransforms.push({
            grp,
            pos: grp.position.clone(),
            rot: grp.rotation.clone(),
            scale: grp.scale.clone(),
          });
          grp.traverse((child) => {
            if (child.userData.isHelperProxy) {
              hiddenHelpers.push({ obj: child, vis: child.visible });
              child.visible = false;
            }
          });
        });

        rigOverlayMapRef.current.forEach((rig) => {
          hiddenHelpers.push({ obj: rig.skeletonHelper, vis: rig.skeletonHelper.visible });
          hiddenHelpers.push({ obj: rig.jointGroup, vis: rig.jointGroup.visible });
          rig.skeletonHelper.visible = false;
          rig.jointGroup.visible = false;
        });

        guideOverlayMapRef.current.forEach((guide) => {
          hiddenHelpers.push({ obj: guide.container, vis: guide.container.visible });
          guide.container.visible = false;
        });

        if (brushRingRef.current) {
          hiddenHelpers.push({ obj: brushRingRef.current, vis: brushRingRef.current.visible });
          brushRingRef.current.visible = false;
        }

        gizmoHelper.visible = false;
        renderer.setPixelRatio(1);
        renderer.setSize(targetW, targetH, false);

        // Configure render camera (Active View or Scene Camera)
        const sceneCamData =
          config.cameraId !== 'active'
            ? exportObjects.find((o) => o.id === config.cameraId && o.kind === 'camera')
            : null;
        const exportCam = activeCam.clone();
        exportCam.aspect = targetW / targetH;
        exportCam.updateProjectionMatrix();

        const waitGpuFlush = async () => {
          if (isSoftwareGlRef.current) {
            const gl = renderer.getContext() as WebGL2RenderingContext;
            if (typeof gl.fenceSync === 'function') {
              const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
              gl.flush();
              await new Promise<void>((resolve) => {
                const poll = () => {
                  const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
                  if (status === gl.UNSIGNALED) {
                    window.setTimeout(poll, 4);
                  } else {
                    if (sync) gl.deleteSync(sync);
                    resolve();
                  }
                };
                poll();
              });
            }
          }
          // Yield to keep progress bar & Cancel button responsive
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        };

        const applyFrameToScene = (frame: number) => {
          for (const objData of exportObjects) {
            const grp = objectMapRef.current.get(objData.id);
            if (!grp) continue;
            const evaluated = evaluateObjectAtFrame(objData, frame);
            grp.position.set(evaluated.position[0], evaluated.position[1], evaluated.position[2]);
            grp.rotation.set(
              THREE.MathUtils.degToRad(evaluated.rotation[0]),
              THREE.MathUtils.degToRad(evaluated.rotation[1]),
              THREE.MathUtils.degToRad(evaluated.rotation[2]),
              'XYZ'
            );
            grp.scale.set(
              Math.max(0.001, evaluated.scale[0]),
              Math.max(0.001, evaluated.scale[1]),
              Math.max(0.001, evaluated.scale[2])
            );

            const rig = rigOverlayMapRef.current.get(objData.id);
            if (rig && objData.bones && objData.bones.length > 0) {
              const poses = evaluateBonePosesAtFrame(objData, frame);
              rig.boneMap.forEach((bone, boneId) => {
                const p = poses[boneId];
                if (p) {
                  bone.rotation.set(
                    THREE.MathUtils.degToRad(p.rotation[0]),
                    THREE.MathUtils.degToRad(p.rotation[1]),
                    THREE.MathUtils.degToRad(p.rotation[2]),
                    'XYZ'
                  );
                  const restPos = bone.userData.restPosition as Vec3Tuple | undefined;
                  if (restPos) {
                    const off = p.position ?? [0, 0, 0];
                    bone.position.set(
                      restPos[0] + off[0],
                      restPos[1] + off[1],
                      restPos[2] + off[2]
                    );
                  }
                }
              });
            }
          }

          if (sceneCamData) {
            const camEval = evaluateObjectAtFrame(sceneCamData, frame);
            exportCam.position.set(camEval.position[0], camEval.position[1], camEval.position[2]);
            exportCam.rotation.set(
              THREE.MathUtils.degToRad(camEval.rotation[0]),
              THREE.MathUtils.degToRad(camEval.rotation[1]),
              THREE.MathUtils.degToRad(camEval.rotation[2]),
              'XYZ'
            );
            exportCam.fov = sceneCamData.camera?.fov ?? 45;
            exportCam.updateProjectionMatrix();
          } else {
            exportCam.position.copy(activeCam.position);
            exportCam.quaternion.copy(activeCam.quaternion);
            exportCam.fov = activeCam.fov;
            exportCam.updateProjectionMatrix();
          }
        };

        const capturePngBlob = (): Promise<Blob | null> =>
          new Promise((resolve) => renderer.domElement.toBlob(resolve, 'image/png'));

        let effectiveFormat = config.format;
        let usedFallback = false;
        let cancelled = false;

        try {
          const videoMime = effectiveFormat === 'video' ? pickSupportedVideoMime() : null;
          if (effectiveFormat === 'video' && !videoMime) {
            effectiveFormat = 'png-zip';
            usedFallback = true;
          }

          if (effectiveFormat === 'video' && videoMime) {
            const offscreen2d = document.createElement('canvas');
            offscreen2d.width = targetW;
            offscreen2d.height = targetH;
            const ctx = offscreen2d.getContext('2d');
            if (!ctx || typeof offscreen2d.captureStream !== 'function') {
              effectiveFormat = 'png-zip';
              usedFallback = true;
            } else {
              const stream = offscreen2d.captureStream(0);
              const videoTrack = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
              const recorder = new MediaRecorder(stream, {
                mimeType: videoMime,
                videoBitsPerSecond: targetW >= 1920 ? 8_000_000 : 4_500_000,
              });
              const chunks: BlobPart[] = [];
              recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) chunks.push(ev.data);
              };

              const stoppedPromise = new Promise<Blob>((resolve) => {
                recorder.onstop = () => {
                  resolve(new Blob(chunks, { type: videoMime }));
                };
              });

              recorder.start();

              const frameIntervalMs = 1000 / config.fps;
              for (let i = 0; i < total; i++) {
                if (isCancelled()) {
                  cancelled = true;
                  break;
                }
                const f = config.startFrame + i;
                onProgress(i + 1, total, `Encoding frame ${f}...`);
                applyFrameToScene(f);
                renderer.render(scene, exportCam);
                ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);
                if (videoTrack && typeof videoTrack.requestFrame === 'function') {
                  videoTrack.requestFrame();
                }
                await waitGpuFlush();
                // Space frames gently so timestamps remain monotonic for MediaRecorder
                await new Promise<void>((r) =>
                  window.setTimeout(r, Math.max(12, Math.round(frameIntervalMs)))
                );
              }

              recorder.stop();
              const videoBlob = await stoppedPromise;
              stream.getTracks().forEach((t) => t.stop());

              if (!cancelled && videoBlob.size > 0) {
                const ext = videoMime.startsWith('video/mp4') ? 'mp4' : 'webm';
                const url = URL.createObjectURL(videoBlob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = `${safeName}_${config.resolution}_${config.fps}fps.${ext}`;
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);
                return {
                  cancelled: false,
                  message: `Exported ${total}-frame ${ext.toUpperCase()} (${config.resolution}, ${config.fps} FPS).`,
                };
              }
            }
          }

          if (effectiveFormat === 'png-zip' && !cancelled) {
            const zip = new JSZip();
            const folder = zip.folder(safeName) ?? zip;
            for (let i = 0; i < total; i++) {
              if (isCancelled()) {
                cancelled = true;
                break;
              }
              const f = config.startFrame + i;
              onProgress(i + 1, total, `Rendering frame ${f}...`);
              applyFrameToScene(f);
              renderer.render(scene, exportCam);
              const blob = await capturePngBlob();
              if (blob) {
                folder.file(`frame_${String(f).padStart(4, '0')}.png`, blob);
              }
              await waitGpuFlush();
            }

            if (!cancelled) {
              onProgress(total, total, 'Packaging ZIP archive...');
              const zipBlob = await zip.generateAsync({ type: 'blob' });
              const url = URL.createObjectURL(zipBlob);
              const anchor = document.createElement('a');
              anchor.href = url;
              anchor.download = `${safeName}_frames_${config.startFrame}-${config.endFrame}.zip`;
              document.body.appendChild(anchor);
              anchor.click();
              document.body.removeChild(anchor);
              URL.revokeObjectURL(url);
              return {
                cancelled: false,
                usedFallback,
                message: usedFallback
                  ? `Video encoder unavailable; exported ${total} PNG frames as ZIP instead.`
                  : `Exported ${total} PNG frames as ZIP (${config.resolution}).`,
              };
            }
          }

          if (effectiveFormat === 'png-seq' && !cancelled) {
            for (let i = 0; i < total; i++) {
              if (isCancelled()) {
                cancelled = true;
                break;
              }
              const f = config.startFrame + i;
              onProgress(i + 1, total, `Downloading frame ${f}...`);
              applyFrameToScene(f);
              renderer.render(scene, exportCam);
              const blob = await capturePngBlob();
              if (blob) {
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = `${safeName}_${String(f).padStart(4, '0')}.png`;
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);
              }
              await waitGpuFlush();
              await new Promise<void>((r) => window.setTimeout(r, 90));
            }
            if (!cancelled) {
              return {
                cancelled: false,
                message: `Downloaded ${total} sequential PNG frames (${config.resolution}).`,
              };
            }
          }

          return { cancelled: true, message: 'Render cancelled.' };
        } finally {
          // Restore viewport state cleanly
          savedTransforms.forEach(({ grp, pos, rot, scale }) => {
            grp.position.copy(pos);
            grp.rotation.copy(rot);
            grp.scale.copy(scale);
          });
          hiddenHelpers.forEach(({ obj, vis }) => {
            obj.visible = vis;
          });
          gizmoHelper.visible = origGizmoVis;
          if (origAttached) transform.attach(origAttached);
          renderer.setPixelRatio(origPixelRatio);
          renderer.setSize(origW, origH, true);
          activeCam.aspect = origAspect;
          activeCam.updateProjectionMatrix();
          requestRenderRef.current();
        }
      },
    }),
    []
  );

  // Sync Studio Lighting & Backdrop
  useEffect(() => {
    const scene = sceneRef.current;
    const rig = lightsRef.current;
    if (!scene || !rig) return;

    scene.background = new THREE.Color(lighting.backdropColor);
    scene.fog = new THREE.FogExp2(lighting.backdropColor, 0.022);
    rig.ambient.intensity = shadingMode === 'solid' ? 0.65 : lighting.ambientIntensity;
    rig.hemi.color.set(lighting.hemiSkyColor);
    rig.hemi.groundColor.set(lighting.hemiGroundColor);
    rig.hemi.intensity = shadingMode === 'solid' ? 0.7 : lighting.hemiIntensity;
    rig.key.color.set(lighting.keyColor);
    rig.key.intensity = shadingMode === 'solid' ? 1.1 : lighting.keyIntensity;
    rig.key.castShadow = shadingMode === 'rendered';
    scene.environment = shadingMode === 'rendered' ? rig.envTexture : null;
    rig.floor.visible = shadingMode !== 'wireframe';

    requestRenderRef.current();
  }, [lighting, shadingMode]);

  // Handle Smooth Camera Preset Transitions
  useEffect(() => {
    if (!cameraPresetRequest) return;
    camTransitionRef.current.targetPos.set(...cameraPresetRequest.position);
    camTransitionRef.current.targetLook.set(...cameraPresetRequest.target);
    camTransitionRef.current.targetFov = cameraPresetRequest.fov ?? 45;
    camTransitionRef.current.active = true;
    requestRenderRef.current();
  }, [cameraPresetRequest]);

  const handleResetView = () => {
    camTransitionRef.current.targetPos.set(5.4, 3.6, 6.2);
    camTransitionRef.current.targetLook.set(0, 0.65, 0);
    camTransitionRef.current.targetFov = 45;
    camTransitionRef.current.active = true;
    requestRenderRef.current();
  };

  return (
    <div className="relative flex-1 min-w-0 min-h-0 bg-[#13161c] overflow-hidden select-none touch-none">
      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="w-full h-full touch-none" />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#13161c] text-slate-300 text-sm">
          WebGL rendering context paused. Restoring studio viewport...
        </div>
      )}

      {/* Top Viewport Toolbar (Shading + Gizmo Mode + Reset Cam) */}
      <div
        className={`absolute z-10 flex flex-wrap items-center gap-1.5 ${
          isMobile ? 'top-2 left-2 right-2 justify-between' : 'top-3 left-3 gap-2'
        }`}
      >
        <div className="flex items-center p-0.5 rounded-lg bg-[#181b22] border border-[#2b2f3a]">
          {(['wireframe', 'solid', 'rendered'] as ShadingMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeShading(mode)}
              className={`${
                isMobile ? 'px-2.5 min-h-[36px] text-[11px]' : 'px-2.5 py-1 text-xs'
              } font-medium rounded capitalize transition-colors whitespace-nowrap shrink-0 ${
                shadingMode === mode
                  ? 'bg-[#2a2f3d] text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {isMobile && mode === 'wireframe' ? 'Wire' : mode}
            </button>
          ))}
        </div>

        <div className="flex items-center p-0.5 rounded-lg bg-[#181b22] border border-[#2b2f3a]">
          <button
            type="button"
            onClick={() => onChangeTransformMode('translate')}
            title="Move / Translate (G)"
            className={`flex items-center gap-1 ${
              isMobile ? 'px-2.5 min-h-[36px] text-[11px]' : 'px-2 py-1 text-xs'
            } font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              transformMode === 'translate'
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            <span>Move</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTransformMode('rotate')}
            title="Rotate (R)"
            className={`flex items-center gap-1 ${
              isMobile ? 'px-2.5 min-h-[36px] text-[11px]' : 'px-2 py-1 text-xs'
            } font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              transformMode === 'rotate'
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Rotate</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeTransformMode('scale')}
            title="Scale (S)"
            className={`flex items-center gap-1 ${
              isMobile ? 'px-2.5 min-h-[36px] text-[11px]' : 'px-2 py-1 text-xs'
            } font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              transformMode === 'scale'
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Scale</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleResetView}
          title="Reset Studio Camera"
          className={`flex items-center gap-1.5 font-medium rounded-lg bg-[#181b22] border border-[#2b2f3a] text-slate-300 hover:text-white hover:border-[#3c4252] transition-colors whitespace-nowrap shrink-0 ${
            isMobile ? 'px-2.5 min-h-[38px] text-[11px]' : 'px-2.5 py-1.5 text-xs'
          }`}
        >
          <Camera className="w-3.5 h-3.5 text-slate-400" />
          <span>{isMobile ? 'Reset' : 'Reset Cam'}</span>
        </button>

        {selectedId &&
          Boolean(objects.find((o) => o.id === selectedId)?.bones?.length) &&
          onToggleRigPoseMode && (
            <>
              <button
                type="button"
                onClick={onToggleRigPoseMode}
                title="Toggle Rig Bone Pose Mode"
                className={`flex items-center gap-1.5 font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isMobile ? 'px-2.5 min-h-[38px] text-[11px]' : 'px-2.5 py-1.5 text-xs'
                } ${
                  rigPoseMode
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-300'
                    : 'bg-[#181b22] border-[#2b2f3a] text-slate-300 hover:text-white'
                }`}
              >
                <Bone className="w-3.5 h-3.5" />
                <span>{rigPoseMode ? 'Pose: On' : 'Pose Rig'}</span>
              </button>
              {onToggleRigOverlay && (() => {
                const activeRigObj = objects.find((o) => o.id === selectedId);
                const overlayOn = activeRigObj?.showRigOverlay ?? rigPoseMode;
                return (
                  <button
                    type="button"
                    onClick={() => onToggleRigOverlay(selectedId)}
                    title={overlayOn ? 'Hide bone joint spheres' : 'Show bone joint spheres'}
                    aria-label={overlayOn ? 'Hide bone joint spheres' : 'Show bone joint spheres'}
                    className={`flex items-center gap-1 font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      isMobile ? 'px-2.5 min-h-[38px] text-[11px]' : 'px-2 py-1.5 text-xs'
                    } ${
                      overlayOn
                        ? 'bg-[#1d2330] border-sky-500/40 text-sky-300'
                        : 'bg-[#181b22] border-[#2b2f3a] text-slate-400 hover:text-white'
                    }`}
                  >
                    {overlayOn ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{overlayOn ? 'Joints' : 'Hidden'}</span>
                  </button>
                );
              })()}
            </>
          )}
      </div>

      {/* Desktop Top-Right Inspector Toggle */}
      {!isMobile && (
        <div className="absolute top-3 right-3 z-10">
          <button
            type="button"
            onClick={onToggleInspector}
            title="Toggle Inspector (N)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#181b22] border border-[#2b2f3a] text-slate-300 hover:text-white hover:border-[#3c4252] transition-colors whitespace-nowrap shrink-0"
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>Inspector</span>
          </button>
        </div>
      )}

      {/* Active Weight Cleanup Mode Banner (with touch-friendly Exit) */}
      {weightCleanupMode && onExitWeightCleanup && (
        <div
          className={`absolute z-20 flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#181b22] border border-amber-500/60 text-xs text-slate-200 ${
            isMobile
              ? 'bottom-16 left-2 right-2 justify-between'
              : 'top-14 left-1/2 -translate-x-1/2'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Brush className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate font-medium">
              Weight Cleanup:{' '}
              <span className="text-amber-300 capitalize">{weightBrushMode}</span>
              {weightStats && (
                <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                  {weightStats.affectedCount}v · {weightStats.strayCount} stray
                </span>
              )}
            </span>
          </span>
          <button
            type="button"
            onClick={onExitWeightCleanup}
            className={`px-2.5 rounded bg-amber-500 text-[#111215] font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 ${
              isMobile ? 'min-h-[38px] text-xs' : 'py-1 text-[11px]'
            }`}
          >
            Exit Cleanup
          </button>
        </div>
      )}

      {/* Active Auto-Rig Guide Setup Banner (clearly explains pre-bind placement + one-tap Bind) */}
      {!weightCleanupMode &&
        selectedId &&
        objects.find((o) => o.id === selectedId)?.autoRig?.status === 'guide' &&
        onBindAutoRig && (
          <div
            className={`absolute z-20 flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#181b22] border border-amber-500/60 text-xs text-slate-200 ${
              isMobile
                ? 'bottom-16 left-2 right-2 justify-between'
                : 'top-14 left-1/2 -translate-x-1/2'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Bone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                <strong>Step 1: Place markers</strong> on joints, then Bind to move the character
              </span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onBindAutoRig(selectedId)}
                className={`px-2.5 rounded bg-amber-500 text-[#111215] font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap ${
                  isMobile ? 'min-h-[36px] text-xs' : 'py-1 text-[11px]'
                }`}
              >
                Bind Rig
              </button>
              {onCancelAutoRig && (
                <button
                  type="button"
                  onClick={() => onCancelAutoRig(selectedId)}
                  aria-label="Cancel Auto-Rig Guides"
                  className="p-1 min-w-[30px] min-h-[30px] flex items-center justify-center rounded text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

      {/* Active Rig Pose Mode Indicator */}
      {!weightCleanupMode &&
        rigPoseMode &&
        selectedId &&
        objects.find((o) => o.id === selectedId)?.autoRig?.status !== 'guide' &&
        Boolean(objects.find((o) => o.id === selectedId)?.bones?.length) && (
          <div
            className={`absolute z-10 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#181b22] border border-sky-500/50 text-xs text-sky-200 pointer-events-none ${
              isMobile
                ? 'bottom-16 left-2'
                : 'top-14 left-1/2 -translate-x-1/2'
            }`}
          >
            <Bone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="truncate">
              Pose Mode — use Move (G) or Rotate (R) to pose the joint
            </span>
          </div>
        )}

      {/* Non-blocking Auto-Rig suggestion toast after importing unrigged GLB */}
      {!weightCleanupMode && autoRigPrompt && onStartAutoRig && onDismissAutoRigPrompt && (
        <div
          className={`absolute z-20 flex items-center gap-2 px-3 py-2 rounded-lg bg-[#181b22] border border-sky-500/50 text-xs text-slate-200 ${
            isMobile
              ? 'bottom-16 left-2 right-2 justify-between'
              : 'top-14 left-1/2 -translate-x-1/2'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Bone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="truncate">
              No rig detected in <strong>{autoRigPrompt.name}</strong>
            </span>
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onStartAutoRig(autoRigPrompt.objectId)}
              className="px-2.5 py-1 min-h-[32px] rounded bg-sky-500/20 border border-sky-400/60 text-sky-200 font-semibold hover:bg-sky-500/30 transition-colors whitespace-nowrap"
            >
              Auto-Rig
            </button>
            <button
              type="button"
              onClick={onDismissAutoRigPrompt}
              aria-label="Dismiss Auto-Rig Prompt"
              className="p-1 min-w-[30px] min-h-[30px] flex items-center justify-center rounded text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Thumb-Zone Quick Keyframe Trigger */}
      {isMobile && selectedId && onQuickInsertKeyframe && (
        <button
          type="button"
          onClick={onQuickInsertKeyframe}
          className="absolute bottom-3 right-3 z-10 min-h-[44px] px-3.5 flex items-center gap-1.5 rounded-xl bg-[#181b22] border border-amber-500/50 text-amber-300 text-xs font-semibold active:scale-[0.97] transition-transform"
        >
          <Diamond className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
          <span>+ Keyframe</span>
        </button>
      )}

      {/* Desktop Bottom-Left Quiet Shortcut Strip */}
      {!isMobile && (
        <div className="absolute bottom-2.5 left-3 z-10 pointer-events-none hidden lg:flex items-center gap-2 text-[11px] text-slate-400/80 bg-[#14171d]/90 px-2.5 py-1 rounded border border-[#262a34]">
          <Box className="w-3 h-3 text-amber-400/80" />
          <span>Orbit: Drag</span>
          <span aria-hidden="true">·</span>
          <span>Pan: Right-Drag</span>
          <span aria-hidden="true">·</span>
          <span>G / R / S: Transform</span>
          <span aria-hidden="true">·</span>
          <span>I: Keyframe</span>
          <span aria-hidden="true">·</span>
          <span>Space: Play</span>
          <span aria-hidden="true">·</span>
          <span>N: Inspector</span>
        </div>
      )}
    </div>
  );
});

export default Viewport3D;
