import { useRef } from 'react';
import {
  Download,
  Film,
  FolderOpen,
  Monitor,
  Save,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import type { DeviceMode, DevicePreference } from '../hooks/useDeviceMode';

interface MobileProjectSheetProps {
  open: boolean;
  projectName: string;
  hasSaved: boolean;
  deviceMode: DeviceMode;
  preference: DevicePreference;
  autoRigOnUpload: boolean;
  onClose: () => void;
  onChangeProjectName: (name: string) => void;
  onImportGlb: (file: File) => void;
  onExportJson: () => void;
  onOpenExportRender: () => void;
  onSaveProject: () => void;
  onLoadProject: () => void;
  onToggleAutoRigOnUpload: () => void;
  onChangeDevicePreference: (pref: DevicePreference) => void;
}

export default function MobileProjectSheet({
  open,
  projectName,
  hasSaved,
  deviceMode,
  preference,
  autoRigOnUpload,
  onClose,
  onChangeProjectName,
  onImportGlb,
  onExportJson,
  onOpenExportRender,
  onSaveProject,
  onLoadProject,
  onToggleAutoRigOnUpload,
  onChangeDevicePreference,
}: MobileProjectSheetProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60">
      <div className="flex-1" onClick={onClose} />
      <div className="bg-[#16181e] border-t border-[#2b303c] rounded-t-2xl p-4 pb-6 space-y-4 max-h-[82dvh] overflow-y-auto">
        {/* Grab Handle + Header */}
        <div className="flex flex-col items-center">
          <div className="w-10 h-1 rounded-full bg-[#363c4a] mb-3" />
          <div className="w-full flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-100">
              Project & File Actions
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Project Menu"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-[#232732]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Project Name */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-400">
            Project Name
          </label>
          <input
            type="text"
            value={projectName}
            onChange={(e) => onChangeProjectName(e.target.value)}
            className="w-full min-h-[44px] bg-[#111318] border border-[#2a2e39] focus:border-amber-500/70 rounded-lg px-3 text-sm text-slate-100 outline-none"
          />
        </div>

        {/* Primary Export Render Action */}
        <button
          type="button"
          onClick={() => {
            onOpenExportRender();
            onClose();
          }}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-xl bg-amber-500/15 border border-amber-500/50 text-sm font-semibold text-amber-300 active:scale-[0.98] transition-transform"
        >
          <Film className="w-4 h-4" />
          <span>Export Render (PNG / Video)</span>
        </button>

        {/* Import / Export / Save / Load */}
        <div className="grid grid-cols-2 gap-2.5">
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
                onClose();
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[48px] flex items-center justify-center gap-2 px-3 rounded-xl bg-[#1e222c] border border-[#2e3442] text-sm font-medium text-slate-100 active:scale-[0.98] transition-transform"
          >
            <Upload className="w-4 h-4 text-amber-400" />
            <span>Import GLB</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onExportJson();
              onClose();
            }}
            className="min-h-[48px] flex items-center justify-center gap-2 px-3 rounded-xl bg-[#1e222c] border border-[#2e3442] text-sm font-medium text-slate-100 active:scale-[0.98] transition-transform"
          >
            <Download className="w-4 h-4 text-slate-300" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSaveProject();
              onClose();
            }}
            className="min-h-[48px] flex items-center justify-center gap-2 px-3 rounded-xl bg-[#1e222c] border border-[#2e3442] text-sm font-medium text-emerald-300 active:scale-[0.98] transition-transform"
          >
            <Save className="w-4 h-4" />
            <span>Save Local</span>
          </button>

          <button
            type="button"
            disabled={!hasSaved}
            onClick={() => {
              onLoadProject();
              onClose();
            }}
            className="min-h-[48px] flex items-center justify-center gap-2 px-3 rounded-xl bg-[#1e222c] border border-[#2e3442] text-sm font-medium text-sky-300 disabled:opacity-40 disabled:pointer-events-none active:scale-[0.98] transition-transform"
          >
            <FolderOpen className="w-4 h-4" />
            <span>Load Local</span>
          </button>
        </div>

        {/* Auto-Rig on Upload Toggle */}
        <label className="min-h-[44px] flex items-center justify-between gap-3 px-3 rounded-xl bg-[#111318] border border-[#262a34] cursor-pointer">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-200">
              Auto-Rig on Upload
            </div>
            <div className="text-[11px] text-slate-500">
              Place joint guides automatically for unrigged GLBs
            </div>
          </div>
          <input
            type="checkbox"
            checked={autoRigOnUpload}
            onChange={onToggleAutoRigOnUpload}
            className="w-5 h-5 accent-amber-500 shrink-0"
          />
        </label>

        {/* Device Interface Mode */}
        <div className="pt-2 border-t border-[#252933] space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Workspace Layout</span>
            <span className="font-mono text-slate-300 capitalize">
              Active: {deviceMode}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#111318] border border-[#262a34]">
            <button
              type="button"
              onClick={() => onChangeDevicePreference('auto')}
              className={`min-h-[40px] flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg transition-colors ${
                preference === 'auto'
                  ? 'bg-[#262b38] text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              <span>Auto</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeDevicePreference('mobile')}
              className={`min-h-[40px] flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg transition-colors ${
                preference === 'mobile'
                  ? 'bg-[#262b38] text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Mobile</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeDevicePreference('desktop')}
              className={`min-h-[40px] flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg transition-colors ${
                preference === 'desktop'
                  ? 'bg-[#262b38] text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Desktop</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
