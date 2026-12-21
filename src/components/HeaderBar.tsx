import { useRef } from 'react';
import {
  Download,
  Film,
  FolderOpen,
  Redo2,
  Save,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';

interface HeaderBarProps {
  projectName: string;
  canUndo: boolean;
  canRedo: boolean;
  aiDrawerOpen: boolean;
  hasSaved: boolean;
  statusMessage: string | null;
  onChangeProjectName: (name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onImportGlb: (file: File) => void;
  onExportJson: () => void;
  onOpenExportRender: () => void;
  onSaveProject: () => void;
  onLoadProject: () => void;
  onToggleAiDrawer: () => void;
}

export default function HeaderBar({
  projectName,
  canUndo,
  canRedo,
  aiDrawerOpen,
  hasSaved,
  statusMessage,
  onChangeProjectName,
  onUndo,
  onRedo,
  onImportGlb,
  onExportJson,
  onOpenExportRender,
  onSaveProject,
  onLoadProject,
  onToggleAiDrawer,
}: HeaderBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="h-11 shrink-0 bg-[#16181e] border-b border-[#282c36] px-3 flex items-center justify-between gap-4 select-none">
      {/* Zone 1: Brand + Project Name */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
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
          <span className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            Animistia Studios
          </span>
        </div>

        <span className="h-4 w-px bg-[#2b303c] shrink-0" aria-hidden="true" />

        <input
          type="text"
          value={projectName}
          onChange={(e) => onChangeProjectName(e.target.value)}
          aria-label="Project Name"
          className="bg-[#111318] border border-[#2a2e39] focus:border-amber-500/70 rounded px-2.5 py-1 text-xs font-medium text-slate-200 outline-none w-48 lg:w-56 transition-colors"
        />

        {statusMessage && (
          <span className="hidden xl:inline-block text-[11px] text-amber-400/90 font-medium truncate max-w-[200px]">
            {statusMessage}
          </span>
        )}
      </div>

      {/* Zone 2: Edit, Import/Export & Persistence */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center border border-[#2a2e39] rounded bg-[#12141a] p-0.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="flex items-center gap-1 px-2 py-1 text-xs rounded-sm text-slate-300 hover:bg-[#222631] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Undo</span>
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="flex items-center gap-1 px-2 py-1 text-xs rounded-sm text-slate-300 hover:bg-[#222631] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
          >
            <Redo2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Redo</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".glb,.gltf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportGlb(file);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#1c2028] border border-[#2c313d] text-slate-200 hover:bg-[#252a35] hover:border-[#3c4353] transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5 text-amber-400" />
          <span>Import GLB</span>
        </button>

        <button
          type="button"
          onClick={onExportJson}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#1c2028] border border-[#2c313d] text-slate-200 hover:bg-[#252a35] hover:border-[#3c4353] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-slate-400" />
          <span>Export JSON</span>
        </button>

        <button
          type="button"
          onClick={onOpenExportRender}
          title="Export PNG Sequence or Video Render"
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#1c2028] border border-[#2c313d] text-amber-200 hover:bg-[#252a35] hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0"
        >
          <Film className="w-3.5 h-3.5 text-amber-400" />
          <span>Export Render</span>
        </button>

        <div className="flex items-center border border-[#2a2e39] rounded bg-[#12141a] p-0.5">
          <button
            type="button"
            onClick={onSaveProject}
            title="Save Project to Browser Storage"
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-sm text-slate-200 hover:bg-[#222631] transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5 text-emerald-400" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={onLoadProject}
            disabled={!hasSaved}
            title="Load Project from Browser Storage"
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-sm text-slate-200 hover:bg-[#222631] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
            <span>Load</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleAiDrawer}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 ${
            aiDrawerOpen
              ? 'bg-amber-500 text-[#111215] border-amber-400'
              : 'bg-[#1f2430] text-amber-300 border-amber-500/40 hover:bg-[#282e3d]'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>AI Director</span>
        </button>
      </div>
    </header>
  );
}
