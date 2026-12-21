import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Layers,
  MoreHorizontal,
  Pause,
  Play,
  Redo2,
  Sliders,
  Sparkles,
  Undo2,
} from 'lucide-react';
import HeaderBar from './components/HeaderBar';
import OutlinerPanel from './components/OutlinerPanel';
import Viewport3D, { type ViewportHandle } from './components/Viewport3D';
import InspectorPanel from './components/InspectorPanel';
import TimelinePanel from './components/TimelinePanel';
import AIDirectorDrawer from './components/AIDirectorDrawer';
import MobileProjectSheet from './components/MobileProjectSheet';
import ExportRenderModal from './components/ExportRenderModal';
import { useDeviceMode } from './hooks/useDeviceMode';
import type {
  CurveChannelKey,
  DirectorSceneDirective,
  EasingType,
  FpsOption,
  Keyframe,
  MeshDiagnosticStats,
  ObjectKind,
  RenderExportConfig,
  SceneObjectData,
  ShadingMode,
  StudioProject,
  TransformMode,
  Vec3Tuple,
  WeightBrushMode,
  WeightStats,
} from './types/studio';
import {
  createDefaultProject,
  createObjectTemplate,
  evaluateBonePosesAtFrame,
  evaluateObjectAtFrame,
  removeBoneKeyframeAtFrame,
  removeKeyframeAtFrame,
  upsertBoneKeyframe,
  upsertKeyframe,
} from './utils/animation';
import {
  buildBoundRigOnClone,
  estimateHumanoidJoints,
  findMirroredBoneId,
  fitHumanoidJointsToMesh,
  getMirroredJointId,
  symmetrizeJoints,
  type SymmetrizeDirection,
} from './utils/autoRig';
import {
  cloneGlbAsset,
  ensureGlbAssetsLoaded,
  getGlbBounds,
  parseAndRegisterGlbFile,
  persistProjectGlbAssets,
} from './utils/glbRegistry';
import {
  exportProjectJson,
  hasSavedProject,
  loadProjectFromLocalStorage,
  saveProjectToLocalStorage,
} from './utils/storage';

const MAX_HISTORY = 50;

type MobileToolTab = 'viewport' | 'scene' | 'inspector' | 'timeline' | 'ai';

function cloneProject(project: StudioProject): StudioProject {
  return JSON.parse(JSON.stringify(project)) as StudioProject;
}

function disposeTempClone(root: NonNullable<ReturnType<typeof cloneGlbAsset>>) {
  root.traverse((child) => {
    const meshLike = child as {
      geometry?: { dispose?: () => void };
      material?: { dispose?: () => void } | Array<{ dispose?: () => void }>;
      userData?: {
        originalMaterial?:
          | { dispose?: () => void }
          | Array<{ dispose?: () => void }>;
      };
    };
    meshLike.geometry?.dispose?.();
    if (Array.isArray(meshLike.material)) {
      meshLike.material.forEach((m) => m?.dispose?.());
    } else {
      meshLike.material?.dispose?.();
    }
    const orig = meshLike.userData?.originalMaterial;
    if (Array.isArray(orig)) {
      orig.forEach((m) => m?.dispose?.());
    } else {
      orig?.dispose?.();
    }
  });
}

function computeFittedAutoRigJoints(
  glbAssetId: string | undefined,
  fallbackBounds: ReturnType<typeof getGlbBounds>
) {
  if (!glbAssetId) return estimateHumanoidJoints(fallbackBounds);
  const probeClone = cloneGlbAsset(glbAssetId);
  if (!probeClone) return estimateHumanoidJoints(fallbackBounds);
  try {
    return fitHumanoidJointsToMesh(probeClone, fallbackBounds);
  } finally {
    disposeTempClone(probeClone);
  }
}

