import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Film,
  Images,
  Loader2,
  X,
} from 'lucide-react';
import type {
  FpsOption,
  RenderExportConfig,
  RenderExportFormat,
  RenderResolutionPreset,
  SceneObjectData,
} from '../types/studio';

interface ExportRenderModalProps {
  open: boolean;
  projectName: string;
  projectFps: FpsOption;
  totalFrames: number;
  objects: SceneObjectData[];
  isExporting: boolean;
  progress: {
    current: number;
    total: number;
    label: string;
  } | null;
  exportError: string | null;
  exportDoneMessage: string | null;
  onClose: () => void;
  onStartExport: (config: RenderExportConfig) => void;
  onCancelExport: () => void;
}

const FPS_OPTIONS: FpsOption[] = [12, 24, 30, 60];

function detectSupportedVideoMime(): string | null {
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
      // Ignore probe errors
    }
  }
  return null;
}

export default function ExportRenderModal({
  open,
  projectName,
  projectFps,
  totalFrames,
  objects,
  isExporting,
  progress,
  exportError,
  exportDoneMessage,
  onClose,
  onStartExport,
  onCancelExport,
}: ExportRenderModalProps) {
  const cameras = useMemo(
    () => objects.filter((o) => o.kind === 'camera'),
    [objects]
  );

  const detectedVideoMime = useMemo(() => detectSupportedVideoMime(), []);

  const [format, setFormat] = useState<RenderExportFormat>('png-zip');
  const [resolution, setResolution] = useState<RenderResolutionPreset>('720p');
  const [fps, setFps] = useState<FpsOption>(projectFps);
  const [startFrame, setStartFrame] = useState<number>(0);
  const [endFrame, setEndFrame] = useState<number>(totalFrames);
  const [cameraId, setCameraId] = useState<string>('active');

  useEffect(() => {
    if (open) {
      setFps(projectFps);
      setStartFrame(0);
      setEndFrame(totalFrames);
      if (cameraId !== 'active' && !cameras.some((c) => c.id === cameraId)) {
        setCameraId('active');
      }
    }
  }, [open, projectFps, totalFrames, cameras, cameraId]);

  if (!open) return null;

  const clampedStart = Math.max(0, Math.min(totalFrames, Math.round(startFrame)));
  const clampedEnd = Math.max(clampedStart, Math.min(totalFrames, Math.round(endFrame)));
  const frameCount = clampedEnd - clampedStart + 1;
  const durationSec = (frameCount / fps).toFixed(2);
  const resLabel = resolution === '1080p' ? '1920 × 1080' : '1280 × 720';
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  const videoCodecLabel = detectedVideoMime
    ? detectedVideoMime.startsWith('video/mp4')
      ? 'MP4'
      : 'WebM'
    : null;

  const handleSubmit = () => {
    onStartExport({
      format,
      resolution,
      fps,
      startFrame: clampedStart,
      endFrame: clampedEnd,
      cameraId,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export Render"
    >
      <div className="w-full max-w-md bg-[#16181e] border border-[#2d3240] rounded-xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#252933] flex items-center justify-between shrink-0 bg-[#191c24]">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100 leading-tight">
                Export Render
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {projectName}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={isExporting ? onCancelExport : onClose}
            aria-label="Close Export Render"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-[#252a35]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Format */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-300">
              Output Format
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setFormat('png-zip')}
                className={`min-h-[44px] px-2 py-2 rounded-lg border text-xs font-medium flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                  format === 'png-zip'
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Images className="w-3.5 h-3.5" />
                <span>PNG ZIP</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => setFormat('png-seq')}
                className={`min-h-[44px] px-2 py-2 rounded-lg border text-xs font-medium flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                  format === 'png-seq'
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Images className="w-3.5 h-3.5" />
                <span>PNG Files</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => setFormat('video')}
                className={`min-h-[44px] px-2 py-2 rounded-lg border text-xs font-medium flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-50 ${
                  format === 'video'
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-[#111318] border-[#282c36] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                <span>{videoCodecLabel ? `Video (${videoCodecLabel})` : 'Video'}</span>
              </button>
            </div>
            {format === 'video' && !detectedVideoMime && (
              <div className="flex items-start gap-2 p-2 rounded-lg bg-[#1d1912] border border-amber-500/40 text-[11px] text-amber-200">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  MediaRecorder video encoding is unavailable on this browser. Export will automatically fall back to a PNG Sequence ZIP.
                </span>
              </div>
            )}
            {format === 'png-seq' && (
              <p className="text-[11px] text-slate-400">
                Downloads individual numbered PNG frames sequentially. Your browser may prompt to allow multiple downloads.
              </p>
            )}
          </div>

          {/* Resolution & FPS */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-300">
                Resolution
              </label>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#111318] border border-[#282c36]">
                {(['720p', '1080p'] as RenderResolutionPreset[]).map((res) => (
                  <button
                    key={res}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setResolution(res)}
                    className={`min-h-[38px] text-xs font-mono font-medium rounded transition-colors disabled:opacity-50 ${
                      resolution === res
                        ? 'bg-[#2a2f3d] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-300">
                Frame Rate
              </label>
              <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-lg bg-[#111318] border border-[#282c36]">
                {FPS_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setFps(opt)}
                    className={`min-h-[38px] text-[11px] font-mono font-medium rounded transition-colors disabled:opacity-50 ${
                      fps === opt
                        ? 'bg-[#2a2f3d] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Frame Range */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-300">Frame Range</span>
              <span className="font-mono text-slate-400">
                {frameCount} frames · {durationSec}s · {resLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between bg-[#111318] border border-[#282c36] focus-within:border-amber-500/70 rounded-lg px-2.5 min-h-[42px] gap-2">
                <span className="text-[11px] text-slate-400">Start</span>
                <input
                  type="number"
                  min={0}
                  max={totalFrames}
                  disabled={isExporting}
                  value={startFrame}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val)) setStartFrame(Math.max(0, Math.min(totalFrames, val)));
                  }}
                  className="w-16 bg-transparent text-right font-mono text-xs text-slate-100 outline-none"
                />
              </label>
              <label className="flex items-center justify-between bg-[#111318] border border-[#282c36] focus-within:border-amber-500/70 rounded-lg px-2.5 min-h-[42px] gap-2">
                <span className="text-[11px] text-slate-400">End</span>
                <input
                  type="number"
                  min={0}
                  max={totalFrames}
                  disabled={isExporting}
                  value={endFrame}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val)) setEndFrame(Math.max(0, Math.min(totalFrames, val)));
                  }}
                  className="w-16 bg-transparent text-right font-mono text-xs text-slate-100 outline-none"
                />
              </label>
            </div>
          </div>

          {/* Camera Selector */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <Camera className="w-3.5 h-3.5 text-sky-400" />
              <span>Render Camera</span>
            </label>
            <select
              disabled={isExporting}
              value={cameraId}
              onChange={(e) => setCameraId(e.target.value)}
              className="w-full min-h-[42px] bg-[#111318] border border-[#282c36] focus:border-amber-500/70 rounded-lg px-3 text-xs text-slate-100 outline-none disabled:opacity-50"
            >
              <option value="active">Active Viewport Camera</option>
              {cameras.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.name} ({cam.camera?.fov ?? 45}° FOV)
                </option>
              ))}
            </select>
          </div>

          {/* Progress Bar */}
          {isExporting && progress && (
            <div className="p-3 rounded-lg bg-[#111318] border border-[#282c36] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-amber-300 font-medium truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">{progress.label}</span>
                </span>
                <span className="font-mono text-slate-300 shrink-0 ml-2">
                  {pct}%
                </span>
              </div>
              <div className="w-full h-2 bg-[#232732] rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-100"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
                <span>
                  Frame {progress.current} / {progress.total}
                </span>
                <span>Deterministic step</span>
              </div>
            </div>
          )}

          {/* Error / Done Feedback */}
          {exportError && !isExporting && (
            <div className="p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{exportError}</span>
            </div>
          )}

          {exportDoneMessage && !isExporting && !exportError && (
            <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 flex items-start gap-2">
              <Check className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>{exportDoneMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[#252933] bg-[#191c24] flex items-center justify-end gap-2 shrink-0">
          {isExporting ? (
            <button
              type="button"
              onClick={onCancelExport}
              className="min-h-[42px] px-4 rounded-lg bg-rose-500/20 border border-rose-500/50 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 transition-colors"
            >
              Cancel Render
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-lg bg-[#20242e] border border-[#2d3240] text-xs font-medium text-slate-300 hover:text-white hover:bg-[#292e3b] transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="min-h-[42px] px-5 rounded-lg bg-amber-500 text-[#111215] text-xs font-semibold hover:bg-amber-400 transition-colors flex items-center gap-1.5"
              >
                <Film className="w-3.5 h-3.5" />
                <span>Start Render</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
