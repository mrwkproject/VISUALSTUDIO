import { open } from '@tauri-apps/plugin-dialog';
import { FileVideo, Plus, AlertTriangle } from 'lucide-react';
import { native } from '../../services/native';
import { useEditorStore } from '../../stores/editorStore';
import type { MediaAsset } from '../../types/project';
import { createId } from '../../utils/id';
import { formatTime } from '../../utils/time';
export function MediaPanel() {
  const assets = useEditorStore((s) => s.project.assets),
    selected = useEditorStore((s) => s.selectedAssetId),
    select = useEditorStore((s) => s.selectAsset),
    add = useEditorStore((s) => s.addAsset),
    timeline = useEditorStore((s) => s.addToTimeline),
    error = useEditorStore((s) => s.setError);
  async function importMedia() {
    try {
      const paths = await open({
        multiple: true,
        directory: false,
        filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm'] }],
      });
      if (!paths) return;
      for (const path of Array.isArray(paths) ? paths : [paths]) {
        const m = await native.probe(path);
        const asset: MediaAsset = {
          id: createId(),
          originalPath: path,
          filename: path.split(/[\\/]/).pop() || path,
          ...m,
          importedAt: new Date().toISOString(),
        };
        add(asset);
        select(asset.id);
      }
    } catch (e) {
      error(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <aside className="flex min-w-0 flex-col border-r border-line bg-panel">
      <div className="flex h-11 items-center justify-between border-b border-line px-3">
        <span className="text-xs font-semibold tracking-widest text-slate-400">
          MEDIA
        </span>
        <button
          onClick={importMedia}
          title="Import media"
          className="rounded p-1.5 hover:bg-white/10"
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="flex-1 space-y-1 overflow-auto p-2">
        {assets.length === 0 && (
          <div className="p-5 text-center text-xs text-slate-500">
            Import MP4, MOV, MKV, or WebM
          </div>
        )}
        {assets.map((a) => (
          <button
            key={a.id}
            onClick={() => select(a.id)}
            onDoubleClick={() => timeline(a.id)}
            className={`flex w-full gap-2 rounded-md p-2 text-left ${selected === a.id ? 'bg-accent/20 ring-1 ring-accent/50' : 'hover:bg-white/5'}`}
          >
            <div className="grid h-10 w-14 place-items-center rounded bg-black/40">
              {a.missing ? (
                <AlertTriangle size={18} className="text-amber-400" />
              ) : (
                <FileVideo size={18} className="text-violet-400" />
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">{a.filename}</div>
              <div className="mt-1 text-[10px] text-slate-500">
                {a.width}×{a.height} · {formatTime(a.duration)}
              </div>
              {a.missing && (
                <div className="text-[10px] text-amber-400">Missing Media</div>
              )}
            </div>
          </button>
        ))}
      </div>
      {selected && (
        <button
          onClick={() => timeline(selected)}
          className="m-2 rounded-md bg-accent py-2 text-xs font-semibold hover:bg-violet-500"
        >
          Add to timeline
        </button>
      )}
    </aside>
  );
}
