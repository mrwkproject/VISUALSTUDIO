import { describe, expect, it } from 'vitest';
import type { MediaAsset, TimelineClip, VisoProject } from '../types/project';
import { createProject } from './project';
import {
  calculateTimelineSegments,
  detectOverlap,
  getClipAtTime,
  getNextClip,
  moveClip,
  projectDuration,
  splitClip,
  trimClip,
  validateClip,
  validateTimeline,
  addSourceRangeToTimeline,
} from './timeline';

const asset: MediaAsset = {
  id: 'asset-1',
  originalPath: '/source.mp4',
  filename: 'source.mp4',
  duration: 30,
  width: 1920,
  height: 1080,
  fps: 30,
  codec: 'h264',
  audioCodec: 'aac',
  fileSize: 100,
  importedAt: '2026-01-01T00:00:00.000Z',
};

const clip = (
  id: string,
  timelineStart: number,
  sourceIn = 0,
  sourceOut = 5,
): TimelineClip => ({
  id,
  assetId: asset.id,
  sourceIn,
  sourceOut,
  timelineStart,
  duration: sourceOut - sourceIn,
  trackId: 'video-1',
});

const project = (timeline: TimelineClip[]): VisoProject => ({
  ...createProject('Test'),
  assets: [asset],
  timeline,
});

describe('timeline validation', () => {
  it('accepts a valid timeline containing gaps', () => {
    expect(
      validateTimeline([clip('a', 0), clip('b', 10)], project([])),
    ).toEqual({
      valid: true,
      errors: [],
    });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects non-finite clip time %s',
    (value) => {
      expect(validateClip({ ...clip('a', 0), sourceIn: value }).valid).toBe(
        false,
      );
    },
  );

  it('detects same-track overlap', () => {
    const overlap = detectOverlap([clip('a', 0), clip('b', 4)]);
    expect(overlap?.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('maps playhead and next clip across gaps', () => {
    const clips = [clip('a', 2), clip('b', 10)];
    expect(getClipAtTime(clips, 3)?.id).toBe('a');
    expect(getClipAtTime(clips, 8)).toBeUndefined();
    expect(getNextClip(clips, 8)?.id).toBe('b');
  });

  it('calculates authoritative project duration', () => {
    expect(projectDuration([clip('a', 2), clip('b', 10)])).toBe(15);
  });
});

describe('timeline mutations', () => {
  it('adds a scene source range using the original asset', () => {
    const value = project([clip('a', 0)]);
    const scene = addSourceRangeToTimeline(value, asset.id, 12, 18);
    expect(scene).toMatchObject({
      assetId: asset.id,
      sourceIn: 12,
      sourceOut: 18,
      timelineStart: 5,
      duration: 6,
    });
  });
  it('splits without changing the source mapping', () => {
    const original = clip('original', 5, 10, 30);
    const [left, right] = splitClip(project([original]), original.id, 12);
    expect(left).toMatchObject({
      sourceIn: 10,
      sourceOut: 17,
      timelineStart: 5,
      duration: 7,
    });
    expect(right).toMatchObject({
      sourceIn: 17,
      sourceOut: 30,
      timelineStart: 12,
      duration: 13,
    });
  });

  it('rejects a move that overlaps another clip', () => {
    const value = project([clip('a', 0), clip('b', 10)]);
    expect(() => moveClip(value, 'b', 4)).toThrow(/overlap/);
    expect(value.timeline[1].timelineStart).toBe(10);
  });

  it('rejects trim overlap and source ranges beyond media duration', () => {
    const value = project([clip('a', 0), clip('b', 10)]);
    expect(() => trimClip(value, 'a', 0, 12)).toThrow(/overlap/);
    expect(() => trimClip(project([clip('a', 0)]), 'a', 0, 31)).toThrow(
      /source duration/,
    );
  });
});

describe('timeline segments', () => {
  it('detects an initial and internal gap', () => {
    const segments = calculateTimelineSegments(
      project([clip('a', 3), clip('b', 10)]),
    );
    expect(
      segments.map(({ kind, timelineStart, duration }) => ({
        kind,
        timelineStart,
        duration,
      })),
    ).toEqual([
      { kind: 'gap', timelineStart: 0, duration: 3 },
      { kind: 'media', timelineStart: 3, duration: 5 },
      { kind: 'gap', timelineStart: 8, duration: 2 },
      { kind: 'media', timelineStart: 10, duration: 5 },
    ]);
  });
});
