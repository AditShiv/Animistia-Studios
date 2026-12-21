import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import type {
  CurveChannelKey,
  EasingType,
  Keyframe,
  SceneObjectData,
} from '../types/studio';
import {
  applyEasing,
  getChannelEasing,
  getKeyframeChannelValue,
  setKeyframeChannelValue,
} from '../utils/animation';

interface GraphEditorProps {
  selectedObject: SceneObjectData | null;
  currentFrame: number;
  totalFrames: number;
  isMobile: boolean;
  onScrubFrame: (frame: number) => void;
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

interface ChannelMeta {
  key: CurveChannelKey;
  group: 'pos' | 'rot' | 'scale';
  axis: 'X' | 'Y' | 'Z';
  label: string;
  color: string;
  dashed?: boolean;
}

const CHANNELS: ChannelMeta[] = [
  { key: 'positionX', group: 'pos', axis: 'X', label: 'Pos X', color: '#fb7185' },
  { key: 'positionY', group: 'pos', axis: 'Y', label: 'Pos Y', color: '#4ade80' },
  { key: 'positionZ', group: 'pos', axis: 'Z', label: 'Pos Z', color: '#38bdf8' },
  { key: 'rotationX', group: 'rot', axis: 'X', label: 'Rot X', color: '#f43f5e', dashed: true },
  { key: 'rotationY', group: 'rot', axis: 'Y', label: 'Rot Y', color: '#22c55e', dashed: true },
  { key: 'rotationZ', group: 'rot', axis: 'Z', label: 'Rot Z', color: '#0ea5e9', dashed: true },
  { key: 'scaleX', group: 'scale', axis: 'X', label: 'Scale X', color: '#fbbf24' },
  { key: 'scaleY', group: 'scale', axis: 'Y', label: 'Scale Y', color: '#a78bfa' },
  { key: 'scaleZ', group: 'scale', axis: 'Z', label: 'Scale Z', color: '#2dd4bf' },
];

const EASING_LIST: Array<{ value: EasingType; label: string }> = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeIn', label: 'Ease In' },
  { value: 'easeOut', label: 'Ease Out' },
  { value: 'easeInOut', label: 'In-Out' },
];

function sampleChannelAtFrame(
  keyframes: Keyframe[],
  channel: CurveChannelKey,
  easing: EasingType,
  frame: number
): number {
  if (keyframes.length === 0) return 0;
  if (keyframes.length === 1 || frame <= keyframes[0].frame) {
    return getKeyframeChannelValue(keyframes[0], channel);
  }
  const last = keyframes[keyframes.length - 1];
  if (frame >= last.frame) {
    return getKeyframeChannelValue(last, channel);
  }
  for (let i = 0; i < keyframes.length - 1; i++) {
    const k0 = keyframes[i];
    const k1 = keyframes[i + 1];
    if (frame >= k0.frame && frame <= k1.frame) {
      const span = k1.frame - k0.frame;
      if (span <= 0) return getKeyframeChannelValue(k1, channel);
      const t = applyEasing((frame - k0.frame) / span, easing);
      const v0 = getKeyframeChannelValue(k0, channel);
      const v1 = getKeyframeChannelValue(k1, channel);
      return v0 + (v1 - v0) * t;
    }
  }
  return getKeyframeChannelValue(keyframes[0], channel);
}

