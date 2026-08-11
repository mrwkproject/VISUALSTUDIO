import { describe, expect, it } from 'vitest';
import { createProject, deserializeProject, serializeProject } from './project';
import { CAPTION_STYLES } from './subtitles';

const validProject = () => {
  const project = createProject('Test');
  project.assets = [
    {
      id: 'asset',
      originalPath: '/source.mp4',
      filename: 'source.mp4',
      duration: 5,
      width: 1920,
      height: 1080,
      fps: 30,
      codec: 'h264',
      audioCodec: null,
      fileSize: 100,
      importedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  project.timeline = [
    {
      id: 'clip',
      assetId: 'asset',
      sourceIn: 0,
      sourceOut: 5,
      timelineStart: 0,
      duration: 5,
      trackId: 'video-1',
    },
  ];
  return project;
};

describe('project format', () => {
  it('round trips a Version 1 project', () => {
    expect(deserializeProject(serializeProject(validProject()))).toMatchObject({
      version: 1,
      name: 'Test',
    });
  });
  it('opens legacy Version 1 projects without captions and persists optional caption edits', () => {
    const legacy = validProject();
    expect(deserializeProject(JSON.stringify(legacy)).captions).toBeUndefined();
    legacy.captions = {
      styles: CAPTION_STYLES,
      activeStyleId: 'clean',
      transcriptEdits: { asset: { '0': 'Halo' } },
      cues: [
        {
          id: 'cue',
          sourceAssetId: 'asset',
          sourceStart: 0,
          sourceEnd: 1,
          timelineStart: 0,
          timelineEnd: 1,
          text: 'Halo',
          styleId: 'clean',
        },
      ],
    };
    expect(
      deserializeProject(serializeProject(legacy)).captions?.transcriptEdits
        .asset['0'],
    ).toBe('Halo');
  });

  it.each([
    '{"version":2}',
    '{not json',
    JSON.stringify({
      ...validProject(),
      settings: { width: -1, height: 1, fps: 30 },
    }),
    JSON.stringify({ ...validProject(), timeline: [{ id: 'broken' }] }),
  ])('rejects malformed project input', (raw) => {
    expect(() => deserializeProject(raw)).toThrow();
  });

  it('rejects cross-reference and source-duration violations', () => {
    const missingAsset = validProject();
    missingAsset.timeline[0].assetId = 'unknown';
    expect(() => deserializeProject(JSON.stringify(missingAsset))).toThrow(
      /missing asset/,
    );

    const tooLong = validProject();
    tooLong.timeline[0].sourceOut = 6;
    tooLong.timeline[0].duration = 6;
    expect(() => deserializeProject(JSON.stringify(tooLong))).toThrow(
      /source duration/,
    );
  });

  it.each([
    [
      'asset ID',
      (project: ReturnType<typeof validProject>) =>
        project.assets.push({ ...project.assets[0] }),
    ],
    [
      'media source path',
      (project: ReturnType<typeof validProject>) =>
        project.assets.push({ ...project.assets[0], id: 'asset-2' }),
    ],
    [
      'track ID',
      (project: ReturnType<typeof validProject>) =>
        project.tracks.push({ ...project.tracks[0] }),
    ],
    [
      'timeline clip ID',
      (project: ReturnType<typeof validProject>) =>
        project.timeline.push({ ...project.timeline[0], timelineStart: 5 }),
    ],
  ])('rejects duplicate %s values', (label, mutate) => {
    const project = validProject();
    mutate(project);
    expect(() => deserializeProject(JSON.stringify(project))).toThrow(label);
  });
});
