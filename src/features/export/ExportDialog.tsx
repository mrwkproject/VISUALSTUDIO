import { save } from '@tauri-apps/plugin-dialog';
import { useEffect, useState } from 'react';
import { native } from '../../services/native';
import { createRenderPlan } from '../../services/render';
import { useEditorStore } from '../../stores/editorStore';
import type { RenderProgress } from '../../types/project';
import { formatTime } from '../../utils/time';

type ExportStatus =
  | 'idle'
  | 'preparing'
  | 'rendering'
  | 'cancelling'
  | 'cancelled'
  | 'success'
  | 'error';

const phaseLabel = (phase: RenderProgress['phase']) =>
  phase[0].toUpperCase() + phase.slice(1);

export function ExportDialog({ close }: { close: () => void }) {
  const project = useEditorStore((state) => state.project);
  const [status, setStatus] = useState<ExportStatus>('idle');
  const [detail, setDetail] = useState('');
  const [progress, setProgress] = useState<RenderProgress | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void native
      .onRenderProgress((nextProgress) => {
        setProgress(nextProgress);
        if (nextProgress.phase === 'rendering') setStatus('rendering');
      })
      .then((dispose) => {
        unlisten = dispose;
      });
    return () => unlisten?.();
  }, []);

  async function start() {
    try {
      const path = await save({
        defaultPath: `${project.name}.mp4`,
        filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
      });
      if (!path) return;
      setStatus('preparing');
      setDetail('Preparing render plan…');
      setProgress(null);
      await native.render(createRenderPlan(project, path));
      setStatus('success');
      setDetail(`Exported to ${path}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.toLowerCase().includes('cancel')) {
        setStatus('cancelled');
        setDetail('Export cancelled');
      } else {
        setStatus('error');
        setDetail(message);
      }
    }
  }

  async function cancel() {
    setStatus('cancelling');
    setDetail('Cancelling…');
    try {
      await native.cancel();
      setStatus('cancelled');
      setDetail('Export cancelled');
    } catch (error) {
      setStatus('error');
      setDetail(error instanceof Error ? error.message : String(error));
    }
  }

  const percent = Math.round((progress?.progress ?? 0) * 100);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <div className="w-[480px] rounded-xl border border-line bg-panel p-6 shadow-2xl">
        <h2 className="text-lg font-semibold">Export MP4</h2>
        <p className="mt-2 text-sm text-slate-400">
          H.264 · AAC · {project.settings.width}×{project.settings.height} ·{' '}
          {project.settings.fps} fps
        </p>
        <div className="my-5 rounded bg-black/30 p-3 text-xs text-slate-300">
          {status === 'idle' ? 'Ready to render the video track.' : detail}
          {(status === 'preparing' ||
            status === 'rendering' ||
            status === 'cancelling') && (
            <div className="mt-4">
              <div className="mb-1 flex justify-between">
                <span>
                  {progress ? phaseLabel(progress.phase) : 'Preparing'}
                </span>
                <span>{percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-white/10">
                <div
                  className="h-full bg-accent transition-[width]"
                  style={{ width: `${percent}%` }}
                />
              </div>
              {progress && (
                <div className="mt-2 text-slate-500">
                  {formatTime(progress.processedSeconds)} /{' '}
                  {formatTime(progress.totalSeconds)}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button
            onClick={
              status === 'rendering' || status === 'preparing' ? cancel : close
            }
            disabled={status === 'cancelling'}
            className="rounded px-4 py-2 text-sm hover:bg-white/10"
          >
            {status === 'rendering' || status === 'preparing'
              ? 'Cancel'
              : status === 'cancelling'
                ? 'Cancelling…'
                : 'Close'}
          </button>
          <button
            onClick={start}
            disabled={
              status === 'rendering' ||
              status === 'preparing' ||
              status === 'cancelling'
            }
            className="rounded bg-accent px-4 py-2 text-sm font-semibold"
          >
            {status === 'success' ? 'Export again' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
