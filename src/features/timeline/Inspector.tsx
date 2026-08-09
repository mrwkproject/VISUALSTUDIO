import { useState, useEffect } from 'react';
import { useEditorStore } from '../../stores/editorStore';
import { formatTime } from '../../utils/time';
export function Inspector() {
  const project = useEditorStore((s) => s.project),
    id = useEditorStore((s) => s.selectedClipId),
    trim = useEditorStore((s) => s.trim),
    error = useEditorStore((s) => s.setError),
    clip = project.timeline.find((c) => c.id === id),
    asset = project.assets.find((a) => a.id === clip?.assetId),
    [a, setA] = useState(0),
    [b, setB] = useState(0);
  useEffect(() => {
    setA(clip?.sourceIn || 0);
    setB(clip?.sourceOut || 0);
  }, [clip]);
  if (!clip)
    return (
      <aside className="border-l border-line bg-panel p-4 text-xs text-slate-500">
        <div className="mb-6 font-semibold tracking-widest">INSPECTOR</div>
        Select a timeline clip
      </aside>
    );
  const apply = () => {
    try {
      if (b > (asset?.duration || 0))
        throw new Error('Out point exceeds source duration');
      trim(clip.id, a, b);
    } catch (e) {
      error(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <aside className="border-l border-line bg-panel p-4 text-xs">
      <div className="mb-6 font-semibold tracking-widest text-slate-400">
        INSPECTOR
      </div>
      <div className="mb-4 truncate font-semibold">{asset?.filename}</div>
      <label className="mb-3 block text-slate-400">
        Source In
        <input
          type="number"
          step="0.01"
          min="0"
          value={a}
          onChange={(e) => setA(+e.target.value)}
          className="mt-1 w-full rounded border border-line bg-black/30 p-2 text-white"
        />
      </label>
      <label className="mb-3 block text-slate-400">
        Source Out
        <input
          type="number"
          step="0.01"
          max={asset?.duration}
          value={b}
          onChange={(e) => setB(+e.target.value)}
          className="mt-1 w-full rounded border border-line bg-black/30 p-2 text-white"
        />
      </label>
      <button
        onClick={apply}
        className="w-full rounded bg-white/10 py-2 hover:bg-white/15"
      >
        Apply trim
      </button>
      <div className="mt-5 space-y-2 text-slate-500">
        <div>
          Duration{' '}
          <span className="float-right text-slate-300">
            {formatTime(clip.duration)}
          </span>
        </div>
        <div>
          Timeline{' '}
          <span className="float-right text-slate-300">
            {formatTime(clip.timelineStart)}
          </span>
        </div>
        <div>
          Codec{' '}
          <span className="float-right text-slate-300">{asset?.codec}</span>
        </div>
      </div>
      <div className="mt-8 rounded border border-dashed border-line p-3 text-center text-slate-600">
        AI Assistant · Future
      </div>
    </aside>
  );
}
