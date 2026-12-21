import { useState } from 'react';
import {
  Bone,
  Brush,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Diamond,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Link2,
  Move,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  Video,
  Wand2,
} from 'lucide-react';
import type {
  EasingType,
  MeshDiagnosticStats,
  SceneObjectData,
  TransformMode,
  Vec3Tuple,
  WeightBrushMode,
  WeightStats,
} from '../types/studio';
import type { SymmetrizeDirection } from '../utils/autoRig';

interface InspectorPanelProps {
  selectedObject: SceneObjectData | null;
  rigPoseMode: boolean;
  boneMirrorX: boolean;
  selectedBoneId: string | null;
  selectedGuideJointId: string | null;
  autoRigOnUpload: boolean;
  webhookUrl: string;
  weightCleanupMode: boolean;
  weightBrushMode: WeightBrushMode;
  weightBrushRadius: number;
  weightBrushStrength: number;
  weightStrayThreshold: number;
  weightStats: WeightStats | null;
  boneMarkerScale: number;
  meshDiagnosticsEnabled: boolean;
  meshDiagnosticStats: MeshDiagnosticStats | null;
  transformMode: TransformMode;
  currentFrame: number;
  variant?: 'desktop' | 'mobile';
  onUpdateObject: (
    id: string,
    updater: (obj: SceneObjectData) => SceneObjectData,
    recordHistory?: boolean
  ) => void;
  onLookThroughCamera: (obj: SceneObjectData) => void;
  onToggleRigPoseMode: () => void;
  onChangeTransformMode: (mode: TransformMode) => void;
  onToggleBoneMirrorX: () => void;
  onSelectBone: (objectId: string, boneId: string) => void;
  onToggleRigOverlay: (objectId: string) => void;
  onUpdateBoneTransform: (
    objectId: string,
    boneId: string,
    rotationDeg: Vec3Tuple,
    positionOffset?: Vec3Tuple
  ) => void;
  onInsertBoneKeyframe: (objectId: string, boneId: string) => void;
  onDeleteBoneKeyframe: (objectId: string, boneId: string) => void;
  onResetBone: (objectId: string, boneId: string) => void;
  onResetAllBones: (objectId: string) => void;
  onToggleAutoRigOnUpload: () => void;
  onStartAutoRig: (objectId: string) => void;
  onSelectGuideJoint: (objectId: string, jointId: string) => void;
  onUpdateGuideJointPos: (
    objectId: string,
    jointId: string,
    position: Vec3Tuple
  ) => void;
  onToggleAutoRigSymmetry: (objectId: string) => void;
  onSymmetrizeRig: (objectId: string, direction: SymmetrizeDirection) => void;
  onUpdateAutoRigFalloff: (objectId: string, falloff: number) => void;
  onToggleSmoothWristAnkle: (objectId: string) => void;
  onFitAutoRigToBounds: (objectId: string) => void;
  onResetAutoRigGuides: (objectId: string) => void;
  onBindAutoRig: (objectId: string) => void;
  onEditAutoRigGuides: (objectId: string) => void;
  onRemoveAutoRig: (objectId: string) => void;
  onUpdateAutoRigWebhook: (objectId: string, url: string) => void;
  onSendAutoRigWebhook: (objectId: string) => Promise<void> | void;
  onToggleWeightCleanup: (objectId: string) => void;
  onChangeWeightBrushMode: (mode: WeightBrushMode) => void;
  onChangeWeightBrushRadius: (radius: number) => void;
  onChangeWeightBrushStrength: (strength: number) => void;
  onChangeWeightStrayThreshold: (threshold: number) => void;
  onChangeBoneMarkerScale: (scale: number) => void;
  onToggleMeshDiagnostics: () => void;
  onRunWeightOp: (
    objectId: string,
    op: 'smooth' | 'normalize' | 'prune' | 'clearStray' | 'scaleBone' | 'resetBase',
    param?: number
  ) => void;
}

const AXES: Array<{ label: string; colorClass: string; index: 0 | 1 | 2 }> = [
  { label: 'X', colorClass: 'text-rose-400', index: 0 },
  { label: 'Y', colorClass: 'text-emerald-400', index: 1 },
  { label: 'Z', colorClass: 'text-sky-400', index: 2 },
];

const EASING_OPTIONS: Array<{ value: EasingType; label: string }> = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeIn', label: 'Ease In' },
  { value: 'easeOut', label: 'Ease Out' },
  { value: 'easeInOut', label: 'Ease In-Out' },
];

