import { useState } from 'react';
import {
  Camera,
  Check,
  Clapperboard,
  Copy,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  Timer,
  Wand2,
  X,
} from 'lucide-react';
import type {
  DirectorResponse,
  DirectorSceneDirective,
  SceneObjectData,
} from '../types/studio';

interface AIDirectorDrawerProps {
  open: boolean;
  projectName: string;
  fps: number;
  totalFrames: number;
  currentFrame: number;
  objects: SceneObjectData[];
  selectedObject: SceneObjectData | null;
  variant?: 'desktop' | 'mobile';
  onClose: () => void;
  onApplyDirective: (directive: DirectorSceneDirective) => void;
}

const EXAMPLE_PROMPTS = [
  'Create a dramatic moody lighting setup and animate the cube bouncing across the floor',
  'Stage a clean Pixar-style turntable reveal with warm key light and cool rim fill',
  'Generate production shot notes for a sweeping low-angle orbital camera pass',
];

export default function AIDirectorDrawer({
  open,
  projectName,
  fps,
  totalFrames,
  currentFrame,
  objects,
  selectedObject,
  variant = 'desktop',
  onClose,
  onApplyDirective,
}: AIDirectorDrawerProps) {
  const isMobile = variant === 'mobile';
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'direction' | 'shot-notes'>('direction');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DirectorResponse | null>(null);
  const [applied, setApplied] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleSubmit = async (customPrompt?: string) => {
    const text = (customPrompt ?? prompt).trim();
    if (!text || loading) return;

    setLoading(true);
    setError(null);
    setApplied(false);

    try {
      const response = await fetch('/api/director', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: text,
          mode,
          sceneContext: {
            projectName,
            fps,
            totalFrames,
            currentFrame: Math.round(currentFrame),
            selectedObjectName: selectedObject?.name ?? null,
            objects: objects.map((o) => ({
              name: o.name,
              type: o.kind,
              position: o.position,
              rotationDeg: o.rotation,
              scale: o.scale,
              keyframeCount: o.keyframes.length,
            })),
          },
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Failed to consult AI Director.');
        return;
      }

      setResult(data as DirectorResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Network error reaching AI Director.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyNotes = async () => {
    if (!result) return;
    const text = [
      `${result.title}`,
      `${result.vision}`,
      '',
      `Shot Sheet: Framing ${result.shotSheet.framing} | Lens ${result.shotSheet.lensMm} | Move ${result.shotSheet.cameraMove} | Mood ${result.shotSheet.mood} | Frames ${result.shotSheet.frameRange}`,
      `Team Cue: ${result.shotSheet.teamCue}`,
      '',
      'Camera Notes:',
      ...result.cameraNotes.map((n) => `- ${n}`),
      '',
      'Lighting Notes:',
      ...result.lightingNotes.map((n) => `- ${n}`),
      '',
      'Timing Notes:',
      ...result.timingNotes.map((n) => `- ${n}`),
    ].join('\n');
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <aside
      className={`${
        isMobile
          ? 'w-full flex-1 bg-[#16181e] flex flex-col min-h-0'
          : 'w-[340px] shrink-0 bg-[#16181e] border-l border-[#282c36] flex flex-col min-h-0'
      }`}
    >
      {/* Drawer Header */}
      {!isMobile && (
        <div className="px-3 py-2.5 border-b border-[#252933] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-semibold text-slate-100">
              AI Director Assistant
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close AI Director"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-[#242934] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="px-3 pt-3">
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#111318] border border-[#262a34]">
          <button
            type="button"
            onClick={() => setMode('direction')}
            className={`py-1.5 text-xs font-medium rounded-sm transition-colors ${
              mode === 'direction'
                ? 'bg-[#252a36] text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Scene Direction
          </button>
          <button
            type="button"
            onClick={() => setMode('shot-notes')}
            className={`py-1.5 text-xs font-medium rounded-sm transition-colors ${
              mode === 'shot-notes'
                ? 'bg-[#252a36] text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Team Shot Notes
          </button>
        </div>
      </div>

      {/* Prompt Form */}
      <div className="p-3 border-b border-[#252933] space-y-2.5">
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder="Describe a lighting mood, camera move, or animation beat..."
          className="w-full bg-[#111318] border border-[#282c36] focus:border-amber-500/70 rounded p-2.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none resize-none"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Target: {selectedObject ? selectedObject.name : 'Full Scene'}
          </span>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={loading || !prompt.trim()}
            className={`flex items-center gap-1.5 px-3 text-xs font-semibold rounded bg-amber-500 text-[#111215] hover:bg-amber-400 disabled:opacity-40 disabled:pointer-events-none transition-colors ${
              isMobile ? 'min-h-[42px] px-4 rounded-lg' : 'py-1.5'
            }`}
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>{loading ? 'Directing...' : 'Direct Scene'}</span>
          </button>
        </div>

        {/* Starter Prompts */}
        <div className="space-y-1 pt-1">
          <div className="text-[10px] font-medium text-slate-500">Quick Prompts</div>
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setPrompt(ex);
                handleSubmit(ex);
              }}
              className="w-full text-left text-[11px] text-slate-300 hover:text-amber-200 bg-[#12141a] hover:bg-[#1d212b] border border-[#242832] rounded px-2 py-1.5 transition-colors line-clamp-2"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      {/* Results Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {error && (
          <div className="p-2.5 rounded bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
            {error}
          </div>
        )}

        {!result && !loading && !error && (
          <div className="py-8 text-center space-y-1.5">
            <Clapperboard className="w-6 h-6 text-slate-600 mx-auto" />
            <div className="text-xs font-medium text-slate-400">
              Ready for Direction
            </div>
            <p className="text-[11px] text-slate-500 px-3">
              Ask for camera framing, lighting setups, animation timing, or team shot sheets.
            </p>
          </div>
        )}

        {result && (
          <div className="space-y-3">
            {/* Title & Vision */}
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-300">
                {result.title}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{result.vision}</p>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2">
              {result.sceneDirective && (
                <button
                  type="button"
                  onClick={() => {
                    if (result.sceneDirective) {
                      onApplyDirective(result.sceneDirective);
                      setApplied(true);
                    }
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-xs font-semibold rounded border transition-colors ${
                    applied
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                      : 'bg-amber-500 text-[#111215] border-amber-400 hover:bg-amber-400'
                  }`}
                >
                  {applied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Applied to Scene</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Apply to Scene</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyNotes}
                className="flex items-center justify-center gap-1 py-1.5 px-2.5 text-xs font-medium rounded bg-[#1d212b] border border-[#2d3240] text-slate-200 hover:bg-[#252a36] transition-colors"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {/* Shot Sheet */}
            <div className="p-2.5 rounded bg-[#111318] border border-[#252933] space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">
                Production Shot Sheet
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                <div className="text-slate-500">Framing</div>
                <div className="text-slate-200 text-right">{result.shotSheet.framing}</div>
                <div className="text-slate-500">Lens</div>
                <div className="text-slate-200 font-mono text-right">
                  {result.shotSheet.lensMm}
                </div>
                <div className="text-slate-500">Camera Move</div>
                <div className="text-slate-200 text-right">
                  {result.shotSheet.cameraMove}
                </div>
                <div className="text-slate-500">Frames</div>
                <div className="text-slate-200 font-mono text-right">
                  {result.shotSheet.frameRange}
                </div>
              </div>
              <div className="pt-1 border-t border-[#1e222b] text-[11px] text-slate-300">
                <span className="text-slate-500">Team Cue: </span>
                {result.shotSheet.teamCue}
              </div>
            </div>

            {/* Camera Notes */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
                <Camera className="w-3.5 h-3.5" />
                <span>Camera Direction</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
                {result.cameraNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>

            {/* Lighting Notes */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <Lightbulb className="w-3.5 h-3.5" />
                <span>Lighting Setup</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
                {result.lightingNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>

            {/* Timing Notes */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Timer className="w-3.5 h-3.5" />
                <span>Timing & Easing</span>
              </div>
              <ul className="space-y-1 text-[11px] text-slate-300 list-disc pl-4">
                {result.timingNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
