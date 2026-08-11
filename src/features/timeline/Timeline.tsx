import { useRef } from 'react';
import { Scissors, Trash2, ZoomIn, ZoomOut, Undo2, Redo2 } from 'lucide-react';
import { useEditorStore } from '../../stores/editorStore';
import { getClipAtTime } from '../../services/timeline';
import { formatTime } from '../../utils/time';
import { useAnalysisStore } from '../../stores/analysisStore';
import { sliceWaveform } from '../../services/analysis';
import { WaveformCanvas } from './WaveformCanvas';
export function Timeline() {
  const box = useRef<HTMLDivElement>(null),
    project = useEditorStore((s) => s.project),
    selected = useEditorStore((s) => s.selectedClipId),
    select = useEditorStore((s) => s.selectClip),
    playhead = useEditorStore((s) => s.playhead),
    seek = useEditorStore((s) => s.setPlayhead),
    zoom = useEditorStore((s) => s.zoom),
    setZoom = useEditorStore((s) => s.setZoom),
    move = useEditorStore((s) => s.move),
    split = useEditorStore((s) => s.split),
    remove = useEditorStore((s) => s.remove),
    undo = useEditorStore((s) => s.undo),
    redo = useEditorStore((s) => s.redo),
    past = useEditorStore((s) => s.past),
    future = useEditorStore((s) => s.future),
    error = useEditorStore((s) => s.setError);
  const selectedCaption = useEditorStore((s) => s.selectedCaptionId);
  const selectCaption = useEditorStore((s) => s.selectCaption);
  const captions = project.captions?.cues ?? [];
  const snapshots = useAnalysisStore((state) => state.snapshots);
  const width = Math.max(
    1200,
    Math.max(...project.timeline.map((c) => c.timelineStart + c.duration), 30) *
      zoom +
      160,
  );
  const click = (e: React.MouseEvent) => {
    if (box.current) {
      const time =
        (e.clientX -
          box.current.getBoundingClientRect().left +
          box.current.scrollLeft -
          70) /
        zoom;
      seek(time);
      select(getClipAtTime(project.timeline, time)?.id ?? 'timeline-gap');
    }
  };
  const selectedClip = project.timeline.find((c) => c.id === selected);
  return (
    <section className="flex min-h-0 flex-col border-t border-line bg-[#0e1117]">
      <div className="flex h-10 items-center gap-2 border-b border-line px-3">
        <span className="mr-auto text-xs font-semibold tracking-widest text-slate-400">
          TIMELINE
        </span>
        <span className="text-xs tabular-nums text-slate-400">
          {formatTime(playhead)}
        </span>
        <button onClick={undo} disabled={!past.length}>
          <Undo2 size={15} />
        </button>
        <button onClick={redo} disabled={!future.length}>
          <Redo2 size={15} />
        </button>
        <button
          onClick={() => {
            try {
              if (selected) split(selected, playhead);
            } catch (e) {
              error(e instanceof Error ? e.message : String(e));
            }
          }}
          disabled={!selectedClip}
          title="Split at playhead"
        >
          <Scissors size={15} />
        </button>
        <button
          onClick={() => selected && remove(selected)}
          disabled={!selectedClip}
        >
          <Trash2 size={15} />
        </button>
        <button onClick={() => setZoom(zoom - 4)}>
          <ZoomOut size={15} />
        </button>
        <button onClick={() => setZoom(zoom + 4)}>
          <ZoomIn size={15} />
        </button>
      </div>
      <div
        ref={box}
        onClick={click}
        className="relative flex-1 overflow-auto"
        style={{ minHeight: 210 }}
      >
        <div className="relative h-full" style={{ width }}>
          <div className="absolute left-[70px] top-0 h-7 right-0 border-b border-line bg-panel">
            {Array.from({ length: Math.ceil(width / (zoom * 5)) }, (_, i) => (
              <div
                key={i}
                className="absolute border-l border-slate-600 pl-1 text-[9px] text-slate-500"
                style={{ left: i * zoom * 5 }}
              >
                {i * 5}s
              </div>
            ))}
          </div>
          <div className="absolute left-0 top-7 bottom-0 w-[70px] border-r border-line bg-panel p-3 text-xs font-bold">
            V1
          </div>
          <div className="absolute left-[70px] right-0 top-11 h-16 bg-white/[.02]">
            {project.timeline.map((c) => {
              const a = project.assets.find((x) => x.id === c.assetId);
              const waveform = a ? snapshots[a.id]?.waveform : undefined;
              const peaks =
                a && waveform?.state === 'ready'
                  ? sliceWaveform(
                      waveform.peaks,
                      a.duration,
                      c.sourceIn,
                      c.sourceOut,
                    )
                  : [];
              return (
                <button
                  key={c.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', c.id);
                  }}
                  onDragEnd={(e) => {
                    if (box.current)
                      move(
                        c.id,
                        Math.max(
                          0,
                          (e.clientX -
                            box.current.getBoundingClientRect().left +
                            box.current.scrollLeft -
                            70) /
                            zoom,
                        ),
                      );
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    select(c.id);
                    if (box.current) {
                      seek(
                        (e.clientX -
                          box.current.getBoundingClientRect().left +
                          box.current.scrollLeft -
                          70) /
                          zoom,
                      );
                    }
                  }}
                  className={`absolute top-1 h-14 overflow-hidden rounded border px-2 text-left text-[11px] ${selected === c.id ? 'border-violet-300 bg-accent' : 'border-violet-700 bg-violet-900'}`}
                  style={{
                    left: c.timelineStart * zoom,
                    width: Math.max(c.duration * zoom, 20),
                  }}
                >
                  <div className="truncate font-semibold">
                    {a?.filename || 'Missing'}
                  </div>
                  {peaks.length > 0 && <WaveformCanvas peaks={peaks} />}
                  <div className="mt-2 truncate text-[9px] opacity-70">
                    {formatTime(c.sourceIn)} – {formatTime(c.sourceOut)}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="absolute left-0 top-[116px] h-12 w-[70px] border-r border-t border-line bg-panel p-3 text-[10px] font-bold text-amber-300">
            CAPTIONS
          </div>
          <div className="absolute left-[70px] right-0 top-[116px] h-12 border-t border-line bg-amber-950/10">
            {captions.map((cue) => (
              <button
                key={cue.id}
                onClick={(event) => {
                  event.stopPropagation();
                  selectCaption(cue.id);
                  seek(cue.timelineStart);
                }}
                className={`absolute top-1 h-9 overflow-hidden rounded border px-1 text-left text-[9px] ${selectedCaption === cue.id ? 'border-amber-200 bg-amber-600' : 'border-amber-700 bg-amber-900'}`}
                style={{
                  left: cue.timelineStart * zoom,
                  width: Math.max(
                    (cue.timelineEnd - cue.timelineStart) * zoom,
                    18,
                  ),
                }}
              >
                {cue.text}
              </button>
            ))}
          </div>
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-red-400"
            style={{ left: 70 + playhead * zoom }}
          >
            <div className="-ml-1 h-2 w-2 rotate-45 bg-red-400" />
          </div>
        </div>
      </div>
    </section>
  );
}
