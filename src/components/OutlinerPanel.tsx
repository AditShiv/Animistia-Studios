import { useState } from 'react';
import {
  Bone,
  Box,
  Brush,
  Camera,
  ChevronDown,
  ChevronRight,
  Circle,
  Cone,
  Cylinder,
  Eye,
  EyeOff,
  Lightbulb,
  Square,
  Trash2,
} from 'lucide-react';
import type { ObjectKind, SceneObjectData } from '../types/studio';

interface OutlinerPanelProps {
  objects: SceneObjectData[];
  selectedId: string | null;
  selectedBoneId: string | null;
  weightCleanupMode?: boolean;
  variant?: 'desktop' | 'mobile';
  onAddObject: (kind: ObjectKind) => void;
  onSelectObject: (id: string) => void;
  onSelectBone: (objectId: string, boneId: string) => void;
  onOpenWeightCleanup?: (objectId: string) => void;
  onToggleVisibility: (id: string) => void;
  onDeleteObject: (id: string) => void;
}

const ADD_PRIMITIVES: Array<{
  kind: ObjectKind;
  label: string;
  icon: typeof Box;
}> = [
  { kind: 'cube', label: 'Cube', icon: Box },
  { kind: 'sphere', label: 'Sphere', icon: Circle },
  { kind: 'cylinder', label: 'Cylinder', icon: Cylinder },
  { kind: 'plane', label: 'Plane', icon: Square },
  { kind: 'cone', label: 'Cone', icon: Cone },
  { kind: 'pointLight', label: 'Light', icon: Lightbulb },
  { kind: 'camera', label: 'Camera', icon: Camera },
];

function KindIcon({ kind }: { kind: ObjectKind }) {
  switch (kind) {
    case 'sphere':
      return <Circle className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'cylinder':
      return <Cylinder className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    case 'plane':
      return <Square className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
    case 'cone':
      return <Cone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'pointLight':
      return <Lightbulb className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
    case 'camera':
      return <Camera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
    case 'glb':
      return <Box className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    case 'cube':
    default:
      return <Box className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  }
}

