import { useEffect, useState } from 'react';
import {
  Clapperboard,
  FolderOpen,
  Save,
  FilePlus,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { MediaPanel } from './features/media/MediaPanel';
import { PreviewPanel } from './features/preview/PreviewPanel';
import { Inspector } from './features/timeline/Inspector';
import { Timeline } from './features/timeline/Timeline';
import { ExportDialog } from './features/export/ExportDialog';
import {
  autosave,
  openProject,
  saveProject,
} from './features/project/projectActions';
import { native, isTauri } from './services/native';
import { useEditorStore } from './stores/editorStore';
import type { ToolStatus } from './types/project';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useAnalysisStore } from './stores/analysisStore';
export default function App() {
  useKeyboardShortcuts();
  const proxyMode = useAnalysisStore((state) => state.proxyMode);
  const setProxyMode = useAnalysisStore((state) => state.setProxyMode);
  const initializeAnalysis = useAnalysisStore((state) => state.initialize);
  const project = useEditorStore((s) => s.project),
    newProject = useEditorStore((s) => s.newProject),
    error = useEditorStore((s) => s.error),
    setError = useEditorStore((s) => s.setError),
    update = useEditorStore((s) => s.updateSettings),
    [tools, setTools] = useState<ToolStatus | null>(null),
    [exporting, setExporting] = useState(false);
  useEffect(() => {
    if (isTauri())
      native
        .status()
        .then(setTools)
        .catch((e) => setError(String(e)));
    else setTools({ ffmpeg: false, ffprobe: false, subtitles: false });
    const timer = setInterval(() => autosave().catch(() => {}), 30000);
    return () => clearInterval(timer);
  }, [setError]);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    if (isTauri()) void initializeAnalysis().then((value) => (dispose = value));
    return () => dispose?.();
  }, [initializeAnalysis]);
  const run = (fn: () => Promise<void>) =>
    fn().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  return (
    <main className="grid h-screen grid-rows-[52px_minmax(0,1fr)_230px]">
      <header className="flex items-center gap-3 border-b border-line bg-panel px-4">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-accent">
          <Clapperboard size={17} />
        </div>
        <div className="mr-5">
          <div className="text-sm font-bold tracking-wide">VISO AI STUDIO</div>
          <div className="text-[9px] tracking-[.25em] text-slate-500">
            LOCAL VIDEO WORKSPACE
          </div>
        </div>
        <button
          onClick={newProject}
          className="flex gap-2 rounded px-2 py-1.5 text-xs hover:bg-white/10"
        >
          <FilePlus size={15} />
          New
        </button>
        <button
          onClick={() => run(openProject)}
          className="flex gap-2 rounded px-2 py-1.5 text-xs hover:bg-white/10"
        >
          <FolderOpen size={15} />
          Open
        </button>
        <button
          onClick={() => run(() => saveProject(false))}
          className="flex gap-2 rounded px-2 py-1.5 text-xs hover:bg-white/10"
        >
          <Save size={15} />
          Save
        </button>
        <button
          onClick={() => run(() => saveProject(true))}
          className="rounded px-2 py-1.5 text-xs hover:bg-white/10"
        >
          Save As
        </button>
        <div className="ml-auto flex items-center gap-2">
          <select
            value={proxyMode}
            onChange={(event) =>
              setProxyMode(event.target.value as typeof proxyMode)
            }
            className="rounded border border-line bg-black/30 px-2 py-1.5 text-xs"
            title="Preview media source"
          >
            <option value="AUTO">Proxy: Auto</option>
            <option value="ORIGINAL">Proxy: Original</option>
            <option value="PROXY">Proxy: Proxy</option>
          </select>
          <select
            value={`${project.settings.width}x${project.settings.height}`}
            onChange={(e) => {
              const [w, h] = e.target.value.split('x').map(Number);
              update(w, h);
            }}
            className="rounded border border-line bg-black/30 px-2 py-1.5 text-xs"
          >
            <option value="1080x1920">Vertical 1080×1920</option>
            <option value="1920x1080">Landscape 1920×1080</option>
          </select>
          <div
            title={
              tools?.ffmpeg && tools?.ffprobe
                ? 'FFmpeg and FFprobe available'
                : 'FFmpeg tools unavailable'
            }
            className={`rounded-full px-2 py-1 text-[10px] ${tools?.ffmpeg && tools?.ffprobe ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}
          >
            ● FFmpeg {tools?.ffmpeg && tools?.ffprobe ? 'Ready' : 'Missing'}
          </div>
          <button
            onClick={() => setExporting(true)}
            disabled={!tools?.ffmpeg || project.timeline.length === 0}
            className="flex gap-2 rounded-md bg-accent px-3 py-2 text-xs font-semibold"
          >
            <Upload size={15} />
            Export
          </button>
        </div>
      </header>
      <div className="grid min-h-0 grid-cols-[240px_minmax(0,1fr)_240px]">
        <MediaPanel />
        <PreviewPanel />
        <Inspector />
      </div>
      <Timeline />
      {error && (
        <div className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-red-500/30 bg-red-950 px-4 py-3 text-sm text-red-200 shadow-xl">
          <AlertCircle size={17} />
          <span>{error}</span>
          <button onClick={() => setError(null)} className="ml-4">
            ×
          </button>
        </div>
      )}
      {exporting && <ExportDialog close={() => setExporting(false)} />}
    </main>
  );
}
