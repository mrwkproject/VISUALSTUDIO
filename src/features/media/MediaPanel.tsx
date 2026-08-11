import { open } from '@tauri-apps/plugin-dialog';
import {
  AlertTriangle,
  FileVideo,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { analysisRequest } from '../../services/analysis';
import { native } from '../../services/native';
import { useAnalysisStore } from '../../stores/analysisStore';
import { useEditorStore } from '../../stores/editorStore';
import type {
  MediaAsset,
  TranscriptionBackendStatus,
  TranscriptionConfig,
} from '../../types/project';
import { createId } from '../../utils/id';
import { formatTime } from '../../utils/time';
import {
  applyTranscriptEdits,
  mapWordsToTimeline,
} from '../../services/subtitles';

export function MediaPanel() {
  const [tab, setTab] = useState<'media' | 'scenes' | 'transcript'>('media');
  const [search, setSearch] = useState('');
  const [backend, setBackend] = useState<TranscriptionBackendStatus | null>(
    null,
  );
  const [config, setConfig] = useState<TranscriptionConfig>({
    model: 'tiny',
    language: 'auto',
    device: 'auto',
    wordTimestamps: true,
    vad: true,
  });
  const assets = useEditorStore((state) => state.project.assets);
  const selected = useEditorStore((state) => state.selectedAssetId);
  const select = useEditorStore((state) => state.selectAsset);
  const add = useEditorStore((state) => state.addAsset);
  const timeline = useEditorStore((state) => state.addToTimeline);
  const addRange = useEditorStore((state) => state.addRangeToTimeline);
  const setSourceTime = useEditorStore((state) => state.setSourcePreviewTime);
  const setError = useEditorStore((state) => state.setError);
  const snapshots = useAnalysisStore((state) => state.snapshots);
  const jobs = useAnalysisStore((state) => state.jobs);
  const refresh = useAnalysisStore((state) => state.refresh);
  const snapshot = selected ? snapshots[selected] : undefined;
  const project = useEditorStore((state) => state.project);
  const replaceCaptions = useEditorStore((state) => state.replaceCaptions);
  const editTranscript = useEditorStore((state) => state.editTranscript);
  const edits = selected
    ? (project.captions?.transcriptEdits[selected] ?? {})
    : {};
  const selectedAsset = assets.find((asset) => asset.id === selected);
  const transcriptionJob = Object.values(jobs).find(
    (job) =>
      job.assetId === selected &&
      job.jobType === 'TRANSCRIPTION' &&
      ['queued', 'running'].includes(job.state),
  );

  useEffect(() => {
    if (tab === 'transcript')
      void native
        .transcriptionStatus()
        .then(setBackend)
        .catch((error) => setError(String(error)));
  }, [setError, tab]);

  async function importMedia() {
    try {
      const paths = await open({
        multiple: true,
        directory: false,
        filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm'] }],
      });
      if (!paths) return;
      for (const path of Array.isArray(paths) ? paths : [paths]) {
        const metadata = await native.probe(path);
        const candidate: MediaAsset = {
          id: createId(),
          originalPath: path,
          filename: path.split(/[\\/]/).pop() || path,
          ...metadata,
          importedAt: new Date().toISOString(),
        };
        const effectiveId = add(candidate);
        select(effectiveId);
        const effectiveAsset = useEditorStore
          .getState()
          .project.assets.find(({ id }) => id === effectiveId);
        if (effectiveAsset) {
          await native.enqueueAnalysis(analysisRequest(effectiveAsset));
          await refresh(effectiveId);
        }
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  }

  async function importModel() {
    try {
      const directory = await open({ directory: true, multiple: false });
      if (!directory || Array.isArray(directory)) return;
      await native.importTranscriptionModel(config.model, directory);
      setBackend(await native.transcriptionStatus());
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <aside className="flex min-w-0 flex-col border-r border-line bg-panel">
      <div className="flex h-11 items-center border-b border-line px-2">
        {(['media', 'scenes', 'transcript'] as const).map((value) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={`rounded px-2 py-1 text-[10px] font-semibold tracking-widest ${tab === value ? 'bg-white/10 text-white' : 'text-slate-500'}`}
          >
            {value.toUpperCase()}
          </button>
        ))}
        <button
          onClick={importMedia}
          title="Import media"
          className="ml-auto rounded p-1.5 hover:bg-white/10"
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="flex-1 space-y-1 overflow-auto p-2">
        {tab === 'media' &&
          assets.map((asset) => {
            const analysis = snapshots[asset.id];
            const activeJobs = Object.values(jobs).filter(
              (job) =>
                job.assetId === asset.id &&
                ['queued', 'running'].includes(job.state),
            );
            return (
              <button
                key={asset.id}
                onClick={() => select(asset.id)}
                onDoubleClick={() => timeline(asset.id)}
                className={`flex w-full gap-2 rounded-md p-2 text-left ${selected === asset.id ? 'bg-accent/20 ring-1 ring-accent/50' : 'hover:bg-white/5'}`}
              >
                <div className="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded bg-black/40">
                  {analysis?.posterPath ? (
                    <img
                      src={native.previewUrl(analysis.posterPath)}
                      className="h-full w-full object-cover"
                    />
                  ) : asset.missing ? (
                    <AlertTriangle size={18} className="text-amber-400" />
                  ) : (
                    <FileVideo size={18} className="text-violet-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium">
                    {asset.filename}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {asset.width}×{asset.height} · {formatTime(asset.duration)}
                  </div>
                  <div className="mt-1 flex gap-1 text-[9px] text-violet-300">
                    {analysis?.scenes.length ? (
                      <span>{analysis.scenes.length} scenes</span>
                    ) : null}
                    {analysis?.proxyPath ? <span>· proxy</span> : null}
                    {activeJobs.length ? <span>· analyzing</span> : null}
                  </div>
                </div>
              </button>
            );
          })}
        {tab === 'scenes' &&
          (snapshot?.scenes.length ? (
            snapshot.scenes.map((scene) => (
              <button
                key={scene.index}
                onClick={() => {
                  setSourceTime(scene.start);
                  if (selected) select(selected);
                }}
                onDoubleClick={() =>
                  selected && addRange(selected, scene.start, scene.end)
                }
                className="w-full overflow-hidden rounded border border-line bg-black/20 text-left hover:border-accent"
              >
                {scene.thumbnailPath ? (
                  <img
                    src={native.previewUrl(scene.thumbnailPath)}
                    className="h-20 w-full object-cover"
                  />
                ) : (
                  <div className="h-20 bg-black" />
                )}
                <div className="p-2 text-[10px]">
                  Scene {scene.index + 1} · {formatTime(scene.start)}–
                  {formatTime(scene.end)}
                </div>
              </button>
            ))
          ) : (
            <div className="p-5 text-center text-xs text-slate-500">
              Select analyzed media to view scenes
            </div>
          ))}
        {tab === 'transcript' && (
          <div className="space-y-3">
            {!selectedAsset ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Select media to view its transcript
              </div>
            ) : (
              <>
                <div className="rounded border border-line bg-black/20 p-2 text-[10px] text-slate-400">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={config.model}
                      onChange={(event) =>
                        setConfig({
                          ...config,
                          model: event.target
                            .value as TranscriptionConfig['model'],
                        })
                      }
                      className="rounded bg-black/40 p-1"
                    >
                      <option>tiny</option>
                      <option>base</option>
                      <option>small</option>
                      <option>medium</option>
                    </select>
                    <select
                      value={config.language}
                      onChange={(event) =>
                        setConfig({
                          ...config,
                          language: event.target
                            .value as TranscriptionConfig['language'],
                        })
                      }
                      className="rounded bg-black/40 p-1"
                    >
                      <option value="auto">Auto language</option>
                      <option value="id">Indonesian</option>
                      <option value="en">English</option>
                    </select>
                  </div>
                  <div className="mt-2 break-all">
                    Model:{' '}
                    {backend?.models.find((model) => model.id === config.model)
                      ?.state ?? 'checking'}
                  </div>
                  <div className="mt-1 break-all text-slate-600">
                    Storage: {backend?.modelsDirectory}
                  </div>
                  {backend?.models.find((model) => model.id === config.model)
                    ?.state !== 'installed' && (
                    <button
                      onClick={() => void importModel()}
                      className="mt-2 w-full rounded bg-white/10 py-1"
                    >
                      Import local model directory…
                    </button>
                  )}
                  {!backend?.available && (
                    <div className="mt-1 text-amber-300">
                      {backend?.message}
                    </div>
                  )}
                  <button
                    disabled={
                      Boolean(transcriptionJob) || !selectedAsset.audioCodec
                    }
                    onClick={() =>
                      void native
                        .enqueueTranscription({
                          assetId: selectedAsset.id,
                          sourcePath: selectedAsset.originalPath,
                          duration: selectedAsset.duration,
                          hasAudio: Boolean(selectedAsset.audioCodec),
                          config,
                        })
                        .catch((error) => setError(String(error)))
                    }
                    className="mt-2 w-full rounded bg-accent py-2 font-semibold disabled:opacity-40"
                  >
                    {!selectedAsset.audioCodec
                      ? 'No audio · not applicable'
                      : transcriptionJob
                        ? `${transcriptionJob.phase ?? 'Transcribing'} ${Math.round(transcriptionJob.progress * 100)}%`
                        : snapshot?.transcript
                          ? 'Retranscribe'
                          : 'Transcribe locally'}
                  </button>
                  {transcriptionJob && (
                    <button
                      onClick={() =>
                        void native.cancelAnalysisJob(transcriptionJob.id)
                      }
                      className="mt-1 w-full rounded bg-white/10 py-1"
                    >
                      Cancel
                    </button>
                  )}
                </div>
                {snapshot?.transcript && (
                  <>
                    <label className="flex items-center gap-2 rounded border border-line px-2">
                      <Search size={12} />
                      <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search transcript"
                        className="min-w-0 flex-1 bg-transparent py-2 text-xs outline-none"
                      />
                    </label>
                    <button
                      onClick={() =>
                        replaceCaptions([
                          ...(project.captions?.cues.filter(
                            (cue) => cue.sourceAssetId !== selectedAsset.id,
                          ) ?? []),
                          ...mapWordsToTimeline(
                            selectedAsset.id,
                            project.timeline,
                            applyTranscriptEdits(
                              snapshot.transcript!.words,
                              snapshot.transcript!.segments,
                              edits,
                            ),
                            project.captions?.activeStyleId ?? 'clean',
                          ),
                        ])
                      }
                      className="w-full rounded bg-white/10 py-2 text-xs"
                    >
                      Generate timeline captions
                    </button>
                    {snapshot.transcript.segments
                      .filter((segment) =>
                        (edits[String(segment.index)] ?? segment.text)
                          .toLocaleLowerCase()
                          .includes(search.trim().toLocaleLowerCase()),
                      )
                      .map((segment) => (
                        <div
                          key={segment.index}
                          className="rounded border border-line bg-black/20 p-2"
                        >
                          <button
                            onClick={() => setSourceTime(segment.start)}
                            className="text-[10px] text-violet-300"
                          >
                            {formatTime(segment.start)}
                          </button>
                          <textarea
                            value={edits[String(segment.index)] ?? segment.text}
                            onChange={(event) =>
                              editTranscript(
                                selectedAsset.id,
                                segment.index,
                                event.target.value,
                              )
                            }
                            className="mt-1 w-full resize-none bg-transparent text-xs outline-none"
                          />
                          <button
                            onClick={() =>
                              editTranscript(
                                selectedAsset.id,
                                segment.index,
                                null,
                              )
                            }
                            title="Restore recognized text"
                            className="text-slate-500"
                          >
                            <RotateCcw size={11} />
                          </button>
                        </div>
                      ))}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {selected && tab === 'media' && (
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
