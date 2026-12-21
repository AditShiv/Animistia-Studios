import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { BoneInfo, Vec3Tuple } from '../types/studio';
import { normalizeAllSkinWeightsInRoot } from './skinWeights';
import { getGlbAssetFromStore, hasGlbAssetInStore, saveGlbAssetToStore } from './glbStore';

export interface GlbBounds {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

const glbSceneCache = new Map<string, THREE.Group>();
const glbBoundsCache = new Map<string, GlbBounds>();
const glbMaterialCache = new Map<string, Map<string, THREE.Material | THREE.Material[]>>();
const glbBufferCache = new Map<string, { fileName: string; buffer: ArrayBuffer }>();
const gltfLoader = new GLTFLoader();

function collectBones(root: THREE.Object3D): {
  boneList: BoneInfo[];
  boneIdByNode: Map<THREE.Bone, string>;
} {
  const boneSet = new Set<THREE.Bone>();
  const orderedBones: THREE.Bone[] = [];

  root.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
      const skinned = child as THREE.SkinnedMesh;
      if (skinned.skeleton?.bones) {
        for (const b of skinned.skeleton.bones) {
          if (b && !boneSet.has(b)) {
            boneSet.add(b);
            orderedBones.push(b);
          }
        }
      }
    } else if ((child as THREE.Bone).isBone) {
      const b = child as THREE.Bone;
      if (!boneSet.has(b)) {
        boneSet.add(b);
        orderedBones.push(b);
      }
    }
  });

  // Sort parent-before-child via depth calculation
  const getDepth = (bone: THREE.Object3D): number => {
    let depth = 0;
    let cur = bone.parent;
    while (cur && cur !== root) {
      if ((cur as THREE.Bone).isBone) depth += 1;
      cur = cur.parent;
    }
    return depth;
  };

  orderedBones.sort((a, b) => getDepth(a) - getDepth(b));

  const boneIdByNode = new Map<THREE.Bone, string>();
  const usedNames = new Map<string, number>();

  orderedBones.forEach((bone, idx) => {
    const rawName = (bone.name || `Bone_${idx + 1}`).trim();
    const seen = usedNames.get(rawName) ?? 0;
    usedNames.set(rawName, seen + 1);
    const id = seen === 0 ? `bone_${idx}_${rawName}` : `bone_${idx}_${rawName}_${seen}`;
    boneIdByNode.set(bone, id);
    bone.userData.boneId = id;
    bone.userData.boneName = rawName;
    bone.userData.restRotation = [
      Number(THREE.MathUtils.radToDeg(bone.rotation.x).toFixed(2)),
      Number(THREE.MathUtils.radToDeg(bone.rotation.y).toFixed(2)),
      Number(THREE.MathUtils.radToDeg(bone.rotation.z).toFixed(2)),
    ] as Vec3Tuple;
    bone.userData.restPosition = [
      Number(bone.position.x.toFixed(4)),
      Number(bone.position.y.toFixed(4)),
      Number(bone.position.z.toFixed(4)),
    ] as Vec3Tuple;
  });

  const boneList: BoneInfo[] = orderedBones.map((bone) => {
    const parentBone =
      bone.parent && (bone.parent as THREE.Bone).isBone
        ? (bone.parent as THREE.Bone)
        : null;
    const parentId = parentBone ? (boneIdByNode.get(parentBone) ?? null) : null;
    return {
      id: boneIdByNode.get(bone)!,
      name: (bone.userData.boneName as string) || 'Bone',
      parentId,
      depth: getDepth(bone),
      restRotation: bone.userData.restRotation as Vec3Tuple,
      restPosition: bone.userData.restPosition as Vec3Tuple,
    };
  });

  return { boneList, boneIdByNode };
}

async function parseGlbBufferIntoCache(
  assetId: string,
  fileName: string,
  buffer: ArrayBuffer
): Promise<{
  assetId: string;
  fileName: string;
  bones: BoneInfo[];
  bounds: GlbBounds;
}> {
  const rawCopy = buffer.slice(0);
  const parseBuffer = buffer.slice(0);

  const { wrapper, bones, bounds, assetMaterials } = await new Promise<{
    wrapper: THREE.Group;
    bones: BoneInfo[];
    bounds: GlbBounds;
    assetMaterials: Map<string, THREE.Material | THREE.Material[]>;
  }>((resolve, reject) => {
    gltfLoader.parse(
      parseBuffer,
      '',
      (gltf) => {
        const model = gltf.scene;
        // Center horizontally and seat bottom at Y = 0, scaled cleanly to ~1.6m max dimension
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const normScale = 1.6 / maxDim;

        const wrapper = new THREE.Group();
        model.position.set(
          -center.x * normScale,
          -box.min.y * normScale,
          -center.z * normScale
        );
        model.scale.setScalar(normScale);
        wrapper.add(model);
        wrapper.updateMatrixWorld(true);

        const normBox = new THREE.Box3().setFromObject(wrapper);
        const bounds: GlbBounds = normBox.isEmpty()
          ? { min: [-0.45, 0, -0.25], max: [0.45, 1.6, 0.25] }
          : {
              min: [
                Number(normBox.min.x.toFixed(3)),
                Number(Math.max(0, normBox.min.y).toFixed(3)),
                Number(normBox.min.z.toFixed(3)),
              ],
              max: [
                Number(normBox.max.x.toFixed(3)),
                Number(Math.max(0.2, normBox.max.y).toFixed(3)),
                Number(normBox.max.z.toFixed(3)),
              ],
            };

        const { boneList } = collectBones(model);
        normalizeAllSkinWeightsInRoot(model);
        const assetMaterials = new Map<string, THREE.Material | THREE.Material[]>();

        const recordMaterials = (node: THREE.Object3D, pathKey: string) => {
          if ((node as THREE.Mesh).isMesh) {
            const mesh = node as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            // Cache original material outside userData so SkeletonUtils.clone never JSON-serializes it
            const clonedMat = cloneMaterialRef(mesh.material);
            if (clonedMat) {
              assetMaterials.set(pathKey, clonedMat);
            }
          }
          for (let i = 0; i < node.children.length; i++) {
            recordMaterials(node.children[i], `${pathKey}.${i}`);
          }
        };
        recordMaterials(wrapper, '0');

        resolve({ wrapper, bones: boneList, bounds, assetMaterials });
      },
      (err) => {
        reject(err instanceof Error ? err : new Error('Failed to parse GLB/GLTF file'));
      }
    );
  });

  glbSceneCache.set(assetId, wrapper);
  glbBoundsCache.set(assetId, bounds);
  glbMaterialCache.set(assetId, assetMaterials);
  glbBufferCache.set(assetId, { fileName, buffer: rawCopy });
  return { assetId, fileName, bones, bounds };
}