function VectorRow({
  label,
  values,
  step,
  isMobile,
  onChange,
}: {
  label: string;
  values: Vec3Tuple;
  step: number;
  isMobile: boolean;
  onChange: (next: Vec3Tuple) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-slate-400">{label}</div>
      <div className="grid grid-cols-3 gap-1.5">
        {AXES.map((axis) => (
          <label
            key={axis.label}
            className={`flex items-center bg-[#111318] border border-[#282c36] focus-within:border-amber-500/70 rounded px-2 gap-1.5 ${
              isMobile ? 'min-h-[42px]' : 'py-1 px-1.5 gap-1'
            }`}
          >
            <span className={`text-[10px] font-mono font-semibold ${axis.colorClass}`}>
              {axis.label}
            </span>
            <input
              type="number"
              step={step}
              value={Number(values[axis.index].toFixed(2))}
              onChange={(e) => {
                const num = parseFloat(e.target.value);
                if (Number.isNaN(num)) return;
                const updated: Vec3Tuple = [...values] as Vec3Tuple;
                updated[axis.index] = num;
                onChange(updated);
              }}
              className={`w-full bg-transparent font-mono text-slate-200 outline-none min-w-0 ${
                isMobile ? 'text-sm' : 'text-xs'
              }`}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

export default function InspectorPanel({
  selectedObject,
  rigPoseMode,
  boneMirrorX,
  selectedBoneId,
  selectedGuideJointId,
  autoRigOnUpload,
  webhookUrl,
  weightCleanupMode,
  weightBrushMode,
  weightBrushRadius,
  weightBrushStrength,
  weightStrayThreshold,
  weightStats,
  boneMarkerScale,
  meshDiagnosticsEnabled,
  meshDiagnosticStats,
  transformMode,
  currentFrame,
  variant = 'desktop',
  onUpdateObject,
  onLookThroughCamera,
  onToggleRigPoseMode,
  onChangeTransformMode,
  onToggleBoneMirrorX,
  onSelectBone,
  onToggleRigOverlay,
  onUpdateBoneTransform,
  onInsertBoneKeyframe,
  onDeleteBoneKeyframe,
  onResetBone,
  onResetAllBones,
  onToggleAutoRigOnUpload,
  onStartAutoRig,
  onSelectGuideJoint,
  onUpdateGuideJointPos,
  onToggleAutoRigSymmetry,
  onSymmetrizeRig,
  onUpdateAutoRigFalloff,
  onToggleSmoothWristAnkle,
  onFitAutoRigToBounds,
  onResetAutoRigGuides,
  onBindAutoRig,
  onEditAutoRigGuides,
  onRemoveAutoRig,
  onUpdateAutoRigWebhook,
  onSendAutoRigWebhook,
  onToggleWeightCleanup,
  onChangeWeightBrushMode,
  onChangeWeightBrushRadius,
  onChangeWeightBrushStrength,
  onChangeWeightStrayThreshold,
  onChangeBoneMarkerScale,
  onToggleMeshDiagnostics,
  onRunWeightOp,
}: InspectorPanelProps) {
  const isMobile = variant === 'mobile';
  const [rigOpen, setRigOpen] = useState(true);
  const [autoRigOpen, setAutoRigOpen] = useState(true);
  const [weightOpen, setWeightOpen] = useState(true);
  const [influenceScale, setInfluenceScale] = useState(1.0);
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [sendingWebhook, setSendingWebhook] = useState(false);

  if (!selectedObject) {
    return (
      <aside
        className={`${
          isMobile
            ? 'w-full flex-1 bg-[#16181e] p-6 flex flex-col justify-center items-center text-center select-none'
            : 'w-[272px] shrink-0 bg-[#16181e] border-l border-[#282c36] p-4 flex flex-col justify-center items-center text-center select-none'
        }`}
      >
        <div className="text-xs font-medium text-slate-400">No Object Selected</div>
        <p className="text-[11px] text-slate-500 mt-1 max-w-[220px]">
          Tap an object in the 3D viewport or Scene tab to edit transforms, materials, and easing.
        </p>
      </aside>
    );
  }

  const isMeshLike =
    selectedObject.kind !== 'pointLight' && selectedObject.kind !== 'camera';

  return (
    <aside
      className={`${
        isMobile
          ? 'w-full flex-1 bg-[#16181e] flex flex-col min-h-0 overflow-y-auto select-none'
          : 'w-[272px] shrink-0 bg-[#16181e] border-l border-[#282c36] flex flex-col min-h-0 overflow-y-auto select-none'
      }`}
    >
      {/* Object Header */}
      <div className="p-3 border-b border-[#252933] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-400 tracking-wide">
            Inspector
          </span>
          <span className="text-[11px] font-mono text-amber-400 capitalize">
            {selectedObject.kind === 'pointLight' ? 'Point Light' : selectedObject.kind}
          </span>
        </div>
        <input
          type="text"
          value={selectedObject.name}
          onChange={(e) =>
            onUpdateObject(
              selectedObject.id,
              (obj) => ({ ...obj, name: e.target.value }),
              false
            )
          }
          className={`w-full bg-[#111318] border border-[#282c36] focus:border-amber-500/70 rounded px-2.5 text-slate-100 outline-none ${
            isMobile ? 'min-h-[42px] text-sm font-medium' : 'py-1.5 text-xs font-medium'
          }`}
        />
      </div>

      {/* Transform Section */}
      <div className="p-3 border-b border-[#252933] space-y-3">
        <div className="text-[11px] font-semibold text-slate-300">Transform</div>
        <VectorRow
          label="Position (m)"
          values={selectedObject.position}
          step={0.1}
          isMobile={isMobile}
          onChange={(next) =>
            onUpdateObject(selectedObject.id, (obj) => ({ ...obj, position: next }))
          }
        />
        <VectorRow
          label="Rotation (deg)"
          values={selectedObject.rotation}
          step={5}
          isMobile={isMobile}
          onChange={(next) =>
            onUpdateObject(selectedObject.id, (obj) => ({ ...obj, rotation: next }))
          }
        />
        <VectorRow
          label="Scale"
          values={selectedObject.scale}
          step={0.1}
          isMobile={isMobile}
          onChange={(next) =>
            onUpdateObject(selectedObject.id, (obj) => ({ ...obj, scale: next }))
          }
        />
      </div>

      {/* Material Controls */}
      {isMeshLike && (
        <div className="p-3 border-b border-[#252933] space-y-3">
          <div className="text-[11px] font-semibold text-slate-300">Material (PBR)</div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Base Color</span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-300 uppercase">
                {selectedObject.material.color}
              </span>
              <input
                type="color"
                value={selectedObject.material.color}
                onChange={(e) =>
                  onUpdateObject(selectedObject.id, (obj) => ({
                    ...obj,
                    material: { ...obj.material, color: e.target.value },
                  }))
                }
                aria-label="Base Color"
                className={`${
                  isMobile ? 'w-11 h-8' : 'w-7 h-6'
                } rounded border border-[#2d323e] bg-transparent cursor-pointer p-0`}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Roughness</span>
              <span className="font-mono text-slate-200">
                {selectedObject.material.roughness.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={selectedObject.material.roughness}
              onChange={(e) =>
                onUpdateObject(selectedObject.id, (obj) => ({
                  ...obj,
                  material: {
                    ...obj.material,
                    roughness: parseFloat(e.target.value),
                  },
                }))
              }
              className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Metalness</span>
              <span className="font-mono text-slate-200">
                {selectedObject.material.metalness.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={selectedObject.material.metalness}
              onChange={(e) =>
                onUpdateObject(selectedObject.id, (obj) => ({
                  ...obj,
                  material: {
                    ...obj.material,
                    metalness: parseFloat(e.target.value),
                  },
                }))
              }
              className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
            />
          </div>
        </div>
      )}

      {/* Point Light Controls */}
      {selectedObject.kind === 'pointLight' && selectedObject.light && (
        <div className="p-3 border-b border-[#252933] space-y-3">
          <div className="text-[11px] font-semibold text-slate-300">Point Light</div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Light Color</span>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-300 uppercase">
                {selectedObject.light.color}
              </span>
              <input
                type="color"
                value={selectedObject.light.color}
                onChange={(e) =>
                  onUpdateObject(selectedObject.id, (obj) => ({
                    ...obj,
                    light: {
                      color: e.target.value,
                      intensity: obj.light?.intensity ?? 12,
                    },
                  }))
                }
                aria-label="Light Color"
                className={`${
                  isMobile ? 'w-11 h-8' : 'w-7 h-6'
                } rounded border border-[#2d323e] bg-transparent cursor-pointer p-0`}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Intensity</span>
              <span className="font-mono text-slate-200">
                {selectedObject.light.intensity.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={50}
              step={0.5}
              value={selectedObject.light.intensity}
              onChange={(e) =>
                onUpdateObject(selectedObject.id, (obj) => ({
                  ...obj,
                  light: {
                    color: obj.light?.color ?? '#ffedd5',
                    intensity: parseFloat(e.target.value),
                  },
                }))
              }
              className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
            />
          </div>
        </div>
      )}

      {/* Camera Controls */}
      {selectedObject.kind === 'camera' && selectedObject.camera && (
        <div className="p-3 border-b border-[#252933] space-y-3">
          <div className="text-[11px] font-semibold text-slate-300">Camera Lens</div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Field of View</span>
              <span className="font-mono text-slate-200">
                {selectedObject.camera.fov}°
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={95}
              step={1}
              value={selectedObject.camera.fov}
              onChange={(e) =>
                onUpdateObject(selectedObject.id, (obj) => ({
                  ...obj,
                  camera: { fov: parseFloat(e.target.value) },
                }))
              }
              className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
            />
          </div>

          <button
            type="button"
            onClick={() => onLookThroughCamera(selectedObject)}
            className={`w-full flex items-center justify-center gap-1.5 px-3 text-xs font-medium rounded bg-[#222733] border border-[#343b4d] text-sky-300 hover:bg-[#293040] transition-colors ${
              isMobile ? 'min-h-[44px] rounded-lg' : 'py-1.5'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Look Through Camera</span>
          </button>
        </div>
      )}

      {/* Auto-Rig Section for Unrigged GLB Models */}
      {selectedObject.kind === 'glb' &&
        !selectedObject.autoRig &&
        (!selectedObject.bones || selectedObject.bones.length === 0) && (
          <div className="border-b border-[#252933]">
            <button
              type="button"
              onClick={() => setAutoRigOpen((o) => !o)}
              className={`w-full px-3 flex items-center justify-between text-left hover:bg-[#1b1e26] transition-colors ${
                isMobile ? 'min-h-[44px]' : 'py-2.5'
              }`}
            >
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <Wand2 className="w-3.5 h-3.5" />
                <span>Auto-Rig</span>
                <span className="text-[10px] font-mono text-slate-500">
                  Unrigged
                </span>
              </span>
              {autoRigOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            {autoRigOpen && (
              <div className="px-3 pb-3 space-y-2.5">
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  No skeleton detected in this model. Place heuristic joint guides to build and bind a reversible rig.
                </p>

                <button
                  type="button"
                  onClick={() => onStartAutoRig(selectedObject.id)}
                  className={`w-full flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded bg-amber-500/20 border border-amber-500/60 text-amber-200 hover:bg-amber-500/30 transition-colors ${
                    isMobile ? 'min-h-[44px] rounded-lg' : 'py-1.5'
                  }`}
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Auto-Rig Model</span>
                </button>

                <label
                  className={`flex items-center justify-between gap-2 px-2.5 rounded bg-[#111318] border border-[#282c36] cursor-pointer ${
                    isMobile ? 'min-h-[42px]' : 'py-1.5'
                  }`}
                >
                  <span className="text-[11px] text-slate-300">
                    Auto-Rig on Upload
                  </span>
                  <input
                    type="checkbox"
                    checked={autoRigOnUpload}
                    onChange={onToggleAutoRigOnUpload}
                    className="w-4 h-4 accent-amber-500"
                  />
                </label>

                {/* Optional External Rigging Service Webhook */}
                <button
                  type="button"
                  onClick={() => setWebhookOpen((o) => !o)}
                  className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200 pt-1"
                >
                  <span className="flex items-center gap-1">
                    <Link2 className="w-3 h-3" />
                    <span>External Rigging Webhook</span>
                  </span>
                  {webhookOpen ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                </button>

                {webhookOpen && (
                  <div className="space-y-1.5">
                    <input
                      type="url"
                      placeholder="https://rig-service.example/hook"
                      value={webhookUrl}
                      onChange={(e) =>
                        onUpdateAutoRigWebhook(selectedObject.id, e.target.value)
                      }
                      className={`w-full bg-[#111318] border border-[#282c36] focus:border-amber-500/70 rounded px-2 text-slate-200 outline-none ${
                        isMobile ? 'min-h-[40px] text-xs' : 'py-1 text-[11px]'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={sendingWebhook}
                      onClick={async () => {
                        setSendingWebhook(true);
                        try {
                          await onSendAutoRigWebhook(selectedObject.id);
                        } finally {
                          setSendingWebhook(false);
                        }
                      }}
                      className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-slate-200 hover:border-amber-500/50 disabled:opacity-40 ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                      }`}
                    >
                      <Send className="w-3 h-3" />
                      <span>
                        {sendingWebhook ? 'Sending...' : 'Send Rig Payload'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      {/* Auto-Rig Guide Placement Mode */}
      {selectedObject.kind === 'glb' &&
        selectedObject.autoRig?.status === 'guide' && (() => {
          const rig = selectedObject.autoRig;
          const activeJoint =
            rig.joints.find((j) => j.id === selectedGuideJointId) ??
            rig.joints.find((j) => j.id === 'hips') ??
            rig.joints[0];

          return (
            <div className="border-b border-[#252933]">
              <button
                type="button"
                onClick={() => setAutoRigOpen((o) => !o)}
                className={`w-full px-3 flex items-center justify-between text-left hover:bg-[#1b1e26] transition-colors ${
                  isMobile ? 'min-h-[44px]' : 'py-2.5'
                }`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Auto-Rig Guides</span>
                  <span className="font-mono text-slate-500">
                    {rig.joints.length}
                  </span>
                </span>
                {autoRigOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {autoRigOpen && activeJoint && (
                <div className="px-3 pb-3 space-y-2.5">
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Drag joint spheres in the viewport or adjust coordinates below, then bind the skeleton.
                  </p>

                  {/* Fit guides cleanly to character mesh bounds & silhouette */}
                  <button
                    type="button"
                    onClick={() => onFitAutoRigToBounds(selectedObject.id)}
                    className={`w-full flex items-center justify-center gap-1.5 px-2.5 text-[11px] font-semibold rounded bg-emerald-500/15 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25 transition-colors ${
                      isMobile ? 'min-h-[42px] rounded-lg' : 'py-1.5'
                    }`}
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Fit to Bounds</span>
                  </button>

                  {/* Mirror X & Reset Guides */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleAutoRigSymmetry(selectedObject.id)}
                      className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded border transition-colors ${
                        isMobile ? 'min-h-[42px] rounded-lg' : 'py-1.5'
                      } ${
                        rig.symmetry
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                          : 'bg-[#111318] border-[#282c36] text-slate-400'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      <span>{rig.symmetry ? 'Mirror X: On' : 'Mirror X: Off'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onResetAutoRigGuides(selectedObject.id)}
                      className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-slate-300 hover:text-white ${
                        isMobile ? 'min-h-[42px] rounded-lg' : 'py-1.5'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Guides</span>
                    </button>
                  </div>

                  {/* Symmetrize Rig (snap mismatched L/R joint markers across X axis) */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-medium text-slate-400">
                      Symmetrize Rig
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onSymmetrizeRig(selectedObject.id, 'leftToRight')
                        }
                        className={`px-1.5 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-sky-300 hover:border-sky-400/50 transition-colors ${
                          isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                        }`}
                      >
                        L → R
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSymmetrizeRig(selectedObject.id, 'rightToLeft')
                        }
                        className={`px-1.5 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-rose-300 hover:border-rose-400/50 transition-colors ${
                          isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                        }`}
                      >
                        R → L
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSymmetrizeRig(selectedObject.id, 'average')
                        }
                        className={`px-1.5 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-amber-300 hover:border-amber-400/50 transition-colors ${
                          isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                        }`}
                      >
                        Avg X
                      </button>
                    </div>
                  </div>

                  {/* Guide Joint Picker */}
                  <select
                    value={activeJoint.id}
                    onChange={(e) =>
                      onSelectGuideJoint(selectedObject.id, e.target.value)
                    }
                    aria-label="Select Guide Joint"
                    className={`w-full bg-[#111318] border border-[#282c36] focus:border-amber-500/70 rounded px-2.5 text-slate-100 outline-none ${
                      isMobile ? 'min-h-[42px] text-sm' : 'py-1.5 text-xs'
                    }`}
                  >
                    {rig.joints.map((j) => {
                      const prefix = '  '.repeat(Math.min(j.depth, 4));
                      return (
                        <option key={j.id} value={j.id}>
                          {prefix}
                          {j.name}
                        </option>
                      );
                    })}
                  </select>

                  {/* Guide Joint Local Position */}
                  <VectorRow
                    label={`${activeJoint.name} Guide (m)`}
                    values={activeJoint.position}
                    step={0.02}
                    isMobile={isMobile}
                    onChange={(next) =>
                      onUpdateGuideJointPos(
                        selectedObject.id,
                        activeJoint.id,
                        next
                      )
                    }
                  />

                  {/* Skin Weight Falloff */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">Weight Falloff</span>
                      <span className="font-mono text-slate-200">
                        {rig.skinFalloff.toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.5}
                      max={5.0}
                      step={0.1}
                      value={rig.skinFalloff}
                      onChange={(e) =>
                        onUpdateAutoRigFalloff(
                          selectedObject.id,
                          parseFloat(e.target.value)
                        )
                      }
                      className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                    />
                  </div>

                  {/* Smooth Wrist / Ankle Falloff Toggle */}
                  <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                    <span>Smooth Wrist / Ankle</span>
                    <input
                      type="checkbox"
                      checked={rig.smoothWristAnkle ?? true}
                      onChange={() => onToggleSmoothWristAnkle(selectedObject.id)}
                      className="accent-amber-500 w-4 h-4 rounded"
                    />
                  </label>

                  {/* Guide Sphere Size Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Bone Size</span>
                      <span className="font-mono text-slate-200">
                        {boneMarkerScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={2.5}
                      step={0.05}
                      value={boneMarkerScale}
                      onChange={(e) =>
                        onChangeBoneMarkerScale(parseFloat(e.target.value))
                      }
                      className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                    />
                  </div>

                  {/* Bind & Cancel */}
                  <button
                    type="button"
                    onClick={() => onBindAutoRig(selectedObject.id)}
                    className={`w-full flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded bg-amber-500 text-[#111215] hover:bg-amber-400 transition-colors ${
                      isMobile ? 'min-h-[44px] rounded-lg' : 'py-1.5'
                    }`}
                  >
                    <Bone className="w-3.5 h-3.5" />
                    <span>Bind Skeleton & Weights</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveAutoRig(selectedObject.id)}
                    className={`w-full flex items-center justify-center gap-1.5 px-3 text-[11px] font-medium rounded bg-[#181b23] border border-[#2b303c] text-slate-400 hover:text-rose-300 transition-colors ${
                      isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                    }`}
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Cancel / Revert to Mesh</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}

      {/* Collapsible Rig / Bones Section for Rigged GLB Models */}
      {selectedObject.kind === 'glb' &&
        selectedObject.bones &&
        selectedObject.bones.length > 0 && (() => {
          const bones = selectedObject.bones;
          const activeBone =
            bones.find((b) => b.id === selectedBoneId) ?? bones[0];
          const activeBoneRot =
            selectedObject.bonePoses?.[activeBone.id]?.rotation ??
            activeBone.restRotation;
          const activeBonePos =
            selectedObject.bonePoses?.[activeBone.id]?.position ?? [0, 0, 0];
          const roundedFrame = Math.round(currentFrame);
          const boneKeys = selectedObject.boneKeyframes?.[activeBone.id] ?? [];
          const hasBoneKeyHere = boneKeys.some((k) => k.frame === roundedFrame);
          const overlayVisible = selectedObject.showRigOverlay ?? rigPoseMode;

          return (
            <div className="border-b border-[#252933]">
              <button
                type="button"
                onClick={() => setRigOpen((o) => !o)}
                className={`w-full px-3 flex items-center justify-between text-left hover:bg-[#1b1e26] transition-colors ${
                  isMobile ? 'min-h-[44px]' : 'py-2.5'
                }`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                  <Bone className="w-3.5 h-3.5" />
                  <span>Rig / Bones</span>
                  <span className="font-mono text-slate-500">
                    {bones.length}
                  </span>
                </span>
                {rigOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {rigOpen && (
                <div className="px-3 pb-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleRigPoseMode}
                      className={`flex items-center justify-center gap-1.5 px-2 text-[11px] font-semibold rounded border transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      } ${
                        rigPoseMode
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                          : 'bg-[#111318] border-[#282c36] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Bone className="w-3 h-3" />
                      <span>{rigPoseMode ? 'Pose: On' : 'Pose Mode'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleRigOverlay(selectedObject.id)}
                      className={`flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded border transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      } ${
                        overlayVisible
                          ? 'bg-[#1d2330] border-sky-500/40 text-sky-300'
                          : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {overlayVisible ? (
                        <Eye className="w-3 h-3" />
                      ) : (
                        <EyeOff className="w-3 h-3" />
                      )}
                      <span>{overlayVisible ? 'Overlay On' : 'Overlay Off'}</span>
                    </button>
                  </div>

                  {/* Bone Sphere Size Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Bone Size</span>
                      <span className="font-mono text-slate-200">
                        {boneMarkerScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={2.5}
                      step={0.05}
                      value={boneMarkerScale}
                      onChange={(e) =>
                        onChangeBoneMarkerScale(parseFloat(e.target.value))
                      }
                      className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                    />
                  </div>

                  {/* Mirror X Toggle for Rig Bone Posing */}
                  <button
                    type="button"
                    onClick={onToggleBoneMirrorX}
                    className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded border transition-colors ${
                      isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                    } ${
                      boneMirrorX
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>
                      {boneMirrorX
                        ? 'Mirror X Pose: On (L/R Paired)'
                        : 'Mirror X Pose: Off'}
                    </span>
                  </button>

                  {/* Bone Selector */}
                  <select
                    value={activeBone.id}
                    onChange={(e) => onSelectBone(selectedObject.id, e.target.value)}
                    aria-label="Select Bone"
                    className={`w-full bg-[#111318] border border-[#282c36] focus:border-sky-400/70 rounded px-2.5 text-slate-100 outline-none ${
                      isMobile ? 'min-h-[42px] text-sm' : 'py-1.5 text-xs'
                    }`}
                  >
                    {bones.map((b) => {
                      const kCount = selectedObject.boneKeyframes?.[b.id]?.length ?? 0;
                      const prefix = '  '.repeat(Math.min(b.depth, 4));
                      return (
                        <option key={b.id} value={b.id}>
                          {prefix}
                          {b.name}
                          {kCount > 0 ? ` (${kCount}k)` : ''}
                        </option>
                      );
                    })}
                  </select>

                  {/* Joint Gizmo Mode: Move or Rotate */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!rigPoseMode) onToggleRigPoseMode();
                        onChangeTransformMode('translate');
                      }}
                      className={`flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded border transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      } ${
                        transformMode === 'translate'
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Move className="w-3.5 h-3.5" />
                      <span>Move Joint</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!rigPoseMode) onToggleRigPoseMode();
                        onChangeTransformMode('rotate');
                      }}
                      className={`flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded border transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      } ${
                        transformMode !== 'translate'
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Rotate Joint</span>
                    </button>
                  </div>

                  {/* Selected Bone Position Offset */}
                  <VectorRow
                    label={`${activeBone.name} Move Offset (m)`}
                    values={activeBonePos}
                    step={0.02}
                    isMobile={isMobile}
                    onChange={(next) =>
                      onUpdateBoneTransform(
                        selectedObject.id,
                        activeBone.id,
                        activeBoneRot,
                        next
                      )
                    }
                  />

                  {/* Selected Bone Rotation */}
                  <VectorRow
                    label={`${activeBone.name} Rotation (deg)`}
                    values={activeBoneRot}
                    step={5}
                    isMobile={isMobile}
                    onChange={(next) =>
                      onUpdateBoneTransform(
                        selectedObject.id,
                        activeBone.id,
                        next,
                        activeBonePos
                      )
                    }
                  />

                  {/* Bone Keyframe & Reset Controls */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onInsertBoneKeyframe(selectedObject.id, activeBone.id)
                      }
                      className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-amber-500/15 border border-amber-500/50 text-amber-300 hover:bg-amber-500/25 transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      }`}
                    >
                      <Diamond className="w-3 h-3 fill-amber-400 text-amber-400" />
                      <span>Key Bone</span>
                    </button>
                    <button
                      type="button"
                      disabled={!hasBoneKeyHere}
                      onClick={() =>
                        onDeleteBoneKeyframe(selectedObject.id, activeBone.id)
                      }
                      className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-slate-300 hover:text-rose-300 disabled:opacity-35 disabled:pointer-events-none transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Del Key</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onResetBone(selectedObject.id, activeBone.id)}
                      className={`flex items-center justify-center gap-1 px-2 text-[11px] rounded bg-[#151820] border border-[#272b36] text-slate-400 hover:text-slate-200 ${
                        isMobile ? 'min-h-[38px] rounded-lg' : 'py-1'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Bone</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onResetAllBones(selectedObject.id)}
                      className={`flex items-center justify-center gap-1 px-2 text-[11px] rounded bg-[#151820] border border-[#272b36] text-slate-400 hover:text-slate-200 ${
                        isMobile ? 'min-h-[38px] rounded-lg' : 'py-1'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Rig</span>
                    </button>
                  </div>

                  {/* Auto-Rig Management Controls (Re-bind / Edit Guides / Webhook / Revert) */}
                  {selectedObject.autoRig?.status === 'bound' && (
                    <div className="pt-2 mt-1 border-t border-[#252933] space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Auto-Rig Mode</span>
                        <span className="font-mono text-amber-300">
                          {selectedObject.autoRig.bindingMode === 'proxy'
                            ? 'Proxy Fallback'
                            : 'Skinned Mesh'}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">Weight Falloff</span>
                          <span className="font-mono text-slate-200">
                            {selectedObject.autoRig.skinFalloff.toFixed(1)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1.5}
                          max={5.0}
                          step={0.1}
                          value={selectedObject.autoRig.skinFalloff}
                          onChange={(e) =>
                            onUpdateAutoRigFalloff(
                              selectedObject.id,
                              parseFloat(e.target.value)
                            )
                          }
                          className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                        />
                      </div>

                      <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                        <span>Smooth Wrist / Ankle</span>
                        <input
                          type="checkbox"
                          checked={selectedObject.autoRig.smoothWristAnkle ?? true}
                          onChange={() => onToggleSmoothWristAnkle(selectedObject.id)}
                          className="accent-amber-500 w-4 h-4 rounded"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => onBindAutoRig(selectedObject.id)}
                          className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-amber-500/15 border border-amber-500/50 text-amber-200 hover:bg-amber-500/25 ${
                            isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                          }`}
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Re-bind</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditAutoRigGuides(selectedObject.id)}
                          className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-slate-200 hover:text-white ${
                            isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                          }`}
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Edit Guides</span>
                        </button>
                      </div>

                      {/* Optional External Rigging Service Webhook */}
                      <button
                        type="button"
                        onClick={() => setWebhookOpen((o) => !o)}
                        className="w-full flex items-center justify-between text-[11px] text-slate-400 hover:text-slate-200"
                      >
                        <span className="flex items-center gap-1">
                          <Link2 className="w-3 h-3" />
                          <span>External Rigging Webhook</span>
                        </span>
                        {webhookOpen ? (
                          <ChevronDown className="w-3 h-3" />
                        ) : (
                          <ChevronRight className="w-3 h-3" />
                        )}
                      </button>

                      {webhookOpen && (
                        <div className="space-y-1.5">
                          <input
                            type="url"
                            placeholder="https://rig-service.example/hook"
                            value={webhookUrl}
                            onChange={(e) =>
                              onUpdateAutoRigWebhook(
                                selectedObject.id,
                                e.target.value
                              )
                            }
                            className={`w-full bg-[#111318] border border-[#282c36] focus:border-amber-500/70 rounded px-2 text-slate-200 outline-none ${
                              isMobile ? 'min-h-[40px] text-xs' : 'py-1 text-[11px]'
                            }`}
                          />
                          <button
                            type="button"
                            disabled={sendingWebhook}
                            onClick={async () => {
                              setSendingWebhook(true);
                              try {
                                await onSendAutoRigWebhook(selectedObject.id);
                              } finally {
                                setSendingWebhook(false);
                              }
                            }}
                            className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-slate-200 hover:border-amber-500/50 disabled:opacity-40 ${
                              isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                            }`}
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {sendingWebhook
                                ? 'Sending...'
                                : 'Send Rig Payload'}
                            </span>
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => onRemoveAutoRig(selectedObject.id)}
                        className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-slate-400 hover:text-rose-300 ${
                          isMobile ? 'min-h-[38px] rounded-lg' : 'py-1'
                        }`}
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>Remove Auto-Rig</span>
                      </button>
                    </div>
                  )}

                  {/* Weight Cleanup / Influence Tools (for bound SkinnedMesh rigs) */}
                  <div className="pt-2 mt-1 border-t border-[#252933]">
                    <button
                      type="button"
                      onClick={() => setWeightOpen((o) => !o)}
                      className={`w-full flex items-center justify-between text-left ${
                        isMobile ? 'min-h-[38px]' : 'py-1'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                        <Brush className="w-3.5 h-3.5" />
                        <span>Weight Cleanup</span>
                      </span>
                      {weightOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>

                    {weightOpen && (
                      <div className="pt-2 space-y-2.5">
                        <button
                          type="button"
                          onClick={() => onToggleWeightCleanup(selectedObject.id)}
                          className={`w-full flex items-center justify-center gap-1.5 px-3 text-xs font-semibold rounded border transition-colors ${
                            isMobile ? 'min-h-[44px] rounded-lg' : 'py-1.5'
                          } ${
                            weightCleanupMode
                              ? 'bg-amber-500 text-[#111215] border-amber-400 hover:bg-amber-400'
                              : 'bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25'
                          }`}
                        >
                          <Brush className="w-3.5 h-3.5" />
                          <span>
                            {weightCleanupMode
                              ? 'Exit Weight Cleanup'
                              : 'Enter Weight Cleanup'}
                          </span>
                        </button>

                        {/* Influence Heatmap Legend */}
                        {weightCleanupMode && (
                          <div className="space-y-1">
                            <div className="h-2 rounded-sm w-full bg-gradient-to-r from-[#232a36] via-[#2563eb] via-[#10b981] via-[#f59e0b] to-[#ef4444] border border-[#2b303c]" />
                            <div className="flex justify-between text-[10px] font-mono text-slate-500">
                              <span>0%</span>
                              <span>50%</span>
                              <span>100%</span>
                            </div>
                          </div>
                        )}

                        {/* Live Vertex Stats */}
                        {weightStats && (
                          <div className="grid grid-cols-3 gap-1 text-center">
                            <div className="bg-[#111318] border border-[#262a34] rounded py-1 px-1">
                              <div className="text-[10px] text-slate-500">Affected</div>
                              <div className="text-[11px] font-mono text-slate-200">
                                {weightStats.affectedCount}
                              </div>
                            </div>
                            <div className="bg-[#111318] border border-[#262a34] rounded py-1 px-1">
                              <div className="text-[10px] text-slate-500">Stray</div>
                              <div className="text-[11px] font-mono text-amber-300">
                                {weightStats.strayCount}
                              </div>
                            </div>
                            <div className="bg-[#111318] border border-[#262a34] rounded py-1 px-1">
                              <div className="text-[10px] text-slate-500">Peak</div>
                              <div className="text-[11px] font-mono text-emerald-300">
                                {Math.round(weightStats.maxWeight * 100)}%
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Brush Mode Picker */}
                        <div className="space-y-1">
                          <div className="text-[10px] font-medium text-slate-400">
                            Brush Tool (paint on mesh)
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {(
                              [
                                { id: 'smooth', label: 'Smooth', active: 'bg-sky-500/20 border-sky-400/60 text-sky-200' },
                                { id: 'add', label: 'Add', active: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200' },
                                { id: 'subtract', label: 'Sub', active: 'bg-amber-500/20 border-amber-400/60 text-amber-200' },
                                { id: 'erase', label: 'Erase', active: 'bg-rose-500/20 border-rose-400/60 text-rose-200' },
                              ] as Array<{ id: WeightBrushMode; label: string; active: string }>
                            ).map((tool) => (
                              <button
                                key={tool.id}
                                type="button"
                                onClick={() => onChangeWeightBrushMode(tool.id)}
                                className={`px-1 text-[11px] font-medium rounded border transition-colors ${
                                  isMobile ? 'min-h-[40px] rounded-lg' : 'py-1'
                                } ${
                                  weightBrushMode === tool.id
                                    ? tool.active
                                    : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {tool.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Brush Radius & Strength */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">Brush Radius</span>
                            <span className="font-mono text-slate-200">
                              {weightBrushRadius.toFixed(2)}m
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.05}
                            max={0.6}
                            step={0.01}
                            value={weightBrushRadius}
                            onChange={(e) =>
                              onChangeWeightBrushRadius(parseFloat(e.target.value))
                            }
                            className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">Brush Strength</span>
                            <span className="font-mono text-slate-200">
                              {Math.round(weightBrushStrength * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={1.0}
                            step={0.05}
                            value={weightBrushStrength}
                            onChange={(e) =>
                              onChangeWeightBrushStrength(parseFloat(e.target.value))
                            }
                            className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                          />
                        </div>

                        {/* Vertex-Group Quick Cleanup Actions */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onRunWeightOp(
                                selectedObject.id,
                                'smooth',
                                weightBrushStrength
                              )
                            }
                            className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-sky-300 hover:border-sky-400/50 ${
                              isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                            }`}
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Smooth</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRunWeightOp(selectedObject.id, 'normalize')
                            }
                            className={`flex items-center justify-center gap-1 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-emerald-300 hover:border-emerald-400/50 ${
                              isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                            }`}
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Normalize</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onRunWeightOp(selectedObject.id, 'prune', 0.02)
                          }
                          className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-sky-200 hover:border-sky-400/50 ${
                            isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                          }`}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Clamp / Prune Small (&lt; 2%)</span>
                        </button>

                        {/* Stray Threshold + Clear Stray Influences */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">Stray Threshold</span>
                            <span className="font-mono text-slate-200">
                              {Math.round(weightStrayThreshold * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.02}
                            max={0.25}
                            step={0.01}
                            value={weightStrayThreshold}
                            onChange={(e) =>
                              onChangeWeightStrayThreshold(parseFloat(e.target.value))
                            }
                            className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onRunWeightOp(
                                selectedObject.id,
                                'clearStray',
                                weightStrayThreshold
                              )
                            }
                            className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#1d2029] border border-[#2b303c] text-amber-300 hover:border-amber-400/50 ${
                              isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Clear Stray Influences</span>
                          </button>
                        </div>

                        {/* Bone Influence Multiplier Slider */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">
                              Bone Influence Scale
                            </span>
                            <span className="font-mono text-slate-200">
                              {influenceScale.toFixed(2)}x
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={2}
                            step={0.05}
                            value={influenceScale}
                            onChange={(e) =>
                              setInfluenceScale(parseFloat(e.target.value))
                            }
                            className={`w-full studio-slider ${isMobile ? 'h-6' : ''}`}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onRunWeightOp(
                                selectedObject.id,
                                'scaleBone',
                                influenceScale
                              )
                            }
                            className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-slate-200 hover:border-sky-400/50 ${
                              isMobile ? 'min-h-[38px] rounded-lg' : 'py-1'
                            }`}
                          >
                            <span>Apply to {activeBone.name}</span>
                          </button>
                        </div>

                        {/* Re-bind / Reset Weights */}
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedObject.autoRig?.status === 'bound') {
                              onBindAutoRig(selectedObject.id);
                            } else {
                              onRunWeightOp(selectedObject.id, 'resetBase');
                            }
                          }}
                          className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded bg-[#151820] border border-[#272b36] text-slate-300 hover:text-white ${
                            isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                          }`}
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>
                            {selectedObject.autoRig?.status === 'bound'
                              ? 'Re-bind / Reset Weights'
                              : 'Reset Weights'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Winding / Non-Manifold Mesh Diagnostic Toggle */}
                  <div className="pt-2 mt-1 border-t border-[#252933] space-y-2">
                    <button
                      type="button"
                      onClick={onToggleMeshDiagnostics}
                      className={`w-full flex items-center justify-center gap-1.5 px-2 text-[11px] font-medium rounded border transition-colors ${
                        isMobile ? 'min-h-[40px] rounded-lg' : 'py-1.5'
                      } ${
                        meshDiagnosticsEnabled
                          ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                          : 'bg-[#111318] border-[#282c36] text-slate-300 hover:text-white'
                      }`}
                    >
                      <TriangleAlert className="w-3.5 h-3.5" />
                      <span>
                        {meshDiagnosticsEnabled
                          ? 'Winding Diagnostic: On'
                          : 'Check Winding / Seams'}
                      </span>
                    </button>

                    {meshDiagnosticsEnabled && meshDiagnosticStats && (
                      <div className="bg-[#111318] border border-[#262a34] rounded p-2 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                            Inverted tris
                          </span>
                          <span className="font-mono text-rose-300">
                            {meshDiagnosticStats.invertedTriangles}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-2 h-2 rounded-full bg-fuchsia-400 inline-block" />
                            Non-manifold tris
                          </span>
                          <span className="font-mono text-fuchsia-300">
                            {meshDiagnosticStats.nonManifoldTriangles}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block" />
                            Open cuff/seam edges
                          </span>
                          <span className="font-mono text-cyan-300">
                            {meshDiagnosticStats.boundaryEdges}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-[#222630]">
                          <span className="text-slate-400">Unnormalized verts</span>
                          <span
                            className={`font-mono ${
                              meshDiagnosticStats.unnormalizedVertices > 0
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            {meshDiagnosticStats.unnormalizedVertices}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

      {/* Animation Easing Curve */}
      <div className="p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-300">
            Keyframe Easing
          </span>
          <span className="text-[11px] font-mono text-slate-500">
            {selectedObject.keyframes.length} keys
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {EASING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() =>
                onUpdateObject(selectedObject.id, (obj) => ({
                  ...obj,
                  easing: opt.value,
                }))
              }
              className={`px-2 text-xs font-medium rounded border transition-colors ${
                isMobile ? 'min-h-[42px] rounded-lg' : 'py-1.5'
              } ${
                selectedObject.easing === opt.value
                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                  : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
