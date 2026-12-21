import { useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Diamond,
  List,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Trash2,
} from 'lucide-react';
import type {
  CurveChannelKey,
  EasingType,
  FpsOption,
  Keyframe,
  SceneObjectData,
} from '../types/studio';
import GraphEditor from './GraphEditor';

interface TimelinePanelProps {
  currentFrame: number;
  totalFrames: number;
  fps: FpsOption;
  isPlaying: boolean;
  loop: boolean;
  selectedObject: SceneObjectData | null;
  rigPoseMode?: boolean;
  selectedBoneId?: string | null;
  variant?: 'desktop' | 'mobile';
  onScrubFrame: (frame: number) => void;
  onTogglePlay: () => void;
  onStepFrame: (delta: number) => void;
  onJumpToStart: () => void;
  onJumpToEnd: () => void;
  onToggleLoop: () => void;
  onChangeFps: (fps: FpsOption) => void;
  onInsertKeyframe: () => void;
  onDeleteKeyframe: () => void;
  onUpdateKeyframes: (
    objectId: string,
    nextKeyframes: Keyframe[],
    recordHistory: boolean
  ) => void;
  onUpdateChannelEasing: (
    objectId: string,
    channel: CurveChannelKey,
    easing: EasingType
  ) => void;
}

const FPS_OPTIONS: FpsOption[] = [12, 24, 30, 60];