export default function GraphEditor({
  selectedObject,
  currentFrame,
  totalFrames,
  isMobile,
  onScrubFrame,
  onUpdateKeyframes,
  onUpdateChannelEasing,
}: GraphEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 640, height: 150 });
  const [visibleGroups, setVisibleGroups] = useState<Record<'pos' | 'rot' | 'scale', boolean>>({
    pos: true,
    rot: false,
    scale: false,
  });
  const [hiddenChannels, setHiddenChannels] = useState<Set<CurveChannelKey>>(new Set());
  const [activeChannel, setActiveChannel] = useState<CurveChannelKey>('positionY');
  const [selectedKfFrame, setSelectedKfFrame] = useState<number | null>(null);
  const [fitVersion, setFitVersion] = useState(0);

  const dragRef = useRef<{
    type: 'node' | 'handle-out' | 'handle-in' | 'scrub';
    channel: CurveChannelKey;
    kfIndex: number;
    origFrame: number;
    origValue: number;
    baseKeyframes: Keyframe[];
    latestKeyframes: Keyframe[];
    pointerId: number;
  } | null>(null);

  // Track SVG container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 20 && rect.height > 20) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visibleChannels = useMemo(
    () =>
      CHANNELS.filter(
        (c) => visibleGroups[c.group] && !hiddenChannels.has(c.key)
      ),
    [visibleGroups, hiddenChannels]
  );

  // Ensure active channel is visible when switching groups
  useEffect(() => {
    if (
      visibleChannels.length > 0 &&
      !visibleChannels.some((c) => c.key === activeChannel)
    ) {
      setActiveChannel(visibleChannels[0].key);
    }
  }, [visibleChannels, activeChannel]);

  const keyframes = selectedObject?.keyframes ?? [];

  // Auto-compute Y value bounds across visible channels
  const [lockedBounds, setLockedBounds] = useState<{ min: number; max: number } | null>(null);

  const autoBounds = useMemo(() => {
    if (!selectedObject || keyframes.length === 0 || visibleChannels.length === 0) {
      return { min: -2, max: 2 };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const ch of visibleChannels) {
      for (const kf of keyframes) {
        const v = getKeyframeChannelValue(kf, ch.key);
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: -2, max: 2 };
    const span = Math.max(1, max - min);
    const pad = span * 0.22;
    return { min: min - pad, max: max + pad };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedObject?.id, keyframes, visibleChannels, fitVersion]);

  const bounds = lockedBounds ?? autoBounds;

  const padLeft = 42;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 18;
  const plotW = Math.max(40, size.width - padLeft - padRight);
  const plotH = Math.max(40, size.height - padTop - padBottom);

  const frameToX = (f: number) => padLeft + (f / Math.max(1, totalFrames)) * plotW;
  const xToFrame = (x: number) =>
    Math.max(0, Math.min(totalFrames, Math.round(((x - padLeft) / plotW) * totalFrames)));
  const valToY = (v: number) => {
    const ratio = (v - bounds.min) / Math.max(0.0001, bounds.max - bounds.min);
    return padTop + (1 - ratio) * plotH;
  };
  const yToVal = (y: number) => {
    const ratio = 1 - (y - padTop) / plotH;
    return bounds.min + ratio * (bounds.max - bounds.min);
  };

  const toggleGroup = (group: 'pos' | 'rot' | 'scale') => {
    setVisibleGroups((prev) => {
      const next = { ...prev, [group]: !prev[group] };
      if (!next.pos && !next.rot && !next.scale) {
        next[group] = true; // Keep at least one group visible
      }
      return next;
    });
    setLockedBounds(null);
  };

  const toggleChannel = (key: CurveChannelKey) => {
    setHiddenChannels((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setActiveChannel(key);
    setLockedBounds(null);
  };

  const activeChannelEasing: EasingType = selectedObject
    ? getChannelEasing(selectedObject, activeChannel)
    : 'easeInOut';

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!selectedObject) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const frame = xToFrame(x);
    dragRef.current = {
      type: 'scrub',
      channel: activeChannel,
      kfIndex: -1,
      origFrame: frame,
      origValue: 0,
      baseKeyframes: keyframes,
      latestKeyframes: keyframes,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    onScrubFrame(frame);
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<SVGCircleElement>,
    channel: CurveChannelKey,
    kfIndex: number,
    kf: Keyframe
  ) => {
    e.stopPropagation();
    if (!selectedObject) return;
    const svg = containerRef.current?.querySelector('svg');
    if (svg) svg.setPointerCapture(e.pointerId);
    setActiveChannel(channel);
    setSelectedKfFrame(kf.frame);
    setLockedBounds(bounds);
    onScrubFrame(kf.frame);

    dragRef.current = {
      type: 'node',
      channel,
      kfIndex,
      origFrame: kf.frame,
      origValue: getKeyframeChannelValue(kf, channel),
      baseKeyframes: keyframes.map((k) => ({
        frame: k.frame,
        position: [...k.position] as [number, number, number],
        rotation: [...k.rotation] as [number, number, number],
        scale: [...k.scale] as [number, number, number],
      })),
      latestKeyframes: keyframes,
      pointerId: e.pointerId,
    };
  };

  const handleHandlePointerDown = (
    e: React.PointerEvent<SVGCircleElement>,
    type: 'handle-in' | 'handle-out',
    channel: CurveChannelKey,
    kfIndex: number
  ) => {
    e.stopPropagation();
    if (!selectedObject) return;
    const svg = containerRef.current?.querySelector('svg');
    if (svg) svg.setPointerCapture(e.pointerId);
    setActiveChannel(channel);
    dragRef.current = {
      type,
      channel,
      kfIndex,
      origFrame: keyframes[kfIndex]?.frame ?? 0,
      origValue: 0,
      baseKeyframes: keyframes,
      latestKeyframes: keyframes,
      pointerId: e.pointerId,
    };
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || !selectedObject) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (drag.type === 'scrub') {
      onScrubFrame(xToFrame(x));
      return;
    }

    if (drag.type === 'node') {
      const nextFrame = xToFrame(x);
      const nextVal = Number(yToVal(y).toFixed(2));
      const updated = drag.baseKeyframes.map((k, idx) => {
        if (idx !== drag.kfIndex) return k;
        const withVal = setKeyframeChannelValue(k, drag.channel, nextVal);
        return { ...withVal, frame: nextFrame };
      });
      updated.sort((a, b) => a.frame - b.frame);
      drag.latestKeyframes = updated;
      setSelectedKfFrame(nextFrame);
      onUpdateKeyframes(selectedObject.id, updated, false);
      onScrubFrame(nextFrame);
      return;
    }

    // Dragging an easing handle cycles easing presets intuitively by slope ratio
    if (drag.type === 'handle-out' || drag.type === 'handle-in') {
      const kf = drag.baseKeyframes[drag.kfIndex];
      const nextKf =
        drag.type === 'handle-out'
          ? drag.baseKeyframes[drag.kfIndex + 1]
          : drag.baseKeyframes[drag.kfIndex - 1];
      if (!kf || !nextKf) return;
      const dx = Math.abs(frameToX(nextKf.frame) - frameToX(kf.frame));
      const rel = Math.max(0, Math.min(1, Math.abs(x - frameToX(kf.frame)) / Math.max(10, dx)));
      let preset: EasingType = 'linear';
      if (rel < 0.22) preset = 'linear';
      else if (rel < 0.42) preset = drag.type === 'handle-out' ? 'easeIn' : 'easeOut';
      else if (rel < 0.65) preset = 'easeInOut';
      else preset = drag.type === 'handle-out' ? 'easeOut' : 'easeIn';
      if (preset !== getChannelEasing(selectedObject, drag.channel)) {
        onUpdateChannelEasing(selectedObject.id, drag.channel, preset);
      }
    }
  };

  const handleSvgPointerUp = () => {
    const drag = dragRef.current;
    if (!drag || !selectedObject) return;
    if (drag.type === 'node') {
      onUpdateKeyframes(selectedObject.id, drag.latestKeyframes, true);
    }
    dragRef.current = null;
    setLockedBounds(null);
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const val = bounds.min + t * (bounds.max - bounds.min);
    return { val, y: valToY(val) };
  });
  const xTicks = isMobile ? [0, 60, 120, 180, 240] : [0, 24, 48, 72, 96, 120, 144, 168, 192, 216, 240];

  const handleRadius = isMobile ? 7.5 : 5;
  const hitRadius = isMobile ? 16 : 10;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#121419] select-none">
      {/* Graph Toolbar: Group toggles + Channel chips + Per-Channel Easing */}
      <div className="shrink-0 px-2.5 py-1.5 border-b border-[#222631] bg-[#16181e] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { id: 'pos', label: 'Pos' },
            { id: 'rot', label: 'Rot' },
            { id: 'scale', label: 'Scale' },
          ] as const).map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => toggleGroup(g.id)}
              className={`px-2 text-[11px] font-medium rounded border transition-colors ${
                isMobile ? 'min-h-[30px]' : 'py-0.5'
              } ${
                visibleGroups[g.id]
                  ? 'bg-[#262b38] border-amber-500/50 text-amber-300'
                  : 'bg-[#111318] border-[#262a34] text-slate-500 hover:text-slate-300'
              }`}
            >
              {g.label}
            </button>
          ))}

          <span className="h-3.5 w-px bg-[#282c36] mx-0.5" aria-hidden="true" />

          {CHANNELS.filter((c) => visibleGroups[c.group]).map((ch) => {
            const hidden = hiddenChannels.has(ch.key);
            const isActive = activeChannel === ch.key && !hidden;
            return (
              <button
                key={ch.key}
                type="button"
                onClick={() => toggleChannel(ch.key)}
                className={`px-1.5 text-[10px] font-mono rounded border transition-colors flex items-center gap-1 ${
                  isMobile ? 'min-h-[30px]' : 'py-0.5'
                } ${
                  hidden
                    ? 'bg-[#111318] border-[#232732] text-slate-600 line-through'
                    : isActive
                    ? 'bg-[#1f2430] border-[#434a5d] text-slate-100'
                    : 'bg-[#14171d] border-[#262a34] text-slate-300 hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: hidden ? '#374151' : ch.color }}
                />
                <span>{ch.label}</span>
              </button>
            );
          })}
        </div>

        {/* Per-channel easing preset + Fit */}
        <div className="flex items-center gap-1.5">
          {selectedObject && (
            <div className="flex items-center gap-0.5 p-0.5 rounded bg-[#111318] border border-[#262a34]">
              {EASING_LIST.map((e) => (
                <button
                  key={e.value}
                  type="button"
                  title={`Set ${activeChannel} interpolation to ${e.label}`}
                  onClick={() =>
                    onUpdateChannelEasing(selectedObject.id, activeChannel, e.value)
                  }
                  className={`px-1.5 text-[10px] font-medium rounded-sm transition-colors ${
                    isMobile ? 'min-h-[26px]' : 'py-0.5'
                  } ${
                    activeChannelEasing === e.value
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {e.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setLockedBounds(null);
              setFitVersion((v) => v + 1);
            }}
            title="Auto-fit curve bounds"
            className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded bg-[#1c2028] border border-[#2a2f3b] text-slate-300 hover:text-white"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>
      </div>

      {/* Curve Canvas */}
      <div ref={containerRef} className="flex-1 relative min-h-[110px] overflow-hidden">
        {!selectedObject || keyframes.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500 px-4 text-center">
            {!selectedObject
              ? 'Select an object to inspect and edit its animation curves.'
              : 'No keyframes yet on this object. Press I or tap Key to create curves.'}
          </div>
        ) : (
          <svg
            width={size.width}
            height={size.height}
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerCancel={handleSvgPointerUp}
            className="w-full h-full block touch-none cursor-crosshair"
          >
            {/* Horizontal grid lines & Y labels */}
            {yTicks.map((tick, i) => (
              <g key={i}>
                <line
                  x1={padLeft}
                  y1={tick.y}
                  x2={size.width - padRight}
                  y2={tick.y}
                  stroke="#1f232d"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={tick.y + 3}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {tick.val.toFixed(1)}
                </text>
              </g>
            ))}

            {/* Vertical grid lines & Frame labels */}
            {xTicks.map((f) => {
              const x = frameToX(f);
              return (
                <g key={f}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={size.height - padBottom}
                    stroke="#1c202a"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={size.height - 5}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {f}
                  </text>
                </g>
              );
            })}

            {/* Curves */}
            {visibleChannels.map((ch) => {
              const easing = getChannelEasing(selectedObject, ch.key);
              const pts: string[] = [];
              const samples = 96;
              for (let s = 0; s <= samples; s++) {
                const f = (s / samples) * totalFrames;
                const v = sampleChannelAtFrame(keyframes, ch.key, easing, f);
                pts.push(`${frameToX(f).toFixed(1)},${valToY(v).toFixed(1)}`);
              }
              const isActive = ch.key === activeChannel;
              return (
                <polyline
                  key={ch.key}
                  fill="none"
                  stroke={ch.color}
                  strokeWidth={isActive ? 2.2 : 1.35}
                  strokeOpacity={isActive ? 1 : 0.65}
                  strokeDasharray={ch.dashed ? '4 3' : undefined}
                  points={pts.join(' ')}
                  className="pointer-events-none"
                />
              );
            })}

            {/* Easing Tangent Handles for active channel on selected keyframe */}
            {selectedKfFrame !== null &&
              (() => {
                const kfIdx = keyframes.findIndex((k) => k.frame === selectedKfFrame);
                if (kfIdx < 0) return null;
                const kf = keyframes[kfIdx];
                const easing = getChannelEasing(selectedObject, activeChannel);
                const x0 = frameToX(kf.frame);
                const y0 = valToY(getKeyframeChannelValue(kf, activeChannel));
                const nextKf = keyframes[kfIdx + 1];
                const prevKf = keyframes[kfIdx - 1];
                const factor =
                  easing === 'linear' ? 0.14 : easing === 'easeInOut' ? 0.36 : easing === 'easeOut' ? 0.5 : 0.22;
                const factorIn =
                  easing === 'linear' ? 0.14 : easing === 'easeInOut' ? 0.36 : easing === 'easeIn' ? 0.5 : 0.22;

                return (
                  <g>
                    {nextKf && (
                      <>
                        {(() => {
                          const hx = x0 + (frameToX(nextKf.frame) - x0) * factor;
                          const hy =
                            easing === 'easeOut'
                              ? valToY(
                                  (getKeyframeChannelValue(kf, activeChannel) +
                                    getKeyframeChannelValue(nextKf, activeChannel)) *
                                    0.5
                                )
                              : y0;
                          return (
                            <g>
                              <line
                                x1={x0}
                                y1={y0}
                                x2={hx}
                                y2={hy}
                                stroke="#fbbf24"
                                strokeWidth={1.25}
                                strokeDasharray="2 2"
                              />
                              <circle
                                cx={hx}
                                cy={hy}
                                r={isMobile ? 6 : 4}
                                fill="#16181e"
                                stroke="#fbbf24"
                                strokeWidth={1.75}
                                className="cursor-ew-resize"
                                onPointerDown={(e) =>
                                  handleHandlePointerDown(e, 'handle-out', activeChannel, kfIdx)
                                }
                              />
                            </g>
                          );
                        })()}
                      </>
                    )}
                    {prevKf && (
                      <>
                        {(() => {
                          const hx = x0 - (x0 - frameToX(prevKf.frame)) * factorIn;
                          const hy =
                            easing === 'easeIn'
                              ? valToY(
                                  (getKeyframeChannelValue(kf, activeChannel) +
                                    getKeyframeChannelValue(prevKf, activeChannel)) *
                                    0.5
                                )
                              : y0;
                          return (
                            <g>
                              <line
                                x1={x0}
                                y1={y0}
                                x2={hx}
                                y2={hy}
                                stroke="#fbbf24"
                                strokeWidth={1.25}
                                strokeDasharray="2 2"
                              />
                              <circle
                                cx={hx}
                                cy={hy}
                                r={isMobile ? 6 : 4}
                                fill="#16181e"
                                stroke="#fbbf24"
                                strokeWidth={1.75}
                                className="cursor-ew-resize"
                                onPointerDown={(e) =>
                                  handleHandlePointerDown(e, 'handle-in', activeChannel, kfIdx)
                                }
                              />
                            </g>
                          );
                        })()}
                      </>
                    )}
                  </g>
                );
              })()}

            {/* Draggable Keyframe Nodes */}
            {visibleChannels.map((ch) =>
              keyframes.map((kf, idx) => {
                const cx = frameToX(kf.frame);
                const cy = valToY(getKeyframeChannelValue(kf, ch.key));
                const isSelected =
                  selectedKfFrame === kf.frame && activeChannel === ch.key;
                return (
                  <g key={`${ch.key}_${idx}`}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={hitRadius}
                      fill="transparent"
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        handleNodePointerDown(e, ch.key, idx, kf)
                      }
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected ? handleRadius + 1.5 : handleRadius}
                      fill={isSelected ? '#fde68a' : ch.color}
                      stroke="#0f1116"
                      strokeWidth={1.5}
                      className="pointer-events-none"
                    />
                  </g>
                );
              })
            )}

            {/* Playhead Needle */}
            <line
              x1={frameToX(currentFrame)}
              y1={padTop - 4}
              x2={frameToX(currentFrame)}
              y2={size.height - padBottom}
              stroke="#fbbf24"
              strokeWidth={1.5}
              className="pointer-events-none"
            />
          </svg>
        )}
      </div>
    </div>
  );
}
