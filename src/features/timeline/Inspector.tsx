import { useState, useEffect } from 'react';
import { useEditorStore } from '../../stores/editorStore';
import { formatTime } from '../../utils/time';
import { useAnalysisStore } from '../../stores/analysisStore';
import { analysisRequest } from '../../services/analysis';
import { native } from '../../services/native';
export function Inspector() {
  const project = useEditorStore((s) => s.project),
    id = useEditorStore((s) => s.selectedClipId),
    selectedAssetId = useEditorStore((s) => s.selectedAssetId),
    trim = useEditorStore((s) => s.trim),
    error = useEditorStore((s) => s.setError),
    clip = project.timeline.find((c) => c.id === id),
    asset = project.assets.find((a) => a.id === clip?.assetId),
    [a, setA] = useState(0),
    [b, setB] = useState(0);
  const captionId = useEditorStore((state) => state.selectedCaptionId);
  const updateCaption = useEditorStore((state) => state.updateCaption);
  const deleteCaption = useEditorStore((state) => state.deleteCaption);
  const splitCaption = useEditorStore((state) => state.splitCaption);
  const mergeCaptionNext = useEditorStore((state) => state.mergeCaptionNext);
  const caption = project.captions?.cues.find((cue) => cue.id === captionId);
  const snapshots = useAnalysisStore((state) => state.snapshots);
  const jobs = useAnalysisStore((state) => state.jobs);
  const refresh = useAnalysisStore((state) => state.refresh);
  const selectedAsset = project.assets.find(
    (item) => item.id === selectedAssetId,
  );
  useEffect(() => {
    setA(clip?.sourceIn || 0);
    setB(clip?.sourceOut || 0);
  }, [clip]);
  if (caption) {
    return (
      <aside className="overflow-auto border-l border-line bg-panel p-4 text-xs">
        <div className="mb-6 font-semibold tracking-widest text-slate-400">
          CAPTION INSPECTOR
        </div>
        <label className="mb-3 block text-slate-400">
          Text
          <textarea
            value={caption.text}
            onChange={(event) =>
              updateCaption(caption.id, { text: event.target.value })
            }
            className="mt-1 min-h-20 w-full rounded border border-line bg-black/30 p-2 text-white"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-slate-400">
            Start
            <input
              type="number"
              step="0.01"
              value={caption.timelineStart}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (value >= 0 && value < caption.timelineEnd)
                  updateCaption(caption.id, { timelineStart: value });
              }}
              className="mt-1 w-full rounded bg-black/30 p-2 text-white"
            />
          </label>
          <label className="text-slate-400">
            End
            <input
              type="number"
              step="0.01"
              value={caption.timelineEnd}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (value > caption.timelineStart)
                  updateCaption(caption.id, { timelineEnd: value });
              }}
              className="mt-1 w-full rounded bg-black/30 p-2 text-white"
            />
          </label>
        </div>
        <label className="mt-3 block text-slate-400">
          Style
          <select
            value={caption.styleId}
            onChange={(event) =>
              updateCaption(caption.id, { styleId: event.target.value })
            }
            className="mt-1 w-full rounded bg-black/30 p-2 text-white"
          >
            {project.captions?.styles.map((style) => (
              <option key={style.id} value={style.id}>
                {style.name}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={() =>
              splitCaption(
                caption.id,
                (caption.timelineStart + caption.timelineEnd) / 2,
              )
            }
            className="rounded bg-white/10 py-2"
          >
            Split
          </button>
          <button
            onClick={() => mergeCaptionNext(caption.id)}
            className="rounded bg-white/10 py-2"
          >
            Merge next
          </button>
        </div>
        <button
          onClick={() => deleteCaption(caption.id)}
          className="mt-5 w-full rounded bg-red-950 py-2 text-red-300"
        >
          Delete caption
        </button>
        <div className="mt-3 text-slate-500">
          Caption edits are stored in the Version 1 project and participate in
          undo/redo.
        </div>
      </aside>
    );
  }
  if (!clip && selectedAsset) {
    const analysis = snapshots[selectedAsset.id];
    const assetJobs = Object.values(jobs).filter(
      (job) => job.assetId === selectedAsset.id,
    );
    const proxyJob = assetJobs.find(
      (job) =>
        job.jobType === 'PROXY' && ['queued', 'running'].includes(job.state),
    );
    const transcriptJob = assetJobs.find(
      (job) =>
        job.jobType === 'TRANSCRIPTION' &&
        ['queued', 'running'].includes(job.state),
    );
    const failedJob = [...assetJobs]
      .reverse()
      .find((job) => job.state === 'failed');
    return (
      <aside className="overflow-auto border-l border-line bg-panel p-4 text-xs">
        <div className="mb-6 font-semibold tracking-widest text-slate-400">
          INSPECTOR
        </div>
        <div className="mb-4 truncate font-semibold">
          {selectedAsset.filename}
        </div>
        <div className="space-y-2 text-slate-500">
          <div>
            Dimensions{' '}
            <span className="float-right text-slate-300">
              {selectedAsset.width}×{selectedAsset.height}
            </span>
          </div>
          <div>
            Codec{' '}
            <span className="float-right text-slate-300">
              {selectedAsset.codec}
            </span>
          </div>
          <div>
            FPS{' '}
            <span className="float-right text-slate-300">
              {selectedAsset.fps.toFixed(2)}
            </span>
          </div>
          <div>
            Scenes{' '}
            <span className="float-right text-slate-300">
              {analysis?.scenes.length ?? 'pending'}
            </span>
          </div>
          <div>
            Waveform{' '}
            <span className="float-right text-slate-300">
              {analysis?.waveform?.state ?? 'pending'}
            </span>
          </div>
          <div>
            Proxy{' '}
            <span className="float-right text-slate-300">
              {analysis?.proxyPath ? 'ready' : (proxyJob?.state ?? 'none')}
            </span>
          </div>
          <div>
            Transcript{' '}
            <span className="float-right text-slate-300">
              {analysis?.transcript
                ? 'ready'
                : (transcriptJob?.state ?? 'not generated')}
            </span>
          </div>
          {analysis?.transcript && (
            <>
              <div>
                Language{' '}
                <span className="float-right text-slate-300">
                  {analysis.transcript.language}
                </span>
              </div>
              <div>
                Model{' '}
                <span className="float-right text-slate-300">
                  {analysis.transcript.model}
                </span>
              </div>
              <div>
                Words{' '}
                <span className="float-right text-slate-300">
                  {analysis.transcript.words.length}
                </span>
              </div>
            </>
          )}
        </div>
        <button
          onClick={() =>
            void native.enqueueProxy(analysisRequest(selectedAsset, true))
          }
          disabled={Boolean(proxyJob)}
          className="mt-5 w-full rounded bg-accent py-2 font-semibold"
        >
          {proxyJob
            ? `Proxy ${Math.round(proxyJob.progress * 100)}%`
            : 'Create Proxy'}
        </button>
        {proxyJob && (
          <button
            onClick={() => void native.cancelAnalysisJob(proxyJob.id)}
            className="mt-2 w-full rounded bg-white/10 py-2"
          >
            Cancel Proxy
          </button>
        )}
        <button
          onClick={async () => {
            await native.clearAnalysisCache(selectedAsset.originalPath);
            await native.enqueueAnalysis(analysisRequest(selectedAsset));
            await refresh(selectedAsset.id);
          }}
          className="mt-2 w-full rounded bg-white/10 py-2"
        >
          Reanalyze Media
        </button>
        {failedJob && (
          <div className="mt-3 rounded border border-red-500/30 bg-red-950/40 p-2 text-red-300">
            {failedJob.jobType.replaceAll('_', ' ')} failed: {failedJob.error}
          </div>
        )}
      </aside>
    );
  }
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