export async function parseAndRegisterGlbFile(file: File): Promise<{
  assetId: string;
  fileName: string;
  bones: BoneInfo[];
  bounds: GlbBounds;
}> {
  const buffer = await file.arrayBuffer();
  const assetId = `glb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const result = await parseGlbBufferIntoCache(assetId, file.name, buffer);
  // Persist binary immediately so Save/Load and page reloads keep uploaded models intact
  await saveGlbAssetToStore(assetId, file.name, buffer);
  return result;
}

export function hasGlbAsset(assetId?: string): boolean {
  return Boolean(assetId && glbSceneCache.has(assetId));
}

export async function persistProjectGlbAssets(
  assets: Array<{ assetId: string; fileName?: string }>
): Promise<{ saved: string[]; failed: string[] }> {
  const saved: string[] = [];
  const failed: string[] = [];
  const seen = new Set<string>();

  for (const item of assets) {
    if (!item.assetId || seen.has(item.assetId)) continue;
    seen.add(item.assetId);

    const cachedBuf = glbBufferCache.get(item.assetId);
    if (cachedBuf) {
      const ok = await saveGlbAssetToStore(
        item.assetId,
        cachedBuf.fileName || item.fileName || 'model.glb',
        cachedBuf.buffer
      );
      if (ok) saved.push(item.assetId);
      else failed.push(item.fileName || item.assetId);
      continue;
    }

    const existsInStore = await hasGlbAssetInStore(item.assetId);
    if (existsInStore) saved.push(item.assetId);
    else failed.push(item.fileName || item.assetId);
  }

  return { saved, failed };
}

export async function ensureGlbAssetsLoaded(
  assets: Array<{ assetId: string; fileName?: string }>
): Promise<{ loaded: string[]; missing: string[] }> {
  const loaded: string[] = [];
  const missing: string[] = [];
  const seen = new Set<string>();

  for (const item of assets) {
    if (!item.assetId || seen.has(item.assetId)) continue;
    seen.add(item.assetId);

    if (glbSceneCache.has(item.assetId)) {
      loaded.push(item.assetId);
      continue;
    }

    const stored = await getGlbAssetFromStore(item.assetId);
    if (!stored) {
      missing.push(item.fileName || item.assetId);
      continue;
    }

    try {
      await parseGlbBufferIntoCache(
        stored.assetId,
        stored.fileName || item.fileName || 'model.glb',
        stored.buffer
      );
      loaded.push(item.assetId);
    } catch {
      missing.push(stored.fileName || item.fileName || item.assetId);
    }
  }

  return { loaded, missing };
}

export function getGlbBounds(assetId: string): GlbBounds | null {
  return glbBoundsCache.get(assetId) ?? null;
}

function cloneMaterialRef(
  mat: unknown
): THREE.Material | THREE.Material[] | null {
  if (Array.isArray(mat)) {
    const valid = mat.filter(
      (m): m is THREE.Material => Boolean(m && typeof (m as THREE.Material).clone === 'function')
    );
    return valid.length > 0 ? valid.map((m) => m.clone()) : null;
  }
  if (mat && typeof (mat as THREE.Material).clone === 'function') {
    return (mat as THREE.Material).clone();
  }
  return null;
}

export function cloneGlbAsset(assetId: string): THREE.Group | null {
  const cached = glbSceneCache.get(assetId);
  if (!cached) return null;
  const savedMats = glbMaterialCache.get(assetId);
  // SkeletonUtils.clone properly rebinds SkinnedMesh skeletons to cloned Bone nodes
  const cloned = SkeletonUtils.clone(cached) as THREE.Group;

  // Restore real cloned THREE.Material instances onto each cloned mesh
  const applyMaterials = (
    src: THREE.Object3D,
    dst: THREE.Object3D,
    pathKey: string
  ) => {
    if ((src as THREE.Mesh).isMesh && (dst as THREE.Mesh).isMesh) {
      const srcMesh = src as THREE.Mesh;
      const dstMesh = dst as THREE.Mesh;
      const sourceMat = savedMats?.get(pathKey) ?? srcMesh.material;
      const realOrig = cloneMaterialRef(sourceMat);
      if (realOrig) {
        dstMesh.userData.originalMaterial = realOrig;
        const freshMat = cloneMaterialRef(realOrig);
        if (freshMat) dstMesh.material = freshMat;
      } else {
        delete dstMesh.userData.originalMaterial;
      }
      dstMesh.castShadow = true;
      dstMesh.receiveShadow = true;
    }

    const len = Math.min(src.children.length, dst.children.length);
    for (let i = 0; i < len; i++) {
      applyMaterials(src.children[i], dst.children[i], `${pathKey}.${i}`);
    }
  };

  applyMaterials(cached, cloned, '0');
  return cloned;
}
