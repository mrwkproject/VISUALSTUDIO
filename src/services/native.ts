import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  ProbeResult,
  RenderPlan,
  RenderProgress,
  ToolStatus,
  AnalysisJob,
  AnalysisRequest,
  AnalysisSnapshot,
  TranscriptionBackendStatus,
  TranscriptionRequest,
} from '../types/project';

export const isTauri = () => '__TAURI_INTERNALS__' in window;

export const native = {
  status: (): Promise<ToolStatus> => invoke('detect_tools'),
  probe: (path: string): Promise<ProbeResult> =>
    invoke('probe_media', { path }),
  exists: (path: string): Promise<boolean> => invoke('path_exists', { path }),
  authorizeMedia: (path: string): Promise<void> =>
    invoke('authorize_media', { path }),
  readProject: (path: string): Promise<string> =>
    invoke('read_project', { path }),
  writeProjectAtomic: (path: string, contents: string): Promise<void> =>
    invoke('write_project_atomic', { path, contents }),
  render: (plan: RenderPlan): Promise<void> =>
    invoke('render_timeline', { plan }),
  cancel: (): Promise<void> => invoke('cancel_render'),
  onRenderProgress: (
    callback: (progress: RenderProgress) => void,
  ): Promise<UnlistenFn> =>
    listen<RenderProgress>('render-progress', ({ payload }) =>
      callback(payload),
    ),
  previewUrl: (path: string) => (isTauri() ? convertFileSrc(path) : path),
  enqueueAnalysis: (request: AnalysisRequest): Promise<AnalysisJob[]> =>
    invoke('enqueue_analysis', { request }),
  enqueueProxy: (request: AnalysisRequest): Promise<AnalysisJob> =>
    invoke('enqueue_proxy', { request }),
  cancelAnalysisJob: (jobId: string): Promise<void> =>
    invoke('cancel_analysis_job', { jobId }),
  analysisSnapshot: (sourcePath: string): Promise<AnalysisSnapshot> =>
    invoke('analysis_snapshot', { sourcePath }),
  clearAnalysisCache: (sourcePath: string): Promise<void> =>
    invoke('clear_analysis_cache', { sourcePath }),
  onAnalysisJob: (callback: (job: AnalysisJob) => void): Promise<UnlistenFn> =>
    listen<AnalysisJob>('analysis-job', ({ payload }) => callback(payload)),
  enqueueTranscription: (request: TranscriptionRequest): Promise<AnalysisJob> =>
    invoke('enqueue_transcription', { request }),
  transcriptionStatus: (): Promise<TranscriptionBackendStatus> =>
    invoke('transcription_status'),
  importTranscriptionModel: (
    modelId: string,
    sourceDirectory: string,
  ): Promise<void> =>
    invoke('import_transcription_model', { modelId, sourceDirectory }),
  writeSubtitleAtomic: (path: string, contents: string): Promise<void> =>
    invoke('write_subtitle_atomic', { path, contents }),
};
