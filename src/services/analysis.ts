import type { AnalysisRequest, MediaAsset, ProxyMode } from '../types/project';

export const analysisRequest = (
  asset: MediaAsset,
  forceProxy = false,
): AnalysisRequest => ({
  assetId: asset.id,
  sourcePath: asset.originalPath,
  duration: asset.duration,
  width: asset.width,
  height: asset.height,
  fps: asset.fps,
  codec: asset.codec,
  hasAudio: Boolean(asset.audioCodec),
  forceProxy,
});

export function selectPreviewPath(
  originalPath: string,
  proxyPath: string | null | undefined,
  mode: ProxyMode,
): string {
  if (mode === 'ORIGINAL') return originalPath;
  return proxyPath || originalPath;
}

export function sliceWaveform(
  peaks: number[],
  sourceDuration: number,
  sourceIn: number,
  sourceOut: number,
): number[] {
  if (!peaks.length || sourceDuration <= 0) return [];
  const start = Math.max(
    0,
    Math.floor((sourceIn / sourceDuration) * peaks.length),
  );
  const end = Math.min(
    peaks.length,
    Math.ceil((sourceOut / sourceDuration) * peaks.length),
  );
  return peaks.slice(start, Math.max(start + 1, end));
}