export default function OutlinerPanel({
  objects,
  selectedId,
  selectedBoneId,
  weightCleanupMode = false,
  variant = 'desktop',
  onAddObject,
  onSelectObject,
  onSelectBone,
  onOpenWeightCleanup,
  onToggleVisibility,
  onDeleteObject,
}: OutlinerPanelProps) {
  const isMobile = variant === 'mobile';
  const [expandedRigs, setExpandedRigs] = useState<Set<string>>(new Set());

  const toggleRigExpand = (id: string) => {
    setExpandedRigs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <aside
      className={`${
        isMobile
          ? 'w-full flex-1 bg-[#16181e] flex flex-col min-h-0 select-none'
          : 'w-60 shrink-0 bg-[#16181e] border-r border-[#282c36] flex flex-col min-h-0 select-none'
      }`}
    >
      {/* Add Toolbar */}
      <div className="p-3 border-b border-[#252933]">
        <div className="text-[11px] font-semibold text-slate-400 tracking-wide mb-2">
          Add to Scene
        </div>
        <div className={`grid gap-1.5 ${isMobile ? 'grid-cols-4' : 'grid-cols-4'}`}>
          {ADD_PRIMITIVES.map(({ kind, label, icon: Icon }) => (
            <button
              key={kind}
              type="button"
              onClick={() => onAddObject(kind)}
              title={`Add ${label}`}
              className={`flex flex-col items-center justify-center gap-1 px-1 rounded bg-[#1d2029] border border-[#2a2f3b] text-slate-300 hover:text-white hover:border-amber-500/50 hover:bg-[#232834] transition-colors ${
                isMobile ? 'min-h-[48px] py-2 rounded-lg' : 'py-1.5'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-amber-400/90" />
              <span className="text-[10px] font-medium leading-none">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Scene Outliner Tree */}
      <div className="px-3 py-2 border-b border-[#252933] flex items-center justify-between">
        <span className="text-[11px] font-semibold text-slate-400 tracking-wide">
          Scene Outliner
        </span>
        <span className="text-[11px] font-mono text-slate-500">{objects.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {objects.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-500">
            Scene is empty. Add a mesh, light, or camera above.
          </div>
        ) : (
          objects.map((obj) => {
            const isSelected = obj.id === selectedId;
            const hasBones = Boolean(obj.bones && obj.bones.length > 0);
            const isRigExpanded = expandedRigs.has(obj.id);
            return (
              <div key={obj.id} className="space-y-0.5">
                <div
                  onClick={() => onSelectObject(obj.id)}
                  className={`group flex items-center justify-between gap-2 px-2.5 rounded-lg cursor-pointer transition-colors ${
                    isMobile ? 'min-h-[48px] py-1.5' : 'py-1.5 rounded'
                  } ${
                    isSelected
                      ? 'bg-amber-500/15 border border-amber-500/40 text-amber-100'
                      : 'border border-transparent text-slate-300 hover:bg-[#1e222b]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {hasBones && (
                      <button
                        type="button"
                        aria-label={isRigExpanded ? 'Collapse Rig Bones' : 'Expand Rig Bones'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRigExpand(obj.id);
                        }}
                        className={`${
                          isMobile ? 'min-w-[30px] min-h-[36px]' : 'p-0.5'
                        } flex items-center justify-center rounded text-sky-400 hover:bg-[#2a2f3b] shrink-0`}
                      >
                        {isRigExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <KindIcon kind={obj.kind} />
                    <span
                      className={`${isMobile ? 'text-sm' : 'text-xs'} truncate ${
                        !obj.visible ? 'opacity-45 line-through' : ''
                      }`}
                    >
                      {obj.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {hasBones && (
                      <span
                        title={`${obj.bones!.length} bones`}
                        className="text-[10px] font-mono text-sky-400/90 pr-0.5"
                      >
                        {obj.bones!.length}b
                      </span>
                    )}
                    {obj.keyframes.length > 0 && (
                      <span
                        title={`${obj.keyframes.length} keyframes`}
                        className="text-[10px] font-mono text-amber-400/80 pr-0.5"
                      >
                        {obj.keyframes.length}k
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVisibility(obj.id);
                      }}
                      title={obj.visible ? 'Hide Object' : 'Show Object'}
                      className={`${
                        isMobile ? 'min-w-[44px] min-h-[44px]' : 'p-1'
                      } flex items-center justify-center rounded text-slate-400 hover:text-slate-100 hover:bg-[#2a2f3b]`}
                    >
                      {obj.visible ? (
                        <Eye className="w-4 h-4" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-slate-500" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteObject(obj.id);
                      }}
                      title="Delete Object"
                      className={`${
                        isMobile ? 'min-w-[44px] min-h-[44px]' : 'p-1'
                      } flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-[#2a2f3b]`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Collapsible Rig / Bones Hierarchy */}
                {hasBones && isRigExpanded && (
                  <div className="pl-3 space-y-0.5 border-l border-[#262c3a] ml-3">
                    {onOpenWeightCleanup && (
                      <button
                        type="button"
                        onClick={() => onOpenWeightCleanup(obj.id)}
                        className={`w-full flex items-center justify-center gap-1.5 px-2 mb-1 rounded border text-[11px] font-medium transition-colors ${
                          isMobile ? 'min-h-[42px] rounded-lg' : 'py-1'
                        } ${
                          weightCleanupMode && obj.id === selectedId
                            ? 'bg-amber-500/20 border-amber-500/60 text-amber-200'
                            : 'bg-[#1a1e28] border-[#2b3140] text-amber-300/90 hover:border-amber-500/50'
                        }`}
                      >
                        <Brush className="w-3 h-3" />
                        <span>
                          {weightCleanupMode && obj.id === selectedId
                            ? 'Exit Weight Cleanup'
                            : 'Weight Cleanup'}
                        </span>
                      </button>
                    )}
                    {obj.bones!.map((bone) => {
                      const isBoneSelected =
                        obj.id === selectedId && bone.id === selectedBoneId;
                      const boneKeyCount = obj.boneKeyframes?.[bone.id]?.length ?? 0;
                      const indentPx = Math.min(bone.depth, 5) * 10;
                      return (
                        <button
                          key={bone.id}
                          type="button"
                          onClick={() => onSelectBone(obj.id, bone.id)}
                          style={{ paddingLeft: `${8 + indentPx}px` }}
                          className={`w-full flex items-center justify-between gap-2 pr-2 rounded text-left transition-colors ${
                            isMobile ? 'min-h-[44px] py-1.5 text-xs' : 'py-1 text-[11px]'
                          } ${
                            isBoneSelected
                              ? 'bg-sky-500/20 border border-sky-400/50 text-sky-200'
                              : 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#1e222b]'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <Bone className="w-3 h-3 text-sky-400/80 shrink-0" />
                            <span className="truncate">{bone.name}</span>
                          </span>
                          {boneKeyCount > 0 && (
                            <span className="text-[10px] font-mono text-amber-400/80 shrink-0">
                              {boneKeyCount}k
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
