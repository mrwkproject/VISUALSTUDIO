export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
}

export interface MediaAsset {
  id: string;
  originalPath: string;
  filename: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  audioCodec: string | null;
  fileSize: number;
  importedAt: string;
  missing?: boolean;
}

export interface Track {
  id: string;
  name: string;
  kind: 'video' | 'audio';
  locked: boolean;
  muted: boolean;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  sourceIn: number;
  sourceOut: number;
  timelineStart: number;
  duration: number;
  trackId: string;
}

export interface VisoProject {
  version: 1;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: ProjectSettings;
  assets: MediaAsset[];
  tracks: Track[];
  timeline: TimelineClip[];
}

export interface ToolStatus {
  ffmpeg: boolean;
  ffprobe: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
}

export interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  audioCodec: string | null;
  fileSize: number;
}

export interface MediaRenderSegment {
  kind: 'media';
  timelineStart: number;
  duration: number;
  sourcePath: string;
  sourceIn: number;
  hasAudio: boolean;
}

export interface GapRenderSegment {
  kind: 'gap';
  timelineStart: number;
  duration: number;
}

export type RenderSegment = MediaRenderSegment | GapRenderSegment;

export interface RenderPlan {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  segments: RenderSegment[];
}

export type RenderPhase = 'preparing' | 'rendering' | 'finalizing';

export interface RenderProgress {
  phase: RenderPhase;
  progress: number;
  processedSeconds: number;
  totalSeconds: number;
}

export type AnalysisJobType =
  'THUMBNAIL' | 'SCENE_DETECTION' | 'SCENE_THUMBNAILS' | 'WAVEFORM' | 'PROXY';
export type AnalysisJobState =
  'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export interface AnalysisJob {
  id: string;
  assetId: string;
  cacheKey: string;
  jobType: AnalysisJobType;
  state: AnalysisJobState;
  progress: number;
  error: string | null;
}
export interface Scene {
  index: number;
  start: number;
  end: number;
  duration: number;
  thumbnailPath: string | null;
}
export interface WaveformData {
  state: 'ready' | 'not-applicable';
  peaks: number[];
}
export interface AnalysisSnapshot {
  cacheKey: string;
  posterPath: string | null;
  scenes: Scene[];
  waveform: WaveformData | null;
  proxyPath: string | null;
}
export interface AnalysisRequest {
  assetId: string;
  sourcePath: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  hasAudio: boolean;
  forceProxy: boolean;
}
export type ProxyMode = 'AUTO' | 'ORIGINAL' | 'PROXY';