function formatTimecode(frame: number, fps: number): string {
  const totalSeconds = frame / fps;
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const sub = Math.round(frame % fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(sub).padStart(2, '0')}`;
}

export default function TimelinePanel({
  currentFrame,
  totalFrames,
  fps,
  isPlaying,
  loop,
  selectedObject,
  rigPoseMode = false,
  selectedBoneId = null,
  variant = 'desktop',
  onScrubFrame,
  onTogglePlay,
  onStepFrame,
  onJumpToStart,
  onJumpToEnd,
  onToggleLoop,
  onChangeFps,
  onInsertKeyframe,
  onDeleteKeyframe,
  onUpdateKeyframes,
  onUpdateChannelEasing,
}: TimelinePanelProps) {
  const isMobile = variant === 'mobile';
  const [viewMode, setViewMode] = useState<'dope' | 'graph'>('dope');
  const [collapsed, setCollapsed] = useState(false);
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const roundedFrame = Math.round(currentFrame);

  const isPosingBone = Boolean(
    rigPoseMode && selectedBoneId && selectedObject?.bones?.some((b) => b.id === selectedBoneId)
  );
  const activeBoneInfo = isPosingBone
    ? selectedObject?.bones?.find((b) => b.id === selectedBoneId) ?? null
    : null;
  const activeBoneKeys =
    isPosingBone && selectedBoneId
      ? selectedObject?.boneKeyframes?.[selectedBoneId] ?? []
      : [];

  const hasKeyAtCurrentFrame = isPosingBone
    ? activeBoneKeys.some((k) => k.frame === roundedFrame)
    : Boolean(selectedObject?.keyframes.some((k) => k.frame === roundedFrame));

  const scrubFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onScrubFrame(Math.round(ratio * totalFrames));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.pointerType === 'mouse') return;
    if (e.pointerType !== 'mouse' || e.buttons === 1) {
      scrubFromClientX(e.clientX);
    }
  };

  const playheadPercent = (currentFrame / totalFrames) * 100;
  const rulerTicks = isMobile
    ? [0, 48, 96, 144, 192, 240]
    : [0, 24, 48, 72, 96, 120, 144, 168, 192, 216, 240];

  const lanes = isMobile
    ? ['Keys', 'Pos', 'Rot', 'Scale']
    : ['Summary', 'Position', 'Rotation', 'Scale'];

  const desktopHeightClass = collapsed
    ? 'h-10'
    : viewMode === 'graph'
    ? 'h-64'
    : 'h-44';

  return (
    <section
      className={`${
        isMobile
          ? 'w-full flex-1 bg-[#15171d] flex flex-col min-h-0 select-none'
          : `${desktopHeightClass} shrink-0 bg-[#15171d] border-t border-[#282c36] flex flex-col select-none transition-[height] duration-150`
      }`}
    >
      {/* Transport & Keyframe Bar */}
      {isMobile ? (
        <div className="shrink-0 p-2.5 border-b border-[#242832] bg-[#181b22] space-y-2">
          {/* Mobile Row 1: Frame, FPS & Loop */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 font-mono text-xs bg-[#111318] border border-[#282c36] rounded-lg px-2.5 py-1.5">
                <span className="text-amber-400 font-semibold">
                  {String(roundedFrame).padStart(3, '0')}
                </span>
                <span className="text-slate-600">/</span>
                <span className="text-slate-400">{totalFrames}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {formatTimecode(roundedFrame, fps)}
              </span>
            </div>

            <div className="flex items-center gap-1 border border-[#282c36] rounded-lg bg-[#111318] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('dope')}
                className={`min-h-[32px] px-2 text-[11px] font-medium rounded transition-colors flex items-center gap-1 ${
                  viewMode === 'dope'
                    ? 'bg-[#2a2f3d] text-amber-400'
                    : 'text-slate-400'
                }`}
              >
                <List className="w-3 h-3" />
                <span>Keys</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={`min-h-[32px] px-2 text-[11px] font-medium rounded transition-colors flex items-center gap-1 ${
                  viewMode === 'graph'
                    ? 'bg-[#2a2f3d] text-amber-400'
                    : 'text-slate-400'
                }`}
              >
                <Activity className="w-3 h-3" />
                <span>Graph</span>
              </button>
            </div>
          </div>

          {/* Mobile Row 2: Transport + Keyframe Actions */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onJumpToStart}
                aria-label="Jump to Start"
                className="min-w-[38px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 active:bg-[#252a35]"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onStepFrame(-1)}
                aria-label="Step Back"
                className="min-w-[38px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 active:bg-[#252a35]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className={`min-h-[40px] flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  isPlaying
                    ? 'bg-amber-500 text-[#111215]'
                    : 'bg-[#242936] text-slate-100'
                }`}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStepFrame(1)}
                aria-label="Step Forward"
                className="min-w-[38px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 active:bg-[#252a35]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onJumpToEnd}
                aria-label="Jump to End"
                className="min-w-[38px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 active:bg-[#252a35]"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onToggleLoop}
                aria-label="Toggle Loop"
                className={`min-w-[38px] min-h-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                  loop
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                    : 'border-transparent text-slate-400'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onInsertKeyframe}
                disabled={!selectedObject}
                title="Insert Keyframe"
                className="min-h-[40px] flex items-center gap-1 px-2.5 text-xs font-medium rounded-lg bg-amber-500/15 border border-amber-500/50 text-amber-300 disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap"
              >
                <Diamond className="w-3 h-3 fill-amber-400 text-amber-400" />
                <span>Key</span>
              </button>
              <button
                type="button"
                onClick={onDeleteKeyframe}
                disabled={!selectedObject || !hasKeyAtCurrentFrame}
                aria-label="Delete Keyframe"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[#1d2029] border border-[#2b303c] text-slate-300 disabled:opacity-35 disabled:pointer-events-none"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile FPS Quick Strip */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[10px] font-medium text-slate-500">
              {isPosingBone && activeBoneInfo
                ? `Bone: ${activeBoneInfo.name}`
                : selectedObject
                ? `Object: ${selectedObject.name}`
                : 'No selection'}
            </span>
            <div className="flex items-center gap-0.5 border border-[#282c36] rounded bg-[#111318] p-0.5">
              {FPS_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onChangeFps(opt)}
                  className={`min-h-[26px] px-2 text-[10px] font-mono rounded transition-colors ${
                    fps === opt
                      ? 'bg-[#2a2f3d] text-amber-400 font-semibold'
                      : 'text-slate-400'
                  }`}
                >
                  {opt}
                </button>
              ))}
              <span className="text-[9px] text-slate-500 px-1">FPS</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="h-10 shrink-0 px-3 border-b border-[#242832] flex items-center justify-between gap-3 bg-[#181b22]">
          {/* Left: Frame Readout & FPS */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 font-mono text-xs bg-[#111318] border border-[#282c36] rounded px-2.5 py-1">
              <span className="text-amber-400 font-semibold">
                {String(roundedFrame).padStart(3, '0')}
              </span>
              <span className="text-slate-600">/</span>
              <span className="text-slate-400">{totalFrames}</span>
            </div>

            <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
              {formatTimecode(roundedFrame, fps)}
            </span>

            <div className="flex items-center gap-1 border border-[#282c36] rounded bg-[#111318] p-0.5">
              {FPS_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onChangeFps(opt)}
                  className={`px-1.5 py-0.5 text-[11px] font-mono rounded-sm transition-colors ${
                    fps === opt
                      ? 'bg-[#2a2f3d] text-amber-400 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt}
                </button>
              ))}
              <span className="text-[10px] text-slate-500 px-1">FPS</span>
            </div>
          </div>

          {/* Center: Playback Transport */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onJumpToStart}
              title="Jump to Start (Frame 0)"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#252a35] transition-colors"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onStepFrame(-1)}
              title="Step Back 1 Frame"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#252a35] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              title="Play / Pause (Space)"
              className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition-colors ${
                isPlaying
                  ? 'bg-amber-500 text-[#111215]'
                  : 'bg-[#242936] text-slate-100 hover:bg-[#2f3647]'
              }`}
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => onStepFrame(1)}
              title="Step Forward 1 Frame"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#252a35] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onJumpToEnd}
              title="Jump to End (Frame 240)"
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#252a35] transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleLoop}
              title="Toggle Loop Playback"
              className={`ml-1 p-1.5 rounded border transition-colors ${
                loop
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#252a35]'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Right: Mode Toggle, Keyframe Controls & Collapse */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center border border-[#282c36] rounded bg-[#111318] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setViewMode('dope');
                  setCollapsed(false);
                }}
                title="Dope Sheet View"
                className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors ${
                  viewMode === 'dope' && !collapsed
                    ? 'bg-[#2a2f3d] text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <List className="w-3 h-3" />
                <span>Dope Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('graph');
                  setCollapsed(false);
                }}
                title="Animation Curves Graph Editor"
                className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors ${
                  viewMode === 'graph' && !collapsed
                    ? 'bg-[#2a2f3d] text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Activity className="w-3 h-3" />
                <span>Graph Editor</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onInsertKeyframe}
              disabled={!selectedObject}
              title={
                isPosingBone && activeBoneInfo
                  ? `Insert Bone Keyframe for ${activeBoneInfo.name} (I)`
                  : 'Insert Keyframe at Current Frame (I)'
              }
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded bg-amber-500/15 border border-amber-500/50 text-amber-300 hover:bg-amber-500/25 disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <Diamond className="w-3 h-3 fill-amber-400 text-amber-400" />
              <span>{isPosingBone ? 'Key Bone (I)' : 'Insert Keyframe (I)'}</span>
            </button>

            <button
              type="button"
              onClick={onDeleteKeyframe}
              disabled={!selectedObject || !hasKeyAtCurrentFrame}
              title="Delete Keyframe at Current Frame"
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded bg-[#1d2029] border border-[#2b303c] text-slate-300 hover:text-rose-300 hover:border-rose-500/40 disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              <span className="hidden xl:inline">Delete Key</span>
            </button>

            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              title={collapsed ? 'Expand Timeline' : 'Collapse Timeline'}
              aria-label={collapsed ? 'Expand Timeline' : 'Collapse Timeline'}
              className="p-1.5 rounded bg-[#1d2029] border border-[#2b303c] text-slate-400 hover:text-white transition-colors"
            >
              {collapsed ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Body: Dope Sheet OR Graph Editor (Hidden when collapsed on desktop) */}
      {(!collapsed || isMobile) &&
        (viewMode === 'graph' ? (
          <GraphEditor
            selectedObject={selectedObject}
            currentFrame={currentFrame}
            totalFrames={totalFrames}
            isMobile={isMobile}
            onScrubFrame={onScrubFrame}
            onUpdateKeyframes={onUpdateKeyframes}
            onUpdateChannelEasing={onUpdateChannelEasing}
          />
        ) : (
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Left Track Labels */}
            <div
              className={`${
                isMobile ? 'w-16' : 'w-44'
              } shrink-0 border-r border-[#242832] bg-[#16181e] flex flex-col`}
            >
              <div className="h-6 px-2 border-b border-[#242832] flex items-center text-[10px] font-medium text-slate-400 truncate">
                {isPosingBone && activeBoneInfo
                  ? `${activeBoneInfo.name}`
                  : selectedObject
                  ? selectedObject.name
                  : 'None'}
              </div>
              {(isPosingBone ? ['Bone Keys', 'Rot X', 'Rot Y', 'Rot Z'] : lanes).map(
                (trackName, idx) => (
                  <div
                    key={trackName}
                    className={`flex-1 px-2 flex items-center text-[11px] border-b border-[#1f222b] last:border-b-0 ${
                      idx === 0
                        ? 'font-semibold text-slate-200 bg-[#191c23]'
                        : 'text-slate-400'
                    }`}
                  >
                    {trackName}
                  </div>
                )
              )}
            </div>

            {/* Interactive Scrubber + Keyframe Diamond Tracks */}
            <div className="flex-1 relative min-w-0 px-3 bg-[#121419]">
              <div
                ref={trackAreaRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                className="relative w-full h-full flex flex-col cursor-ew-resize touch-none"
              >
                {/* Frame Ruler */}
                <div className="h-6 relative border-b border-[#252933]">
                  {rulerTicks.map((tick) => {
                    const pct = (tick / totalFrames) * 100;
                    return (
                      <div
                        key={tick}
                        style={{ left: `${pct}%` }}
                        className="absolute top-0 bottom-0 flex flex-col items-center -translate-x-1/2 pointer-events-none"
                      >
                        <span className="text-[10px] font-mono text-slate-500 leading-tight mt-0.5">
                          {tick}
                        </span>
                        <div className="w-px flex-1 bg-[#2a2f3b]" />
                      </div>
                    );
                  })}
                </div>

                {/* 4 Track Lanes */}
                {lanes.map((lane, laneIdx) => (
                  <div
                    key={lane}
                    className={`flex-1 relative border-b border-[#1d2028] last:border-b-0 ${
                      laneIdx === 0 ? 'bg-[#171a21]/80' : ''
                    }`}
                  >
                    {/* Vertical grid lines */}
                    {rulerTicks.map((tick) => (
                      <div
                        key={tick}
                        style={{ left: `${(tick / totalFrames) * 100}%` }}
                        className="absolute top-0 bottom-0 w-px bg-[#1d212a] pointer-events-none"
                      />
                    ))}

                    {/* Keyframe Diamonds (Object or Selected Bone) */}
                    {(isPosingBone
                      ? activeBoneKeys
                      : selectedObject?.keyframes ?? []
                    ).map((kf) => {
                      const pct = (kf.frame / totalFrames) * 100;
                      const isCurrent = kf.frame === roundedFrame;
                      return (
                        <button
                          key={`${lane}_${kf.frame}`}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onScrubFrame(kf.frame);
                          }}
                          title={`Frame ${kf.frame}`}
                          style={{ left: `${pct}%` }}
                          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 group z-10 flex items-center justify-center ${
                            isMobile ? 'min-w-[28px] min-h-[28px]' : 'p-1'
                          }`}
                        >
                          <span
                            className={`block rotate-45 transition-transform ${
                              laneIdx === 0 ? 'w-2.5 h-2.5' : 'w-2 h-2'
                            } ${
                              isCurrent
                                ? isPosingBone
                                  ? 'bg-sky-300 ring-2 ring-sky-400/50 scale-110'
                                  : 'bg-amber-300 ring-2 ring-amber-400/50 scale-110'
                                : isPosingBone
                                ? 'bg-sky-500/85 group-hover:bg-sky-300'
                                : 'bg-amber-500/85 group-hover:bg-amber-300'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                ))}

                {/* Playhead Needle */}
                <div
                  style={{ left: `${playheadPercent}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 pointer-events-none z-20 -translate-x-1/2"
                >
                  <div className="w-2.5 h-3 bg-amber-400 -translate-x-[4px] rounded-b-sm" />
                </div>
              </div>
            </div>
          </div>
        ))}
    </section>
  );
}
