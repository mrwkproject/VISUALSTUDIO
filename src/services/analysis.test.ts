import { describe, expect, it } from 'vitest';
import { selectPreviewPath, sliceWaveform } from './analysis';

describe('derived media mapping', () => {
  it('never changes the original path when proxy is unavailable or disabled', () => {
    expect(selectPreviewPath('/original.mp4', '/proxy.mp4', 'ORIGINAL')).toBe(
      '/original.mp4',
    );
    expect(selectPreviewPath('/original.mp4', null, 'AUTO')).toBe(
      '/original.mp4',
    );
    expect(selectPreviewPath('/original.mp4', '/proxy.mp4', 'PROXY')).toBe(
      '/proxy.mp4',
    );
  });
  it('slices waveform peaks to a clip source range', () => {
    expect(sliceWaveform([0, 1, 2, 3, 4, 5, 6, 7], 8, 2, 6)).toEqual([
      2, 3, 4, 5,
    ]);
  });

  it.each([
    ['full source', 0, 8, [0, 1, 2, 3, 4, 5, 6, 7]],
    ['trimmed head', 2, 8, [2, 3, 4, 5, 6, 7]],
    ['trimmed tail', 0, 4, [0, 1, 2, 3]],
    ['middle split', 3, 5, [3, 4]],
    ['repeated source range', 2, 6, [2, 3, 4, 5]],
  ])('maps %s using source time', (_label, sourceIn, sourceOut, expected) => {
    expect(
      sliceWaveform(
        [0, 1, 2, 3, 4, 5, 6, 7],
        8,
        sourceIn as number,
        sourceOut as number,
      ),
    ).toEqual(expected);
  });
});