export default function App() {
  const { deviceMode, preference, setPreference } = useDeviceMode();
  const isMobile = deviceMode === 'mobile';

  const [project, setProject] = useState<StudioProject>(() => createDefaultProject());
  const [selectedId, setSelectedId] = useState<string | null>('hero_cube_01');
  const [currentFrame, setCurrentFrame] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loop, setLoop] = useState<boolean>(true);
  const [shadingMode, setShadingMode] = useState<ShadingMode>('rendered');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<MobileToolTab>('viewport');
  const [mobileProjectOpen, setMobileProjectOpen] = useState<boolean>(false);
  const [hasSaved, setHasSaved] = useState<boolean>(() => hasSavedProject());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [rigPoseMode, setRigPoseMode] = useState<boolean>(false);
  const [boneMirrorX, setBoneMirrorX] = useState<boolean>(false);
  const [selectedBoneId, setSelectedBoneId] = useState<string | null>(null);
  const [autoRigOnUpload, setAutoRigOnUpload] = useState<boolean>(false);
  const [selectedGuideJointId, setSelectedGuideJointId] = useState<string | null>(
    null
  );
  const [autoRigPrompt, setAutoRigPrompt] = useState<{
    objectId: string;
    name: string;
  } | null>(null);
  const [webhookUrls, setWebhookUrls] = useState<Record<string, string>>({});
  const [weightCleanupMode, setWeightCleanupMode] = useState<boolean>(false);
  const [weightBrushMode, setWeightBrushMode] = useState<WeightBrushMode>('smooth');
  const [weightBrushRadius, setWeightBrushRadius] = useState<number>(0.18);
  const [weightBrushStrength, setWeightBrushStrength] = useState<number>(0.55);
  const [weightStrayThreshold, setWeightStrayThreshold] = useState<number>(0.08);
  const [weightStats, setWeightStats] = useState<WeightStats | null>(null);
  const [boneMarkerScale, setBoneMarkerScale] = useState<number>(1.0);
  const [meshDiagnosticsEnabled, setMeshDiagnosticsEnabled] = useState<boolean>(false);
  const [meshDiagnosticStats, setMeshDiagnosticStats] = useState<MeshDiagnosticStats | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportDoneMessage, setExportDoneMessage] = useState<string | null>(null);
  const [cameraPresetRequest, setCameraPresetRequest] = useState<{
    position: Vec3Tuple;
    target: Vec3Tuple;
    fov?: number;
    nonce: number;
  } | null>(null);

  const [past, setPast] = useState<StudioProject[]>([]);
  const [future, setFuture] = useState<StudioProject[]>([]);

  const viewportRef = useRef<ViewportHandle | null>(null);
  const exportCancelRef = useRef<boolean>(false);

  const statusTimerRef = useRef<number | null>(null);
  const showStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
    }, 2600);
  }, []);

  // Commit a project mutation onto the undo stack
  const commitProjectChange = useCallback(
    (updater: (prev: StudioProject) => StudioProject) => {
      setProject((prev) => {
        const next = updater(prev);
        setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cloneProject(prev)]);
        setFuture([]);
        return next;
      });
    },
    []
  );

  // Evaluate all animated objects and bone keyframes for a given frame
  const applyFrameEvaluation = useCallback(
    (proj: StudioProject, frame: number): StudioProject => {
      let changed = false;
      const nextObjects = proj.objects.map((obj) => {
        const hasObjKeys = obj.keyframes.length > 0;
        const hasBoneKeys = Boolean(
          obj.boneKeyframes &&
            Object.values(obj.boneKeyframes).some((kfs) => kfs.length > 0)
        );
        if (!hasObjKeys && !hasBoneKeys) return obj;
        changed = true;
        const evaluated = hasObjKeys
          ? evaluateObjectAtFrame(obj, frame)
          : { position: obj.position, rotation: obj.rotation, scale: obj.scale };
        const evaluatedBones = hasBoneKeys
          ? evaluateBonePosesAtFrame(obj, frame)
          : obj.bonePoses;
        return {
          ...obj,
          position: evaluated.position,
          rotation: evaluated.rotation,
          scale: evaluated.scale,
          bonePoses: evaluatedBones,
        };
      });
      return changed ? { ...proj, objects: nextObjects } : proj;
    },
    []
  );

  // Scrub to a specific frame and evaluate keyframed objects
  const handleScrubFrame = useCallback(
    (targetFrame: number) => {
      const clamped = Math.max(0, Math.min(project.totalFrames, targetFrame));
      setCurrentFrame(clamped);
      setProject((prev) => applyFrameEvaluation(prev, clamped));
    },
    [applyFrameEvaluation, project.totalFrames]
  );

  // Playback loop (12 / 24 / 30 / 60 FPS)
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      setCurrentFrame((prevFrame) => {
        const nextFrame = prevFrame + dt * project.fps;
        if (nextFrame >= project.totalFrames) {
          if (loop) {
            const wrapped = nextFrame % project.totalFrames;
            setProject((p) => applyFrameEvaluation(p, wrapped));
            return wrapped;
          } else {
            setIsPlaying(false);
            setProject((p) => applyFrameEvaluation(p, project.totalFrames));
            return project.totalFrames;
          }
        }
        setProject((p) => applyFrameEvaluation(p, nextFrame));
        return nextFrame;
      });

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, project.fps, project.totalFrames, loop, applyFrameEvaluation]);

  const selectedObject = useMemo(
    () => project.objects.find((o) => o.id === selectedId) ?? null,
    [project.objects, selectedId]
  );

  // Undo / Redo handlers
  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [cloneProject(project), ...f.slice(0, MAX_HISTORY - 1)]);
      setProject(previous);
      showStatus('Undid last change');
      return p.slice(0, -1);
    });
  }, [project, showStatus]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cloneProject(project)]);
      setProject(next);
      showStatus('Redid change');
      return f.slice(1);
    });
  }, [project, showStatus]);

  // Add object
  const handleAddObject = useCallback(
    (kind: ObjectKind) => {
      const count = project.objects.filter((o) => o.kind === kind).length + 1;
      const newObj = createObjectTemplate(kind, count);
      commitProjectChange((prev) => ({
        ...prev,
        objects: [...prev.objects, newObj],
      }));
      setSelectedId(newObj.id);
      showStatus(`Added ${newObj.name}`);
    },
    [commitProjectChange, project.objects, showStatus]
  );

  // Delete object
  const handleDeleteObject = useCallback(
    (id: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.filter((o) => o.id !== id),
      }));
      if (selectedId === id) {
        setSelectedId(null);
        setWeightCleanupMode(false);
        setWeightStats(null);
      }
      showStatus('Object deleted');
    },
    [commitProjectChange, selectedId, showStatus]
  );

  // Toggle visibility
  const handleToggleVisibility = useCallback(
    (id: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === id ? { ...o, visible: !o.visible } : o
        ),
      }));
    },
    [commitProjectChange]
  );

  // Update object properties
  const handleUpdateObject = useCallback(
    (
      id: string,
      updater: (obj: SceneObjectData) => SceneObjectData,
      recordHistory = true
    ) => {
      if (recordHistory) {
        commitProjectChange((prev) => ({
          ...prev,
          objects: prev.objects.map((o) => (o.id === id ? updater(o) : o)),
        }));
      } else {
        setProject((prev) => ({
          ...prev,
          objects: prev.objects.map((o) => (o.id === id ? updater(o) : o)),
        }));
      }
    },
    [commitProjectChange]
  );

  // Live drag update from Gizmo (no undo spam)
  const handleTransformLive = useCallback(
    (id: string, position: Vec3Tuple, rotationDeg: Vec3Tuple, scale: Vec3Tuple) => {
      setProject((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === id ? { ...o, position, rotation: rotationDeg, scale } : o
        ),
      }));
    },
    []
  );

  // Commit gizmo transform on drag end
  const handleTransformCommit = useCallback(
    (id: string, position: Vec3Tuple, rotationDeg: Vec3Tuple, scale: Vec3Tuple) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === id ? { ...o, position, rotation: rotationDeg, scale } : o
        ),
      }));
    },
    [commitProjectChange]
  );

  // Select object (resets rig pose state if switching to non-rigged object)
  const handleSelectObject = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (!id) {
        setRigPoseMode(false);
        setSelectedBoneId(null);
        setSelectedGuideJointId(null);
        setWeightCleanupMode(false);
        setWeightStats(null);
        return;
      }
      const nextObj = project.objects.find((o) => o.id === id);
      if (nextObj?.autoRig?.status === 'guide') {
        setRigPoseMode(false);
        setSelectedBoneId(null);
        setWeightCleanupMode(false);
        setWeightStats(null);
        setSelectedGuideJointId((prev) =>
          prev && nextObj.autoRig!.joints.some((j) => j.id === prev)
            ? prev
            : 'hips'
        );
      } else {
        setSelectedGuideJointId(null);
        if (!nextObj?.bones || nextObj.bones.length === 0) {
          setRigPoseMode(false);
          setSelectedBoneId(null);
          setWeightCleanupMode(false);
          setWeightStats(null);
        } else {
          setSelectedBoneId((prev) => {
            if (prev && nextObj.bones!.some((b) => b.id === prev)) return prev;
            const preferred =
              nextObj.bones!.find((b) => /spine|chest|upperbody/i.test(b.name)) ??
              nextObj.bones!.find((b) => !/^root$/i.test(b.name)) ??
              nextObj.bones![0];
            return preferred.id;
          });
        }
      }
    },
    [project.objects]
  );

  // Select bone in outliner, inspector, or viewport
  const handleSelectBone = useCallback((objectId: string, boneId: string) => {
    setSelectedId(objectId);
    setSelectedBoneId(boneId);
    setRigPoseMode(true);
    setTransformMode('rotate');
  }, []);

  const handleToggleRigPoseMode = useCallback(() => {
    if (!selectedObject?.bones || selectedObject.bones.length === 0) return;
    setRigPoseMode((prev) => {
      const next = !prev;
      if (next) {
        setTransformMode('rotate');
        setSelectedBoneId((curr) =>
          curr && selectedObject.bones!.some((b) => b.id === curr)
            ? curr
            : selectedObject.bones![0].id
        );
      }
      return next;
    });
  }, [selectedObject]);

  const handleToggleRigOverlay = useCallback(
    (objectId: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId
            ? { ...o, showRigOverlay: !(o.showRigOverlay ?? rigPoseMode) }
            : o
        ),
      }));
    },
    [commitProjectChange, rigPoseMode]
  );

  const applyBoneTransform = useCallback(
    (
      objectId: string,
      boneId: string,
      rotationDeg: Vec3Tuple,
      recordHistory: boolean,
      positionOffset?: Vec3Tuple
    ) => {
      const updater = (prev: StudioProject): StudioProject => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId) return o;
          const prevPose = o.bonePoses?.[boneId];
          const nextPosOffset = positionOffset ?? prevPose?.position ?? [0, 0, 0];
          const nextPoses: Record<string, { rotation: Vec3Tuple; position?: Vec3Tuple }> = {
            ...(o.bonePoses ?? {}),
            [boneId]: { rotation: rotationDeg, position: nextPosOffset },
          };
          if (boneMirrorX && o.bones) {
            const mirrorId = findMirroredBoneId(boneId, o.bones);
            if (mirrorId) {
              nextPoses[mirrorId] = {
                rotation: [
                  rotationDeg[0],
                  Number((-rotationDeg[1]).toFixed(2)),
                  Number((-rotationDeg[2]).toFixed(2)),
                ],
                position: [
                  Number((-nextPosOffset[0]).toFixed(3)),
                  nextPosOffset[1],
                  nextPosOffset[2],
                ],
              };
            }
          }
          return { ...o, bonePoses: nextPoses };
        }),
      });
      if (recordHistory) commitProjectChange(updater);
      else setProject(updater);
    },
    [boneMirrorX, commitProjectChange]
  );

  const handleBoneTransformLive = useCallback(
    (
      objectId: string,
      boneId: string,
      rotationDeg: Vec3Tuple,
      positionOffset?: Vec3Tuple
    ) => {
      applyBoneTransform(objectId, boneId, rotationDeg, false, positionOffset);
    },
    [applyBoneTransform]
  );

  const handleBoneTransformCommit = useCallback(
    (
      objectId: string,
      boneId: string,
      rotationDeg: Vec3Tuple,
      positionOffset?: Vec3Tuple
    ) => {
      applyBoneTransform(objectId, boneId, rotationDeg, true, positionOffset);
    },
    [applyBoneTransform]
  );

  const handleInsertBoneKeyframe = useCallback(
    (objectId: string, boneId: string) => {
      const frame = Math.round(currentFrame);
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId) return o;
          const boneInfo = o.bones?.find((b) => b.id === boneId);
          const rot =
            o.bonePoses?.[boneId]?.rotation ??
            boneInfo?.restRotation ?? [0, 0, 0];
          const pos = o.bonePoses?.[boneId]?.position ?? [0, 0, 0];
          const existing = o.boneKeyframes?.[boneId] ?? [];
          return {
            ...o,
            boneKeyframes: {
              ...(o.boneKeyframes ?? {}),
              [boneId]: upsertBoneKeyframe(existing, frame, rot as Vec3Tuple, pos as Vec3Tuple),
            },
          };
        }),
      }));
      showStatus(`Bone keyframe inserted at frame ${frame}`);
    },
    [commitProjectChange, currentFrame, showStatus]
  );

  const handleDeleteBoneKeyframe = useCallback(
    (objectId: string, boneId: string) => {
      const frame = Math.round(currentFrame);
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId) return o;
          const existing = o.boneKeyframes?.[boneId] ?? [];
          return {
            ...o,
            boneKeyframes: {
              ...(o.boneKeyframes ?? {}),
              [boneId]: removeBoneKeyframeAtFrame(existing, frame),
            },
          };
        }),
      }));
      showStatus(`Bone keyframe deleted at frame ${frame}`);
    },
    [commitProjectChange, currentFrame, showStatus]
  );

  const handleResetBone = useCallback(
    (objectId: string, boneId: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId) return o;
          const boneInfo = o.bones?.find((b) => b.id === boneId);
          if (!boneInfo) return o;
          return {
            ...o,
            bonePoses: {
              ...(o.bonePoses ?? {}),
              [boneId]: {
                rotation: [...boneInfo.restRotation] as Vec3Tuple,
                position: [0, 0, 0],
              },
            },
          };
        }),
      }));
      showStatus('Reset bone to rest pose');
    },
    [commitProjectChange, showStatus]
  );

  const handleResetAllBones = useCallback(
    (objectId: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId || !o.bones) return o;
          const nextPoses: Record<string, { rotation: Vec3Tuple; position: Vec3Tuple }> = {};
          for (const b of o.bones) {
            nextPoses[b.id] = {
              rotation: [...b.restRotation] as Vec3Tuple,
              position: [0, 0, 0],
            };
          }
          return { ...o, bonePoses: nextPoses };
        }),
      }));
      showStatus('Reset rig to rest pose');
    },
    [commitProjectChange, showStatus]
  );

  // Auto-Rig Workflow Handlers (strictly reversible & Undo/Redo safe)
  const handleStartAutoRig = useCallback(
    (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target || target.kind !== 'glb') return;
      const bounds = target.glbAssetId
        ? getGlbBounds(target.glbAssetId)
        : null;
      const joints = computeFittedAutoRigJoints(target.glbAssetId, bounds);
      const savedHook = webhookUrls[objectId];
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId
            ? {
                ...o,
                autoRig: {
                  status: 'guide',
                  joints,
                  symmetry: false,
                  skinFalloff: o.autoRig?.skinFalloff ?? 3.0,
                  externalWebhookUrl: savedHook || o.autoRig?.externalWebhookUrl,
                },
                rigRevision: (o.rigRevision ?? 0) + 1,
              }
            : o
        ),
      }));
      setSelectedId(objectId);
      setSelectedGuideJointId(
        joints.some((j) => j.id === 'spine')
          ? 'spine'
          : joints.some((j) => j.id === 'chest')
          ? 'chest'
          : joints[0]?.id ?? null
      );
      setRigPoseMode(false);
      setSelectedBoneId(null);
      setTransformMode('translate');
      setAutoRigPrompt(null);
      showStatus('Auto-Rig guides placed — adjust joints, then Bind');
    },
    [commitProjectChange, project.objects, showStatus, webhookUrls]
  );

  const handleSelectGuideJoint = useCallback(
    (objectId: string, jointId: string) => {
      setSelectedId(objectId);
      setSelectedGuideJointId(jointId);
      setRigPoseMode(false);
      setTransformMode('translate');
    },
    []
  );

  const applyGuideJointPosition = useCallback(
    (
      objectId: string,
      jointId: string,
      pos: Vec3Tuple,
      recordHistory: boolean
    ) => {
      const rounded: Vec3Tuple = [
        Number(pos[0].toFixed(3)),
        Number(pos[1].toFixed(3)),
        Number(pos[2].toFixed(3)),
      ];
      const updater = (prev: StudioProject): StudioProject => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId || !o.autoRig) return o;
          const mirrorId = o.autoRig.symmetry
            ? getMirroredJointId(jointId, o.autoRig.joints)
            : null;
          const rootJoint = o.autoRig.joints.find((j) => j.id === 'root');
          const centerX = rootJoint ? rootJoint.position[0] : 0;
          const mirroredPos: Vec3Tuple = [
            Number((2 * centerX - rounded[0]).toFixed(3)),
            rounded[1],
            rounded[2],
          ];
          const nextJoints = o.autoRig.joints.map((j) => {
            if (j.id === jointId) return { ...j, position: rounded };
            if (mirrorId && j.id === mirrorId)
              return { ...j, position: mirroredPos };
            return j;
          });
          return {
            ...o,
            autoRig: {
              ...o.autoRig,
              joints: nextJoints,
            },
          };
        }),
      });
      if (recordHistory) commitProjectChange(updater);
      else setProject(updater);
    },
    [commitProjectChange]
  );

  const handleGuideJointMoveLive = useCallback(
    (objectId: string, jointId: string, pos: Vec3Tuple) => {
      applyGuideJointPosition(objectId, jointId, pos, false);
    },
    [applyGuideJointPosition]
  );

  const handleGuideJointMoveCommit = useCallback(
    (objectId: string, jointId: string, pos: Vec3Tuple) => {
      applyGuideJointPosition(objectId, jointId, pos, true);
    },
    [applyGuideJointPosition]
  );

  const handleToggleAutoRigSymmetry = useCallback(
    (objectId: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: { ...o.autoRig, symmetry: !o.autoRig.symmetry },
              }
            : o
        ),
      }));
    },
    [commitProjectChange]
  );

  const handleSymmetrizeRig = useCallback(
    (objectId: string, direction: SymmetrizeDirection) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: {
                  ...o.autoRig,
                  joints: symmetrizeJoints(o.autoRig.joints, direction),
                },
              }
            : o
        ),
      }));
      const label =
        direction === 'leftToRight'
          ? 'Symmetrized rig (L → R)'
          : direction === 'rightToLeft'
          ? 'Symmetrized rig (R → L)'
          : 'Symmetrized rig (averaged X)';
      showStatus(label);
    },
    [commitProjectChange, showStatus]
  );

  // Weight Cleanup Mode & Undo/Redo-safe Vertex-Group Operations
  const handleToggleWeightCleanup = useCallback(
    (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target?.bones || target.bones.length === 0) return;
      setSelectedId(objectId);
      setWeightCleanupMode((prev) => {
        const next = !prev || selectedId !== objectId;
        if (next) {
          setRigPoseMode(false);
          setSelectedBoneId((curr) =>
            curr && target.bones!.some((b) => b.id === curr)
              ? curr
              : target.bones![0].id
          );
          showStatus('Weight Cleanup active — paint directly on mesh or use quick tools');
        } else {
          setWeightStats(null);
          showStatus('Exited Weight Cleanup mode');
        }
        return next;
      });
    },
    [project.objects, selectedId, showStatus]
  );

  const handleOpenWeightCleanup = useCallback(
    (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target?.bones || target.bones.length === 0) return;
      if (weightCleanupMode && selectedId === objectId) {
        setWeightCleanupMode(false);
        setWeightStats(null);
        showStatus('Exited Weight Cleanup mode');
        return;
      }
      setSelectedId(objectId);
      setSelectedBoneId((curr) =>
        curr && target.bones!.some((b) => b.id === curr)
          ? curr
          : target.bones![0].id
      );
      setRigPoseMode(false);
      setWeightCleanupMode(true);
      if (isMobile) {
        setMobileTab('inspector');
      } else {
        setInspectorOpen(true);
      }
      showStatus('Weight Cleanup active — paint directly on mesh or use quick tools');
    },
    [isMobile, project.objects, selectedId, showStatus, weightCleanupMode]
  );

  const handleWeightBrushCommit = useCallback(
    (objectId: string, version: string, stats: WeightStats | null) => {
      if (stats) setWeightStats(stats);
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId ? { ...o, weightVersion: version } : o
        ),
      }));
    },
    [commitProjectChange]
  );

  const handleRunWeightOp = useCallback(
    (
      objectId: string,
      op: 'smooth' | 'normalize' | 'prune' | 'clearStray' | 'scaleBone' | 'resetBase',
      param?: number
    ) => {
      if (!viewportRef.current) return;
      const result = viewportRef.current.runWeightOperation(
        objectId,
        op,
        selectedBoneId,
        param
      );
      if (!result) {
        showStatus('No skinnable mesh found on this object');
        return;
      }
      setWeightStats(result.stats);
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId ? { ...o, weightVersion: result.version } : o
        ),
      }));
      showStatus(result.message);
    },
    [commitProjectChange, selectedBoneId, showStatus]
  );

  const handleUpdateAutoRigFalloff = useCallback(
    (objectId: string, falloff: number) => {
      setProject((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: { ...o.autoRig, skinFalloff: falloff },
              }
            : o
        ),
      }));
    },
    []
  );

  const handleToggleSmoothWristAnkle = useCallback(
    (objectId: string) => {
      setProject((prev) => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId || !o.autoRig) return o;
          const next = !(o.autoRig.smoothWristAnkle ?? true);
          return {
            ...o,
            autoRig: { ...o.autoRig, smoothWristAnkle: next },
          };
        }),
      }));
      showStatus('Updated wrist/ankle falloff — click Re-bind to apply');
    },
    [showStatus]
  );

  const handleResetAutoRigGuides = useCallback(
    (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target || !target.autoRig) return;
      const bounds = target.glbAssetId
        ? getGlbBounds(target.glbAssetId)
        : null;
      const freshJoints = computeFittedAutoRigJoints(target.glbAssetId, bounds);
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: { ...o.autoRig, joints: freshJoints },
              }
            : o
        ),
      }));
      showStatus('Reset joint guides to mesh bounds');
    },
    [commitProjectChange, project.objects, showStatus]
  );

  const handleFitAutoRigToBounds = useCallback(
    (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target || !target.autoRig) return;
      const bounds = target.glbAssetId
        ? getGlbBounds(target.glbAssetId)
        : null;
      const fittedJoints = computeFittedAutoRigJoints(target.glbAssetId, bounds);
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: { ...o.autoRig, joints: fittedJoints },
              }
            : o
        ),
      }));
      showStatus('Fitted joint guides to character silhouette & bounds');
    },
    [commitProjectChange, project.objects, showStatus]
  );

  const handleBindAutoRig = useCallback(
    (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target || !target.autoRig || !target.glbAssetId) return;
      const probeClone = cloneGlbAsset(target.glbAssetId);
      if (!probeClone) {
        showStatus('Original GLB mesh is unavailable to bind');
        return;
      }
      const { bindingMode, bones } = buildBoundRigOnClone(
        probeClone,
        target.autoRig.joints,
        target.autoRig.skinFalloff,
        target.autoRig.smoothWristAnkle ?? true
      );
      disposeTempClone(probeClone);

      const initialPoses: Record<string, { rotation: Vec3Tuple }> = {};
      for (const b of bones) {
        initialPoses[b.id] = { rotation: [...b.restRotation] as Vec3Tuple };
      }

      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: {
                  ...o.autoRig,
                  status: 'bound',
                  bindingMode,
                },
                bones,
                bonePoses: initialPoses,
                boneKeyframes: o.boneKeyframes ?? {},
                showRigOverlay: true,
                rigRevision: (o.rigRevision ?? 0) + 1,
                weightVersion: undefined,
              }
            : o
        ),
      }));
      const defaultBone =
        bones.find((b) => /spine|chest|upperbody/i.test(b.name)) ??
        bones.find((b) => !/^root$/i.test(b.name)) ??
        bones[0];
      setSelectedGuideJointId(null);
      setSelectedBoneId(defaultBone?.id ?? null);
      setRigPoseMode(true);
      setTransformMode('rotate');
      setAutoRigPrompt(null);
      showStatus(
        bindingMode === 'skinned'
          ? `Bound ${bones.length} bones — rotate joints to pose the character`
          : `Bound ${bones.length} bones (proxy) — rotate joints to pose`
      );
    },
    [commitProjectChange, project.objects, showStatus]
  );

  const handleEditAutoRigGuides = useCallback(
    (objectId: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: { ...o.autoRig, status: 'guide' },
                rigRevision: (o.rigRevision ?? 0) + 1,
                weightVersion: undefined,
              }
            : o
        ),
      }));
      setRigPoseMode(false);
      setWeightCleanupMode(false);
      setWeightStats(null);
      setSelectedBoneId(null);
      setSelectedGuideJointId('spine');
      setTransformMode('translate');
      showStatus('Editing Auto-Rig joint guides');
    },
    [commitProjectChange, showStatus]
  );

  const handleRemoveAutoRig = useCallback(
    (objectId: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId
            ? {
                ...o,
                autoRig: undefined,
                bones: undefined,
                bonePoses: undefined,
                boneKeyframes: undefined,
                showRigOverlay: undefined,
                rigRevision: (o.rigRevision ?? 0) + 1,
                weightVersion: undefined,
              }
            : o
        ),
      }));
      setSelectedGuideJointId(null);
      setSelectedBoneId(null);
      setRigPoseMode(false);
      setWeightCleanupMode(false);
      setWeightStats(null);
      showStatus('Removed Auto-Rig and restored unrigged mesh');
    },
    [commitProjectChange, showStatus]
  );

  const handleUpdateAutoRigWebhook = useCallback(
    (objectId: string, url: string) => {
      setWebhookUrls((prev) => ({ ...prev, [objectId]: url }));
      setProject((prev) => ({
        ...prev,
        objects: prev.objects.map((o) =>
          o.id === objectId && o.autoRig
            ? {
                ...o,
                autoRig: { ...o.autoRig, externalWebhookUrl: url },
              }
            : o
        ),
      }));
    },
    []
  );

  const handleSendAutoRigWebhook = useCallback(
    async (objectId: string) => {
      const target = project.objects.find((o) => o.id === objectId);
      if (!target) return;
      const url = (
        webhookUrls[objectId] ??
        target.autoRig?.externalWebhookUrl ??
        ''
      ).trim();
      if (!url || (!url.startsWith('https://') && !url.startsWith('http://'))) {
        showStatus('Enter a valid http:// or https:// webhook URL');
        return;
      }
      const bounds = target.glbAssetId
        ? getGlbBounds(target.glbAssetId)
        : null;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source: 'animistia-studios',
            objectId: target.id,
            objectName: target.name,
            fileName: target.glbFileName ?? null,
            bounds,
            rigStatus: target.autoRig?.status ?? 'unrigged',
            bindingMode: target.autoRig?.bindingMode ?? null,
            joints: target.autoRig?.joints ?? [],
          }),
        });
        if (!res.ok) {
          throw new Error(`Webhook responded with status ${res.status}`);
        }
        showStatus('Sent rig metadata to external webhook');
      } catch (err) {
        showStatus(
          err instanceof Error ? err.message : 'Failed to reach webhook URL'
        );
      }
    },
    [project.objects, showStatus, webhookUrls]
  );

  // Graph Editor curve updates (synced with Dope Sheet + Undo/Redo)
  const handleUpdateKeyframes = useCallback(
    (objectId: string, nextKeyframes: Keyframe[], recordHistory: boolean) => {
      const updater = (prev: StudioProject): StudioProject => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId) return o;
          const evaluated = evaluateObjectAtFrame(
            { ...o, keyframes: nextKeyframes },
            currentFrame
          );
          return {
            ...o,
            keyframes: nextKeyframes,
            position: evaluated.position,
            rotation: evaluated.rotation,
            scale: evaluated.scale,
          };
        }),
      });
      if (recordHistory) commitProjectChange(updater);
      else setProject(updater);
    },
    [commitProjectChange, currentFrame]
  );

  const handleUpdateChannelEasing = useCallback(
    (objectId: string, channel: CurveChannelKey, easing: EasingType) => {
      commitProjectChange((prev) => ({
        ...prev,
        objects: prev.objects.map((o) => {
          if (o.id !== objectId) return o;
          const nextChannelEasing = {
            ...(o.channelEasing ?? {}),
            [channel]: easing,
          };
          const updated = { ...o, channelEasing: nextChannelEasing };
          const evaluated = evaluateObjectAtFrame(updated, currentFrame);
          return {
            ...updated,
            position: evaluated.position,
            rotation: evaluated.rotation,
            scale: evaluated.scale,
          };
        }),
      }));
    },
    [commitProjectChange, currentFrame]
  );

  // Insert Keyframe at current frame (I) — keys active bone in Rig Pose Mode
  const handleInsertKeyframe = useCallback(() => {
    if (!selectedObject) {
      showStatus('Select an object to insert a keyframe');
      return;
    }
    if (
      rigPoseMode &&
      selectedBoneId &&
      selectedObject.bones?.some((b) => b.id === selectedBoneId)
    ) {
      handleInsertBoneKeyframe(selectedObject.id, selectedBoneId);
      return;
    }
    const frame = Math.round(currentFrame);
    commitProjectChange((prev) => ({
      ...prev,
      objects: prev.objects.map((o) =>
        o.id === selectedObject.id
          ? {
              ...o,
              keyframes: upsertKeyframe(o.keyframes, {
                frame,
                position: o.position,
                rotation: o.rotation,
                scale: o.scale,
              }),
            }
          : o
      ),
    }));
    showStatus(`Keyframe inserted at frame ${frame}`);
  }, [
    commitProjectChange,
    currentFrame,
    handleInsertBoneKeyframe,
    rigPoseMode,
    selectedBoneId,
    selectedObject,
    showStatus,
  ]);

  // Delete Keyframe at current frame — deletes bone key when in Rig Pose Mode
  const handleDeleteKeyframe = useCallback(() => {
    if (!selectedObject) return;
    if (
      rigPoseMode &&
      selectedBoneId &&
      selectedObject.bones?.some((b) => b.id === selectedBoneId)
    ) {
      handleDeleteBoneKeyframe(selectedObject.id, selectedBoneId);
      return;
    }
    const frame = Math.round(currentFrame);
    commitProjectChange((prev) => ({
      ...prev,
      objects: prev.objects.map((o) =>
        o.id === selectedObject.id
          ? {
              ...o,
              keyframes: removeKeyframeAtFrame(o.keyframes, frame),
            }
          : o
      ),
    }));
    showStatus(`Keyframe deleted at frame ${frame}`);
  }, [
    commitProjectChange,
    currentFrame,
    handleDeleteBoneKeyframe,
    rigPoseMode,
    selectedBoneId,
    selectedObject,
    showStatus,
  ]);

  // Import GLB / GLTF (extracts skeleton bones if present, or offers Auto-Rig)
  const handleImportGlb = useCallback(
    async (file: File) => {
      try {
        showStatus(`Importing ${file.name}...`);
        const { assetId, fileName, bones, bounds } =
          await parseAndRegisterGlbFile(file);
        const baseName = fileName.replace(/\.(glb|gltf)$/i, '');
        const initialPoses: Record<string, { rotation: Vec3Tuple }> = {};
        for (const b of bones) {
          initialPoses[b.id] = { rotation: [...b.restRotation] as Vec3Tuple };
        }
        const shouldAutoGuide = bones.length === 0 && autoRigOnUpload;
        const autoJoints = shouldAutoGuide
          ? computeFittedAutoRigJoints(assetId, bounds)
          : undefined;
        const newObj: SceneObjectData = {
          ...createObjectTemplate('glb', project.objects.length + 1),
          name: baseName,
          position: [0, 0, 0],
          glbAssetId: assetId,
          glbFileName: fileName,
          bones: bones.length > 0 ? bones : undefined,
          bonePoses: bones.length > 0 ? initialPoses : undefined,
          boneKeyframes: bones.length > 0 ? {} : undefined,
          showRigOverlay: bones.length > 0 ? true : undefined,
          autoRig:
            shouldAutoGuide && autoJoints
              ? {
                  status: 'guide',
                  joints: autoJoints,
                  symmetry: false,
                  skinFalloff: 3.0,
                }
              : undefined,
          rigRevision: 0,
        };
        commitProjectChange((prev) => ({
          ...prev,
          objects: [...prev.objects, newObj],
        }));
        setSelectedId(newObj.id);
        if (bones.length > 0) {
          setSelectedBoneId(bones[0].id);
          setSelectedGuideJointId(null);
          setAutoRigPrompt(null);
          setRigPoseMode(false);
          showStatus(`Imported ${fileName} (${bones.length} bones detected)`);
        } else if (shouldAutoGuide) {
          setSelectedBoneId(null);
          setSelectedGuideJointId('spine');
          setAutoRigPrompt(null);
          setRigPoseMode(false);
          setTransformMode('translate');
          showStatus(`Imported ${fileName} — Auto-Rig guides placed`);
        } else {
          setSelectedBoneId(null);
          setSelectedGuideJointId(null);
          setRigPoseMode(false);
          setAutoRigPrompt({ objectId: newObj.id, name: baseName });
          showStatus(`Imported ${fileName} (no skeleton detected)`);
        }
      } catch (err) {
        showStatus(
          err instanceof Error ? err.message : 'Failed to import GLB/GLTF file'
        );
      }
    },
    [autoRigOnUpload, commitProjectChange, project.objects.length, showStatus]
  );

  // Offline Shot Render Export handlers
  const handleOpenExportRender = useCallback(() => {
    setExportError(null);
    setExportDoneMessage(null);
    setExportModalOpen(true);
  }, []);

  const handleStartExport = useCallback(
    async (config: RenderExportConfig) => {
      if (!viewportRef.current || isExporting) return;
      setIsPlaying(false);
      setIsExporting(true);
      setExportError(null);
      setExportDoneMessage(null);
      exportCancelRef.current = false;
      setExportProgress({
        current: 0,
        total: Math.max(1, config.endFrame - config.startFrame + 1),
        label: 'Preparing offline render...',
      });

      try {
        const result = await viewportRef.current.renderShotExport(
          config,
          project.name,
          project.objects,
          (current, total, label) => {
            setExportProgress({ current, total, label });
          },
          () => exportCancelRef.current
        );
        if (result.cancelled) {
          showStatus('Render export cancelled');
        } else {
          setExportDoneMessage(result.message);
          showStatus(result.message);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Render export failed.';
        setExportError(msg);
        showStatus(msg);
      } finally {
        setIsExporting(false);
        setExportProgress(null);
      }
    },
    [isExporting, project.name, project.objects, showStatus]
  );

  const handleCancelExport = useCallback(() => {
    exportCancelRef.current = true;
  }, []);

  // Save & Load localStorage + IndexedDB binaries for uploaded GLB/GLTF models
  const handleSaveProject = useCallback(async () => {
    const glbAssets = project.objects
      .filter((o): o is SceneObjectData & { glbAssetId: string } =>
        o.kind === 'glb' && Boolean(o.glbAssetId)
      )
      .map((o) => ({ assetId: o.glbAssetId, fileName: o.glbFileName || o.name }));

    const res = saveProjectToLocalStorage(project);
    if (!res.ok) {
      showStatus(res.error || 'Save failed');
      return;
    }

    setHasSaved(true);
    if (glbAssets.length === 0) {
      showStatus(`Saved "${project.name}"`);
      return;
    }

    const assetRes = await persistProjectGlbAssets(glbAssets);
    if (assetRes.failed.length > 0) {
      showStatus(
        `Saved layout, but ${assetRes.failed.length} model file(s) could not be stored (${assetRes.failed.join(', ')})`
      );
    } else {
      showStatus(
        `Saved "${project.name}" (${assetRes.saved.length} uploaded model${assetRes.saved.length === 1 ? '' : 's'} included)`
      );
    }
  }, [project, showStatus]);

  const handleLoadProject = useCallback(async () => {
    const res = loadProjectFromLocalStorage();
    if (!res.project) {
      showStatus(res.error || 'Load failed');
      return;
    }

    const loadedProject = res.project;
    const glbAssets = loadedProject.objects
      .filter((o): o is SceneObjectData & { glbAssetId: string } =>
        o.kind === 'glb' && Boolean(o.glbAssetId)
      )
      .map((o) => ({ assetId: o.glbAssetId, fileName: o.glbFileName || o.name }));

    let missing: string[] = [];
    if (glbAssets.length > 0) {
      showStatus(`Loading "${loadedProject.name}" and restoring models...`);
      const restored = await ensureGlbAssetsLoaded(glbAssets);
      missing = restored.missing;
    }

    setIsPlaying(false);
    setRigPoseMode(false);
    setWeightCleanupMode(false);
    setSelectedBoneId(null);
    setSelectedGuideJointId(null);
    setWeightStats(null);
    setAutoRigPrompt(null);
    setPast([]);
    setFuture([]);
    setProject(loadedProject);
    setCurrentFrame(0);
    setSelectedId(loadedProject.objects[0]?.id ?? null);

    if (missing.length > 0) {
      showStatus(
        `Loaded "${loadedProject.name}" — re-upload missing model(s) from older save: ${missing.join(', ')}`
      );
    } else if (glbAssets.length > 0) {
      showStatus(
        `Loaded "${loadedProject.name}" (${glbAssets.length} model${glbAssets.length === 1 ? '' : 's'} restored)`
      );
    } else {
      showStatus(`Loaded "${loadedProject.name}"`);
    }
  }, [showStatus]);

  // Look Through Selected Camera
  const handleLookThroughCamera = useCallback((camObj: SceneObjectData) => {
    const radY = (camObj.rotation[1] * Math.PI) / 180;
    const radX = (camObj.rotation[0] * Math.PI) / 180;
    const dist = 5;
    const target: Vec3Tuple = [
      camObj.position[0] - Math.sin(radY) * Math.cos(radX) * dist,
      camObj.position[1] + Math.sin(radX) * dist,
      camObj.position[2] - Math.cos(radY) * Math.cos(radX) * dist,
    ];
    setCameraPresetRequest({
      position: camObj.position,
      target,
      fov: camObj.camera?.fov ?? 45,
      nonce: Date.now(),
    });
  }, []);

  // Apply AI Director Directive directly into the 3D scene
  const handleApplyDirective = useCallback(
    (directive: DirectorSceneDirective) => {
      if (directive.applyCamera) {
        setCameraPresetRequest({
          position: directive.applyCamera.position ?? [5.4, 3.6, 6.2],
          target: directive.applyCamera.target ?? [0, 0.65, 0],
          fov: directive.applyCamera.fov ?? 45,
          nonce: Date.now(),
        });
      }

      commitProjectChange((prev) => {
        let nextLighting = prev.lighting;
        if (directive.lightingPreset) {
          const lp = directive.lightingPreset;
          nextLighting = {
            backdropColor: lp.backdropHex || prev.lighting.backdropColor,
            keyColor: lp.keyColorHex || prev.lighting.keyColor,
            keyIntensity:
              typeof lp.keyIntensity === 'number'
                ? lp.keyIntensity
                : prev.lighting.keyIntensity,
            hemiSkyColor: lp.hemiSkyHex || prev.lighting.hemiSkyColor,
            hemiGroundColor: lp.hemiGroundHex || prev.lighting.hemiGroundColor,
            hemiIntensity:
              typeof lp.hemiIntensity === 'number'
                ? lp.hemiIntensity
                : prev.lighting.hemiIntensity,
            ambientIntensity:
              typeof lp.ambientIntensity === 'number'
                ? lp.ambientIntensity
                : prev.lighting.ambientIntensity,
          };
        }

        let nextObjects = prev.objects;
        if (directive.objectAnimations && directive.objectAnimations.length > 0) {
          nextObjects = prev.objects.map((obj) => {
            const match = directive.objectAnimations?.find((anim) => {
              const role = anim.targetRole.toLowerCase();
              if (role === 'selected' && obj.id === selectedId) return true;
              if (role === 'hero' && obj.id === (selectedId || prev.objects[0]?.id))
                return true;
              if (obj.name.toLowerCase().includes(role)) return true;
              if (role.includes(obj.kind.toLowerCase())) return true;
              return false;
            });

            if (!match || !match.keyframes.length) return obj;

            const validEasing: EasingType = ['linear', 'easeIn', 'easeOut', 'easeInOut'].includes(
              match.easing
            )
              ? (match.easing as EasingType)
              : 'easeInOut';

            const mappedKeys = match.keyframes
              .map((kf) => ({
                frame: Math.max(0, Math.min(prev.totalFrames, Math.round(kf.frame))),
                position: (kf.position?.length === 3
                  ? kf.position
                  : obj.position) as Vec3Tuple,
                rotation: (kf.rotationDeg?.length === 3
                  ? kf.rotationDeg
                  : obj.rotation) as Vec3Tuple,
                scale: (kf.scale?.length === 3 ? kf.scale : obj.scale) as Vec3Tuple,
              }))
              .sort((a, b) => a.frame - b.frame);

            const evaluated = evaluateObjectAtFrame(
              { ...obj, easing: validEasing, keyframes: mappedKeys },
              currentFrame
            );

            return {
              ...obj,
              easing: validEasing,
              keyframes: mappedKeys,
              position: evaluated.position,
              rotation: evaluated.rotation,
              scale: evaluated.scale,
            };
          });
        }

        return {
          ...prev,
          lighting: nextLighting,
          objects: nextObjects,
        };
      });

      setShadingMode('rendered');
      showStatus('Applied AI Director setup to scene');
    },
    [commitProjectChange, currentFrame, selectedId, showStatus]
  );

  // Blender-style Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditingText) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      switch (e.key.toLowerCase()) {
        case 'g':
          e.preventDefault();
          setTransformMode('translate');
          break;
        case 'r':
          e.preventDefault();
          setTransformMode('rotate');
          break;
        case 's':
          if (!e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            setTransformMode('scale');
          }
          break;
        case 'i':
          e.preventDefault();
          handleInsertKeyframe();
          break;
        case ' ':
          e.preventDefault();
          setIsPlaying((p) => !p);
          break;
        case 'n':
          e.preventDefault();
          setInspectorOpen((o) => !o);
          break;
        case 'delete':
        case 'backspace':
        case 'x':
          if (selectedId) {
            e.preventDefault();
            handleDeleteObject(selectedId);
          }
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteObject,
    handleInsertKeyframe,
    handleRedo,
    handleUndo,
    selectedId,
  ]);

  const toggleMobileTab = (tab: Exclude<MobileToolTab, 'viewport'>) => {
    setMobileTab((prev) => (prev === tab ? 'viewport' : tab));
  };

  const mobileSheetTitle =
    mobileTab === 'scene'
      ? 'Scene & Add Objects'
      : mobileTab === 'inspector'
      ? selectedObject
        ? `Inspector · ${selectedObject.name}`
        : 'Inspector'
      : mobileTab === 'timeline'
      ? 'Animation Timeline'
      : 'AI Director Assistant';

  return (
    <div className="w-screen h-dvh bg-[#111215] text-[#eceef2] flex flex-col overflow-hidden">
      {/* Top Bar: Simplified Mobile Header OR Full Desktop Header */}
      {isMobile ? (
        <header className="h-12 shrink-0 bg-[#16181e] border-b border-[#282c36] px-2.5 flex items-center justify-between gap-2 select-none">
          <button
            type="button"
            onClick={() => setMobileProjectOpen(true)}
            className="flex items-center gap-2 min-h-[44px] min-w-0 pr-2 text-left"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              className="text-amber-400 shrink-0"
              aria-hidden="true"
            >
              <path
                d="M12 2L21 7V17L12 22L3 17V7L12 2Z"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path
                d="M12 22V12M12 12L21 7M12 12L3 7"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
            </svg>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100 leading-tight truncate">
                Animistia Studios
              </div>
              <div className="text-[11px] text-slate-400 leading-tight truncate">
                {statusMessage || project.name}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={past.length === 0}
              aria-label="Undo"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-300 disabled:opacity-35 disabled:pointer-events-none active:bg-[#222631]"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={future.length === 0}
              aria-label="Redo"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-300 disabled:opacity-35 disabled:pointer-events-none active:bg-[#222631]"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileProjectOpen(true)}
              aria-label="Project & File Menu"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-200 active:bg-[#222631]"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </header>
      ) : (
        <HeaderBar
          projectName={project.name}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          aiDrawerOpen={aiDrawerOpen}
          hasSaved={hasSaved}
          statusMessage={statusMessage}
          onChangeProjectName={(name) =>
            setProject((prev) => ({ ...prev, name }))
          }
          onUndo={handleUndo}
          onRedo={handleRedo}
          onImportGlb={handleImportGlb}
          onExportJson={() => {
            exportProjectJson(project);
            showStatus('Exported scene JSON');
          }}
          onOpenExportRender={handleOpenExportRender}
          onSaveProject={handleSaveProject}
          onLoadProject={handleLoadProject}
          onToggleAiDrawer={() => setAiDrawerOpen((o) => !o)}
        />
      )}

      {/* Middle Workstation: Viewport3D stays mounted in stable position across Desktop & Mobile */}
      <div
        className={`flex-1 flex min-h-0 overflow-hidden ${
          isMobile ? 'flex-col' : 'flex-row'
        }`}
      >
        {!isMobile && (
          <OutlinerPanel
            objects={project.objects}
            selectedId={selectedId}
            selectedBoneId={selectedBoneId}
            weightCleanupMode={weightCleanupMode}
            onAddObject={handleAddObject}
            onSelectObject={handleSelectObject}
            onSelectBone={handleSelectBone}
            onOpenWeightCleanup={handleOpenWeightCleanup}
            onToggleVisibility={handleToggleVisibility}
            onDeleteObject={handleDeleteObject}
          />
        )}

        <Viewport3D
          ref={viewportRef}
          objects={project.objects}
          selectedId={selectedId}
          shadingMode={shadingMode}
          transformMode={transformMode}
          lighting={project.lighting}
          inspectorOpen={inspectorOpen}
          isMobile={isMobile}
          rigPoseMode={rigPoseMode}
          selectedBoneId={selectedBoneId}
          selectedGuideJointId={selectedGuideJointId}
          weightCleanupMode={weightCleanupMode}
          weightBrushMode={weightBrushMode}
          weightBrushRadius={weightBrushRadius}
          weightBrushStrength={weightBrushStrength}
          weightStrayThreshold={weightStrayThreshold}
          weightStats={weightStats}
          boneMarkerScale={boneMarkerScale}
          meshDiagnosticsEnabled={meshDiagnosticsEnabled}
          autoRigPrompt={autoRigPrompt}
          cameraPresetRequest={cameraPresetRequest}
          onSelectObject={handleSelectObject}
          onSelectBone={handleSelectBone}
          onSelectGuideJoint={handleSelectGuideJoint}
          onGuideJointMoveLive={handleGuideJointMoveLive}
          onGuideJointMoveCommit={handleGuideJointMoveCommit}
          onStartAutoRig={handleStartAutoRig}
          onBindAutoRig={handleBindAutoRig}
          onCancelAutoRig={handleRemoveAutoRig}
          onDismissAutoRigPrompt={() => setAutoRigPrompt(null)}
          onWeightBrushCommit={handleWeightBrushCommit}
          onExitWeightCleanup={() => {
            setWeightCleanupMode(false);
            setWeightStats(null);
            showStatus('Exited Weight Cleanup mode');
          }}
          onWeightStatsChange={setWeightStats}
          onMeshDiagnosticsChange={setMeshDiagnosticStats}
          onTransformLive={handleTransformLive}
          onTransformCommit={handleTransformCommit}
          onBoneTransformLive={handleBoneTransformLive}
          onBoneTransformCommit={handleBoneTransformCommit}
          onChangeShading={setShadingMode}
          onChangeTransformMode={setTransformMode}
          onToggleInspector={() => setInspectorOpen((o) => !o)}
          onToggleRigPoseMode={handleToggleRigPoseMode}
          onToggleRigOverlay={handleToggleRigOverlay}
          onQuickInsertKeyframe={handleInsertKeyframe}
        />

        {!isMobile && inspectorOpen && (
          <InspectorPanel
            selectedObject={selectedObject}
            rigPoseMode={rigPoseMode}
            boneMirrorX={boneMirrorX}
            selectedBoneId={selectedBoneId}
            selectedGuideJointId={selectedGuideJointId}
            autoRigOnUpload={autoRigOnUpload}
            webhookUrl={
              selectedObject
                ? (webhookUrls[selectedObject.id] ??
                  selectedObject.autoRig?.externalWebhookUrl ??
                  '')
                : ''
            }
            weightCleanupMode={weightCleanupMode}
            weightBrushMode={weightBrushMode}
            weightBrushRadius={weightBrushRadius}
            weightBrushStrength={weightBrushStrength}
            weightStrayThreshold={weightStrayThreshold}
            weightStats={weightStats}
            boneMarkerScale={boneMarkerScale}
            meshDiagnosticsEnabled={meshDiagnosticsEnabled}
            meshDiagnosticStats={meshDiagnosticStats}
            transformMode={transformMode}
            currentFrame={currentFrame}
            onUpdateObject={handleUpdateObject}
            onLookThroughCamera={handleLookThroughCamera}
            onToggleRigPoseMode={handleToggleRigPoseMode}
            onChangeTransformMode={setTransformMode}
            onToggleBoneMirrorX={() => {
              setBoneMirrorX((v) => {
                showStatus(!v ? 'Mirror X bone posing enabled' : 'Mirror X bone posing disabled');
                return !v;
              });
            }}
            onSelectBone={handleSelectBone}
            onToggleRigOverlay={handleToggleRigOverlay}
            onUpdateBoneTransform={handleBoneTransformCommit}
            onInsertBoneKeyframe={handleInsertBoneKeyframe}
            onDeleteBoneKeyframe={handleDeleteBoneKeyframe}
            onResetBone={handleResetBone}
            onResetAllBones={handleResetAllBones}
            onToggleAutoRigOnUpload={() => setAutoRigOnUpload((v) => !v)}
            onStartAutoRig={handleStartAutoRig}
            onSelectGuideJoint={handleSelectGuideJoint}
            onUpdateGuideJointPos={handleGuideJointMoveCommit}
            onToggleAutoRigSymmetry={handleToggleAutoRigSymmetry}
            onSymmetrizeRig={handleSymmetrizeRig}
            onUpdateAutoRigFalloff={handleUpdateAutoRigFalloff}
            onToggleSmoothWristAnkle={handleToggleSmoothWristAnkle}
            onFitAutoRigToBounds={handleFitAutoRigToBounds}
            onResetAutoRigGuides={handleResetAutoRigGuides}
            onBindAutoRig={handleBindAutoRig}
            onEditAutoRigGuides={handleEditAutoRigGuides}
            onRemoveAutoRig={handleRemoveAutoRig}
            onUpdateAutoRigWebhook={handleUpdateAutoRigWebhook}
            onSendAutoRigWebhook={handleSendAutoRigWebhook}
            onToggleWeightCleanup={handleToggleWeightCleanup}
            onChangeWeightBrushMode={setWeightBrushMode}
            onChangeWeightBrushRadius={setWeightBrushRadius}
            onChangeWeightBrushStrength={setWeightBrushStrength}
            onChangeWeightStrayThreshold={setWeightStrayThreshold}
            onChangeBoneMarkerScale={setBoneMarkerScale}
            onToggleMeshDiagnostics={() => setMeshDiagnosticsEnabled((v) => !v)}
            onRunWeightOp={handleRunWeightOp}
          />
        )}

        {!isMobile && (
          <AIDirectorDrawer
            open={aiDrawerOpen}
            projectName={project.name}
            fps={project.fps}
            totalFrames={project.totalFrames}
            currentFrame={currentFrame}
            objects={project.objects}
            selectedObject={selectedObject}
            onClose={() => setAiDrawerOpen(false)}
            onApplyDirective={handleApplyDirective}
          />
        )}

        {/* Mobile Half-Sheet Tool Panel */}
        {isMobile && mobileTab !== 'viewport' && (
          <div className="h-[46dvh] shrink-0 bg-[#16181e] border-t border-[#2b303c] flex flex-col min-h-0">
            <div className="h-10 px-3 border-b border-[#252933] flex items-center justify-between shrink-0 bg-[#181b22]">
              <span className="text-xs font-semibold text-slate-200 truncate">
                {mobileSheetTitle}
              </span>
              <button
                type="button"
                onClick={() => setMobileTab('viewport')}
                className="min-h-[36px] px-2.5 flex items-center gap-1 rounded text-xs font-medium text-slate-400 hover:text-white"
              >
                <ChevronDown className="w-4 h-4" />
                <span>Hide</span>
              </button>
            </div>

            {mobileTab === 'scene' && (
              <OutlinerPanel
                variant="mobile"
                objects={project.objects}
                selectedId={selectedId}
                selectedBoneId={selectedBoneId}
                weightCleanupMode={weightCleanupMode}
                onAddObject={handleAddObject}
                onSelectObject={handleSelectObject}
                onSelectBone={handleSelectBone}
                onOpenWeightCleanup={handleOpenWeightCleanup}
                onToggleVisibility={handleToggleVisibility}
                onDeleteObject={handleDeleteObject}
              />
            )}

            {mobileTab === 'inspector' && (
              <InspectorPanel
                variant="mobile"
                selectedObject={selectedObject}
                rigPoseMode={rigPoseMode}
                boneMirrorX={boneMirrorX}
                selectedBoneId={selectedBoneId}
                selectedGuideJointId={selectedGuideJointId}
                autoRigOnUpload={autoRigOnUpload}
                webhookUrl={
                  selectedObject
                    ? (webhookUrls[selectedObject.id] ??
                      selectedObject.autoRig?.externalWebhookUrl ??
                      '')
                    : ''
                }
                weightCleanupMode={weightCleanupMode}
                weightBrushMode={weightBrushMode}
                weightBrushRadius={weightBrushRadius}
                weightBrushStrength={weightBrushStrength}
                weightStrayThreshold={weightStrayThreshold}
                weightStats={weightStats}
                boneMarkerScale={boneMarkerScale}
                meshDiagnosticsEnabled={meshDiagnosticsEnabled}
                meshDiagnosticStats={meshDiagnosticStats}
                transformMode={transformMode}
                currentFrame={currentFrame}
                onUpdateObject={handleUpdateObject}
                onLookThroughCamera={handleLookThroughCamera}
                onToggleRigPoseMode={handleToggleRigPoseMode}
                onChangeTransformMode={setTransformMode}
                onToggleBoneMirrorX={() => {
                  setBoneMirrorX((v) => {
                    showStatus(!v ? 'Mirror X bone posing enabled' : 'Mirror X bone posing disabled');
                    return !v;
                  });
                }}
                onSelectBone={handleSelectBone}
                onToggleRigOverlay={handleToggleRigOverlay}
                onUpdateBoneTransform={handleBoneTransformCommit}
                onInsertBoneKeyframe={handleInsertBoneKeyframe}
                onDeleteBoneKeyframe={handleDeleteBoneKeyframe}
                onResetBone={handleResetBone}
                onResetAllBones={handleResetAllBones}
                onToggleAutoRigOnUpload={() => setAutoRigOnUpload((v) => !v)}
                onStartAutoRig={handleStartAutoRig}
                onSelectGuideJoint={handleSelectGuideJoint}
                onUpdateGuideJointPos={handleGuideJointMoveCommit}
                onToggleAutoRigSymmetry={handleToggleAutoRigSymmetry}
                onSymmetrizeRig={handleSymmetrizeRig}
                onUpdateAutoRigFalloff={handleUpdateAutoRigFalloff}
                onToggleSmoothWristAnkle={handleToggleSmoothWristAnkle}
                onFitAutoRigToBounds={handleFitAutoRigToBounds}
                onResetAutoRigGuides={handleResetAutoRigGuides}
                onBindAutoRig={handleBindAutoRig}
                onEditAutoRigGuides={handleEditAutoRigGuides}
                onRemoveAutoRig={handleRemoveAutoRig}
                onUpdateAutoRigWebhook={handleUpdateAutoRigWebhook}
                onSendAutoRigWebhook={handleSendAutoRigWebhook}
                onToggleWeightCleanup={handleToggleWeightCleanup}
                onChangeWeightBrushMode={setWeightBrushMode}
                onChangeWeightBrushRadius={setWeightBrushRadius}
                onChangeWeightBrushStrength={setWeightBrushStrength}
                onChangeWeightStrayThreshold={setWeightStrayThreshold}
                onChangeBoneMarkerScale={setBoneMarkerScale}
                onToggleMeshDiagnostics={() => setMeshDiagnosticsEnabled((v) => !v)}
                onRunWeightOp={handleRunWeightOp}
              />
            )}

            {mobileTab === 'timeline' && (
              <TimelinePanel
                variant="mobile"
                currentFrame={currentFrame}
                totalFrames={project.totalFrames}
                fps={project.fps}
                isPlaying={isPlaying}
                loop={loop}
                selectedObject={selectedObject}
                rigPoseMode={rigPoseMode}
                selectedBoneId={selectedBoneId}
                onScrubFrame={handleScrubFrame}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onStepFrame={(delta) => {
                  setIsPlaying(false);
                  handleScrubFrame(Math.round(currentFrame) + delta);
                }}
                onJumpToStart={() => {
                  setIsPlaying(false);
                  handleScrubFrame(0);
                }}
                onJumpToEnd={() => {
                  setIsPlaying(false);
                  handleScrubFrame(project.totalFrames);
                }}
                onToggleLoop={() => setLoop((l) => !l)}
                onChangeFps={(fps: FpsOption) =>
                  setProject((prev) => ({ ...prev, fps }))
                }
                onInsertKeyframe={handleInsertKeyframe}
                onDeleteKeyframe={handleDeleteKeyframe}
                onUpdateKeyframes={handleUpdateKeyframes}
                onUpdateChannelEasing={handleUpdateChannelEasing}
              />
            )}

            {mobileTab === 'ai' && (
              <AIDirectorDrawer
                variant="mobile"
                open={true}
                projectName={project.name}
                fps={project.fps}
                totalFrames={project.totalFrames}
                currentFrame={currentFrame}
                objects={project.objects}
                selectedObject={selectedObject}
                onClose={() => setMobileTab('viewport')}
                onApplyDirective={handleApplyDirective}
              />
            )}
          </div>
        )}
      </div>

      {/* Bottom Area: Mobile Thumb Navigation Bar OR Desktop Animation Timeline */}
      {isMobile ? (
        <nav
          aria-label="Mobile Studio Navigation"
          className="h-14 shrink-0 bg-[#16181e] border-t border-[#282c36] grid grid-cols-5 items-center select-none"
        >
          <button
            type="button"
            onClick={() => toggleMobileTab('scene')}
            className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileTab === 'scene' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span className="text-[10px] font-medium">Scene</span>
          </button>

          <button
            type="button"
            onClick={() => toggleMobileTab('inspector')}
            className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileTab === 'inspector' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span className="text-[10px] font-medium">Edit</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause Animation' : 'Play Animation'}
            className="h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5"
          >
            <span
              className={`w-10 h-8 rounded-lg flex items-center justify-center transition-colors ${
                isPlaying
                  ? 'bg-amber-500 text-[#111215]'
                  : 'bg-[#252936] text-slate-100'
              }`}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleMobileTab('timeline')}
            className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileTab === 'timeline' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span className="text-[10px] font-medium font-mono">
              F{String(Math.round(currentFrame)).padStart(3, '0')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleMobileTab('ai')}
            className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileTab === 'ai' ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span className="text-[10px] font-medium">AI</span>
          </button>
        </nav>
      ) : (
        <TimelinePanel
          currentFrame={currentFrame}
          totalFrames={project.totalFrames}
          fps={project.fps}
          isPlaying={isPlaying}
          loop={loop}
          selectedObject={selectedObject}
          rigPoseMode={rigPoseMode}
          selectedBoneId={selectedBoneId}
          onScrubFrame={handleScrubFrame}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onStepFrame={(delta) => {
            setIsPlaying(false);
            handleScrubFrame(Math.round(currentFrame) + delta);
          }}
          onJumpToStart={() => {
            setIsPlaying(false);
            handleScrubFrame(0);
          }}
          onJumpToEnd={() => {
            setIsPlaying(false);
            handleScrubFrame(project.totalFrames);
          }}
          onToggleLoop={() => setLoop((l) => !l)}
          onChangeFps={(fps: FpsOption) =>
            setProject((prev) => ({ ...prev, fps }))
          }
          onInsertKeyframe={handleInsertKeyframe}
          onDeleteKeyframe={handleDeleteKeyframe}
          onUpdateKeyframes={handleUpdateKeyframes}
          onUpdateChannelEasing={handleUpdateChannelEasing}
        />
      )}

      {/* Mobile Project & Device Layout Action Sheet */}
      <MobileProjectSheet
        open={mobileProjectOpen}
        projectName={project.name}
        hasSaved={hasSaved}
        deviceMode={deviceMode}
        preference={preference}
        autoRigOnUpload={autoRigOnUpload}
        onClose={() => setMobileProjectOpen(false)}
        onChangeProjectName={(name) =>
          setProject((prev) => ({ ...prev, name }))
        }
        onImportGlb={handleImportGlb}
        onExportJson={() => {
          exportProjectJson(project);
          showStatus('Exported scene JSON');
        }}
        onOpenExportRender={handleOpenExportRender}
        onSaveProject={handleSaveProject}
        onLoadProject={handleLoadProject}
        onToggleAutoRigOnUpload={() => setAutoRigOnUpload((v) => !v)}
        onChangeDevicePreference={setPreference}
      />

      {/* Offline Shot Export Render Modal */}
      <ExportRenderModal
        open={exportModalOpen}
        projectName={project.name}
        projectFps={project.fps}
        totalFrames={project.totalFrames}
        objects={project.objects}
        isExporting={isExporting}
        progress={exportProgress}
        exportError={exportError}
        exportDoneMessage={exportDoneMessage}
        onClose={() => setExportModalOpen(false)}
        onStartExport={handleStartExport}
        onCancelExport={handleCancelExport}
      />
    </div>
  );
}
