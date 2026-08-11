import { describe, expect, it } from 'vitest';
import type { TimelineClip, TranscriptWord } from '../types/project';
import {
  CAPTION_STYLES,
  applyTranscriptEdits,
  mapWordsToTimeline,
  segmentTranscriptWords,
  serializeAss,
  serializeSrt,
  serializeVtt,
  splitSubtitleCue,
  mergeSubtitleCues,
} from './subtitles';

const words: TranscriptWord[] = [
  {
    index: 0,
    segmentIndex: 0,
    start: 10,
    end: 10.5,
    text: 'Halo',
    probability: 0.9,
  },
  {
    index: 1,
    segmentIndex: 0,
    start: 10.6,
    end: 11,
    text: 'dunia.',
    probability: 0.9,
  },
  {
    index: 2,
    segmentIndex: 1,
    start: 12,
    end: 12.4,
    text: 'Lagi',
    probability: null,
  },
];
const clip = (
  id: string,
  sourceIn: number,
  sourceOut: number,
  timelineStart: number,
): TimelineClip => ({
  id,
  assetId: 'a',
  sourceIn,
  sourceOut,
  timelineStart,
  duration: sourceOut - sourceIn,
  trackId: 'video-1',
});

describe('subtitle engine', () => {
  it('segments deterministically at punctuation and pauses', () =>
    expect(
      segmentTranscriptWords(words).map((group) =>
        group.map((word) => word.text),
      ),
    ).toEqual([['Halo', 'dunia.'], ['Lagi']]));
  it('maps trims and timeline offset from source time', () =>
    expect(
      mapWordsToTimeline('a', [clip('c', 10.5, 12.5, 50)], words).map((cue) => [
        cue.timelineStart,
        cue.timelineEnd,
        cue.text,
      ]),
    ).toEqual([
      [50.1, 50.5, 'dunia.'],
      [51.5, 51.9, 'Lagi'],
    ]));
  it('duplicates captions for repeated clips and leaves gaps empty', () => {
    const cues = mapWordsToTimeline(
      'a',
      [clip('one', 10, 11, 0), clip('two', 10, 11, 30)],
      words,
    );
    expect(cues.map((cue) => cue.timelineStart)).toEqual([0, 30]);
    expect(
      cues.some((cue) => cue.timelineStart > 1 && cue.timelineStart < 30),
    ).toBe(false);
  });
  it('maps split clips without rewriting source words', () => {
    const before = structuredClone(words);
    expect(
      mapWordsToTimeline(
        'a',
        [clip('one', 10, 10.7, 0), clip('two', 10.7, 12.5, 0.7)],
        words,
      ).length,
    ).toBeGreaterThan(1);
    expect(words).toEqual(before);
  });
  it('serializes valid Unicode SRT, VTT, and escaped ASS', () => {
    const cues = mapWordsToTimeline('a', [clip('c', 10, 12.5, 0)], words);
    cues[0].text = 'Halo {Bali}\n世界';
    expect(serializeSrt(cues)).toContain('00:00:00,000 --> 00:00:01,000');
    expect(serializeVtt(cues)).toMatch(/^WEBVTT/);
    const ass = serializeAss(cues, CAPTION_STYLES, 1080, 1920);
    expect(ass).toContain('Halo Bali\\N世界');
    expect(ass).not.toContain('{Bali}');
  });
  it('splits and safely merges cues', () => {
    const cue = mapWordsToTimeline('a', [clip('c', 10, 12.5, 0)], words)[0];
    const [left, right] = splitSubtitleCue(cue, 0.55);
    expect(left.timelineEnd).toBe(right.timelineStart);
    expect(mergeSubtitleCues(left, right).text).toBe(cue.text);
  });
  it('applies transcript corrections without changing word timing', () => {
    const edited = applyTranscriptEdits(
      words,
      [{ index: 0, start: 10, end: 11, text: 'Halo dunia.' }],
      { '0': 'Reggae Indonesia' },
    );
    expect(edited.slice(0, 2).map((word) => word.text)).toEqual([
      'Reggae',
      'Indonesia',
    ]);
    expect(edited.slice(0, 2).map((word) => [word.start, word.end])).toEqual([
      [10, 10.5],
      [10.6, 11],
    ]);
  });
});
