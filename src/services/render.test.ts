import { describe, expect, it } from 'vitest';
import type { MediaAsset, TimelineClip } from '../types/project';
import { createProject } from './project';
import { createRenderPlan } from './render';

const media: MediaAsset = {
  id: 'asset',
  originalPath: '/source.mp4',
  filename: 'source.mp4',
  duration: 20,
  width: 100,
  height: 100,
  fps: 30,
  codec: 'h264',
  audioCodec: null,
  fileSize: 1,
  importedAt: '2026-01-01T00:00:00.000Z',
};
const clip = (id: string, timelineStart: number): TimelineClip => ({
  id,
  assetId: media.id,
  sourceIn: 0,
  sourceOut: 2,
  timelineStart,
  duration: 2,
  trackId: 'video-1',
});
const withTimeline = (timeline: TimelineClip[]) => {
  const project = createProject();
  project.assets = [{ ...media }];
  project.timeline = timeline;
  return project;
};

describe('render plan', () => {
  it('creates media-only segments when no gap exists', () => {
    const plan = createRenderPlan(
      withTimeline([clip('a', 0), clip('b', 2)]),
      '/out',
    );
    expect(plan.duration).toBe(4);
    expect(plan.segments.map(({ kind }) => kind)).toEqual(['media', 'media']);
  });

  it('preserves an internal gap', () => {
    const plan = createRenderPlan(
      withTimeline([clip('a', 0), clip('b', 4)]),
      '/out',
    );
    expect(plan.segments.map(({ kind, duration }) => [kind, duration])).toEqual(
      [
        ['media', 2],
        ['gap', 2],
        ['media', 2],
      ],
    );
    expect(plan.duration).toBe(6);
  });

  it('preserves an initial gap', () => {
    const plan = createRenderPlan(withTimeline([clip('a', 3)]), '/out');
    expect(plan.segments[0]).toMatchObject({ kind: 'gap', duration: 3 });
    expect(plan.duration).toBe(5);
  });

  it('rejects overlap and missing media', () => {
    expect(() =>
      createRenderPlan(withTimeline([clip('a', 0), clip('b', 1)]), '/out'),
    ).toThrow(/overlap/);
    const missing = withTimeline([clip('a', 0)]);
    missing.assets[0].missing = true;
    expect(() => createRenderPlan(missing, '/out')).toThrow(/Missing media/);
  });

  it('always renders original media even when derived proxy metadata exists', () => {
    const project = withTimeline([clip('a', 0)]);
    Object.assign(project.assets[0], {
      proxyPath: '/cache/proxy.mp4',
      previewPath: '/cache/proxy.mp4',
      analysis: { proxyPath: '/cache/proxy.mp4' },
    });

    const plan = createRenderPlan(project, '/out');
    expect(plan.segments[0]).toMatchObject({
      kind: 'media',
      sourcePath: '/source.mp4',
    });
  });
});
