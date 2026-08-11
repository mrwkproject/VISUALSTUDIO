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

export interface CaptionWord {
  text: string;
  start: number;
  end: number;
}
export interface SubtitleCue {
  id: string;
  sourceAssetId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
  text: string;
  words?: CaptionWord[];
  styleId: string;
}
export interface CaptionStyle {
  id: string;
  name: 'Clean' | 'Bold' | 'Karaoke';
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  alignment: 'left' | 'center' | 'right';
  position: 'top' | 'middle' | 'bottom';
  textColor: string;
  outlineColor: string;
  outlineWidth: number;
  backgroundColor: string | null;
  bottomMargin: number;
}
export interface CaptionProjectData {
  cues: SubtitleCue[];
  styles: CaptionStyle[];
  activeStyleId: string;
  transcriptEdits: Record<string, Record<string, string>>;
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
  captions?: CaptionProjectData;
}

export interface ToolStatus {
  ffmpeg: boolean;
  ffprobe: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
  subtitles: boolean;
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
  subtitleAss?: string | null;
}

export type RenderPhase = 'preparing' | 'rendering' | 'finalizing';

export interface RenderProgress {
  phase: RenderPhase;
  progress: number;
  processedSeconds: number;
  totalSeconds: number;
}

export type AnalysisJobType =
  | 'THUMBNAIL'
  | 'SCENE_DETECTION'
  | 'SCENE_THUMBNAILS'
  | 'WAVEFORM'
  | 'PROXY'
  | 'TRANSCRIPTION';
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
  phase?: string | null;
  processedSeconds?: number | null;
  totalSeconds?: number | null;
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
  transcript?: TranscriptResult | null;
}

export interface TranscriptWord {
  index: number;
  segmentIndex: number;
  start: number;
  end: number;
  text: string;
  probability: number | null;
}
export interface TranscriptSegment {
  index: number;
  start: number;
  end: number;
  text: string;
}
export interface TranscriptResult {
  runId: string;
  language: string;
  duration: number;
  engine: string;
  engineVersion: string;
  model: string;
  segments: TranscriptSegment[];
  words: TranscriptWord[];
}
export interface TranscriptionConfig {
  model: 'tiny' | 'base' | 'small' | 'medium';
  language: 'auto' | 'en' | 'id';
  device: 'auto' | 'cpu';
  wordTimestamps: true;
  vad: boolean;
}
export interface TranscriptionRequest {
  assetId: string;
  sourcePath: string;
  duration: number;
  hasAudio: boolean;
  config: TranscriptionConfig;
}
export interface TranscriptionBackendStatus {
  available: boolean;
  pythonPath: string | null;
  modelsDirectory: string;
  models: Array<{
    id: TranscriptionConfig['model'];
    state: 'not-installed' | 'installed' | 'invalid';
    path: string | null;
  }>;
  message: string | null;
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
