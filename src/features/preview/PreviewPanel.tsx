import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PLAYBACK_TOGGLE_EVENT } from '../../hooks/useKeyboardShortcuts';
import { native } from '../../services/native';
import { getClipAtTime, TIME_EPSILON } from '../../services/timeline';
import { useEditorStore } from '../../stores/editorStore';
import { formatTime } from '../../utils/time';
import { useAnalysisStore } from '../../stores/analysisStore';
import { selectPreviewPath } from '../../services/analysis';

const SEEK_TOLERANCE = 0.04;

export function PreviewPanel() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const syncingRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const project = useEditorStore((state) => state.project);
  const assetId = useEditorStore((state) => state.selectedAssetId);
  const clipId = useEditorStore((state) => state.selectedClipId);
  const playhead = useEditorStore((state) => state.playhead);
  const setPlayhead = useEditorStore((state) => state.setPlayhead);
  const sourcePreviewTime = useEditorStore((state) => state.sourcePreviewTime);
  const snapshots = useAnalysisStore((state) => state.snapshots);
  const proxyMode = useAnalysisStore((state) => state.proxyMode);
  const activeCaption = project.captions?.cues.find(
    (cue) => playhead >= cue.timelineStart && playhead < cue.timelineEnd,
  );
  const captionStyle = project.captions?.styles.find(
    (style) => style.id === activeCaption?.styleId,
  );

  const timelineMode = clipId !== null;
  const clipAtPlayhead = timelineMode
    ? getClipAtTime(project.timeline, playhead)
    : undefined;
  const asset = project.assets.find(
    ({ id }) =>
      id === (clipAtPlayhead?.assetId ?? (!timelineMode ? assetId : null)),
  );
  const sourceTime = clipAtPlayhead
    ? clipAtPlayhead.sourceIn + (playhead - clipAtPlayhead.timelineStart)
    : 0;
  const playbackPath = asset
    ? selectPreviewPath(
        asset.originalPath,
        snapshots[asset.id]?.proxyPath,
        proxyMode,
      )
    : '';

  const togglePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || !clipAtPlayhead) return;
    if (video.paused) void video.play();
    else video.pause();
  }, [clipAtPlayhead]);

  useEffect(() => {
    window.addEventListener(PLAYBACK_TOGGLE_EVENT, togglePlayback);
    return () =>
      window.removeEventListener(PLAYBACK_TOGGLE_EVENT, togglePlayback);
  }, [togglePlayback]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !clipAtPlayhead) return;
    if (Math.abs(video.currentTime - sourceTime) > SEEK_TOLERANCE) {
      syncingRef.current = true;
      video.currentTime = sourceTime;
    }
  }, [clipAtPlayhead, playhead, sourceTime]);

  useEffect(() => {
    if (!clipAtPlayhead) {
      videoRef.current?.pause();
      setPlaying(false);
    }
  }, [clipAtPlayhead]);

  useEffect(() => {
    if (!timelineMode && videoRef.current) {
      videoRef.current.currentTime = sourcePreviewTime;
    }
  }, [sourcePreviewTime, timelineMode]);

  const seek = (delta: number) => setPlayhead(playhead + delta);

  return (
    <section className="flex min-w-0 flex-col bg-[#080a0e]">
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4">
        {asset && !asset.missing && clipAtPlayhead ? (
          <video
            ref={videoRef}
            key={asset.id}
            src={native.previewUrl(playbackPath)}
            className="max-h-full max-w-full rounded bg-black shadow-2xl"
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = sourceTime;
            }}
            onSeeked={() => {
              syncingRef.current = false;
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => {
              if (syncingRef.current || !clipAtPlayhead) return;
              const source = event.currentTarget.currentTime;
              if (source >= clipAtPlayhead.sourceOut - TIME_EPSILON) {
                event.currentTarget.pause();
                event.currentTarget.currentTime = clipAtPlayhead.sourceOut;
                setPlayhead(
                  clipAtPlayhead.timelineStart + clipAtPlayhead.duration,
                );
                return;
              }
              setPlayhead(
                clipAtPlayhead.timelineStart +
                  (source - clipAtPlayhead.sourceIn),
              );
            }}
          />
        ) : asset && !asset.missing && !timelineMode ? (
          <video
            ref={videoRef}
            key={asset.id}
            src={native.previewUrl(playbackPath)}
            controls
            className="max-h-full max-w-full rounded bg-black shadow-2xl"
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = sourcePreviewTime;
            }}
          />
        ) : (
          <div className="grid h-full w-full place-items-center bg-black text-sm text-slate-600">
            {timelineMode
              ? 'Timeline gap'
              : asset?.missing
                ? 'Source media is missing'
                : 'Select media or a timeline clip to preview'}
          </div>
        )}
        {timelineMode && activeCaption && (
          <div
            className={`pointer-events-none absolute left-[10%] right-[10%] flex justify-center text-center ${captionStyle?.position === 'top' ? 'top-[10%]' : captionStyle?.position === 'middle' ? 'top-1/2 -translate-y-1/2' : 'bottom-[12%]'}`}
          >
            <span
              className="max-w-full rounded px-2 py-1"
              style={{
                color: captionStyle?.textColor ?? '#FFFFFF',
                backgroundColor: captionStyle?.backgroundColor ?? 'transparent',
                fontFamily: captionStyle?.fontFamily ?? 'Arial',
                fontSize: `${Math.max(16, (captionStyle?.fontSize ?? 44) * 0.55)}px`,
                fontWeight: captionStyle?.fontWeight ?? 600,
                WebkitTextStroke: `${captionStyle?.outlineWidth ?? 2}px ${captionStyle?.outlineColor ?? '#000000'}`,
                paintOrder: 'stroke fill',
              }}
            >
              {activeCaption.text}
            </span>
          </div>
        )}
      </div>
      <div className="flex h-12 items-center justify-center gap-4 border-t border-line bg-panel">
        <button onClick={() => seek(-5)} title="Back 5 seconds">
          <RotateCcw size={17} />
        </button>
        <button
          onClick={togglePlayback}
          disabled={!clipAtPlayhead}
          className="grid h-8 w-8 place-items-center rounded-full bg-white text-black"
        >
          {playing ? (
            <Pause size={16} />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </button>
        <button onClick={() => seek(5)} title="Forward 5 seconds">
          <RotateCw size={17} />
        </button>
        <span className="w-28 text-xs tabular-nums text-slate-400">
          {formatTime(playhead)} / {formatTime(clipAtPlayhead?.duration ?? 0)}
        </span>
      </div>
    </section>
  );
}
