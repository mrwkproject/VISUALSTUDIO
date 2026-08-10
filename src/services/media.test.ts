import { describe, expect, it } from 'vitest';
import type { MediaAsset } from '../types/project';
import { resolveAssetIdentity } from './media';

const asset = (id: string, originalPath: string): MediaAsset => ({
  id,
  originalPath,
  filename: 'video.mp4',
  duration: 1,
  width: 1920,
  height: 1080,
  fps: 30,
  codec: 'h264',
  audioCodec: null,
  fileSize: 10,
  importedAt: '2026-01-01T00:00:00.000Z',
});

describe('asset identity', () => {
  it('returns the existing ID for a duplicate source path', () => {
    const existing = asset('asset-a', '/video.mp4');
    const result = resolveAssetIdentity(
      [existing],
      asset('asset-b', '/video.mp4'),
    );
    expect(result).toMatchObject({ effectiveAssetId: 'asset-a', added: false });
    expect(result.assets).toEqual([existing]);
  });

  it('adds a new source and returns its ID', () => {
    const result = resolveAssetIdentity([], asset('asset-a', '/video.mp4'));
    expect(result).toMatchObject({ effectiveAssetId: 'asset-a', added: true });
  });
});
