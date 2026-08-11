import type {
  CaptionStyle,
  CaptionWord,
  SubtitleCue,
  TimelineClip,
  TranscriptWord,
  TranscriptSegment,
} from '../types/project';
import { createId } from '../utils/id';

export const DEFAULT_SEGMENTATION = {
  maxCharactersPerLine: 38,
  maxLines: 2,
  minimumDuration: 0.8,
  maximumDuration: 6,
  preferredDuration: 3.5,
  pauseBoundary: 0.55,
  maximumCharactersPerSecond: 20,
} as const;
export const CAPTION_STYLES: CaptionStyle[] = [
  {
    id: 'clean',
    name: 'Clean',
    fontFamily: 'Arial',
    fontSize: 44,
    fontWeight: 600,
    alignment: 'center',
    position: 'bottom',
    textColor: '#FFFFFF',
    outlineColor: '#000000',
    outlineWidth: 2,
    backgroundColor: null,
    bottomMargin: 72,
  },
  {
    id: 'bold',
    name: 'Bold',
    fontFamily: 'Arial',
    fontSize: 52,
    fontWeight: 800,
    alignment: 'center',
    position: 'bottom',
    textColor: '#FFFFFF',
    outlineColor: '#000000',
    outlineWidth: 4,
    backgroundColor: '#00000099',
    bottomMargin: 72,
  },
  {
    id: 'karaoke',
    name: 'Karaoke',
    fontFamily: 'Arial',
    fontSize: 48,
    fontWeight: 700,
    alignment: 'center',
    position: 'bottom',
    textColor: '#FFE45C',
    outlineColor: '#000000',
    outlineWidth: 3,
    backgroundColor: null,
    bottomMargin: 72,
  },
];

export function applyTranscriptEdits(
  words: TranscriptWord[],
  segments: TranscriptSegment[],
  edits: Record<string, string>,
): TranscriptWord[] {
  const result = words.map((word) => ({ ...word }));
  for (const segment of segments) {
    const edited = edits[String(segment.index)]?.trim();
    if (!edited) continue;
    const targets = result.filter(
      (word) => word.segmentIndex === segment.index,
    );
    if (!targets.length) continue;
    const tokens = edited.split(/\s+/);
    targets.forEach((word, index) => {
      const from = Math.floor((index * tokens.length) / targets.length);
      const to = Math.floor(((index + 1) * tokens.length) / targets.length);
      word.text = tokens.slice(from, Math.max(to, from + 1)).join(' ');
    });
  }
  return result;
}

const isValidWord = (word: TranscriptWord) =>
  Number.isFinite(word.start) &&
  Number.isFinite(word.end) &&
  word.start >= 0 &&
  word.end >= word.start &&
  word.text.trim() !== '';
const joinWords = (words: Array<Pick<TranscriptWord, 'text'>>) =>
  words
    .map(({ text }) => text.trim())
    .join(' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .trim();

export function segmentTranscriptWords(
  words: TranscriptWord[],
): CaptionWord[][] {
  const source = words
    .filter(isValidWord)
    .sort((a, b) => a.start - b.start || a.index - b.index);
  const result: CaptionWord[][] = [];
  let cue: TranscriptWord[] = [];
  const flush = () => {
    if (cue.length)
      result.push(
        cue.map(({ text, start, end }) => ({ text: text.trim(), start, end })),
      );
    cue = [];
  };
  for (const word of source) {
    if (!cue.length) {
      cue.push(word);
      continue;
    }
    const previous = cue.at(-1)!;
    const candidate = [...cue, word];
    const text = joinWords(candidate);
    const duration = word.end - cue[0].start;
    const pause = word.start - previous.end;
    const naturalBreak =
      cue.length > 1 &&
      duration >= DEFAULT_SEGMENTATION.minimumDuration &&
      (pause >= DEFAULT_SEGMENTATION.pauseBoundary ||
        /[.!?]$/.test(previous.text.trim()));
    const tooLong =
      text.length >
        DEFAULT_SEGMENTATION.maxCharactersPerLine *
          DEFAULT_SEGMENTATION.maxLines ||
      duration > DEFAULT_SEGMENTATION.maximumDuration ||
      text.length / Math.max(duration, 0.01) >
        DEFAULT_SEGMENTATION.maximumCharactersPerSecond * 1.35;
    if (naturalBreak || tooLong) flush();
    cue.push(word);
  }
  flush();
  return result;
}

export function mapWordsToTimeline(
  assetId: string,
  clips: TimelineClip[],
  words: TranscriptWord[],
  styleId = 'clean',
): SubtitleCue[] {
  const groups = segmentTranscriptWords(words);
  return clips
    .filter((clip) => clip.assetId === assetId)
    .flatMap((clip) =>
      groups.flatMap((group) => {
        const included = group.filter(
          (word) => word.end > clip.sourceIn && word.start < clip.sourceOut,
        );
        if (!included.length) return [];
        const sourceStart = Math.max(clip.sourceIn, included[0].start);
        const sourceEnd = Math.min(clip.sourceOut, included.at(-1)!.end);
        if (sourceEnd <= sourceStart) return [];
        return [
          {
            id: createId(),
            sourceAssetId: assetId,
            sourceStart,
            sourceEnd,
            timelineStart: clip.timelineStart + sourceStart - clip.sourceIn,
            timelineEnd: clip.timelineStart + sourceEnd - clip.sourceIn,
            text: joinWords(included),
            styleId,
            words: included.map(({ text, start, end }) => ({
              text,
              start:
                clip.timelineStart +
                Math.max(start, clip.sourceIn) -
                clip.sourceIn,
              end:
                clip.timelineStart +
                Math.min(end, clip.sourceOut) -
                clip.sourceIn,
            })),
          },
        ];
      }),
    )
    .sort((a, b) => a.timelineStart - b.timelineStart);
}

export function splitSubtitleCue(
  cue: SubtitleCue,
  at: number,
): [SubtitleCue, SubtitleCue] {
  if (!Number.isFinite(at) || at <= cue.timelineStart || at >= cue.timelineEnd)
    throw new Error('Split point must be inside caption');
  const ratio =
    (at - cue.timelineStart) / (cue.timelineEnd - cue.timelineStart);
  const words = cue.text.trim().split(/\s+/);
  const pivot = Math.min(
    words.length - 1,
    Math.max(1, Math.round(words.length * ratio)),
  );
  const sourceAt = cue.sourceStart + (cue.sourceEnd - cue.sourceStart) * ratio;
  return [
    {
      ...cue,
      id: createId(),
      timelineEnd: at,
      sourceEnd: sourceAt,
      text: words.slice(0, pivot).join(' '),
      words: cue.words?.filter((word) => word.start < at),
    },
    {
      ...cue,
      id: createId(),
      timelineStart: at,
      sourceStart: sourceAt,
      text: words.slice(pivot).join(' '),
      words: cue.words?.filter((word) => word.end > at),
    },
  ];
}

export function mergeSubtitleCues(
  left: SubtitleCue,
  right: SubtitleCue,
): SubtitleCue {
  if (
    left.sourceAssetId !== right.sourceAssetId ||
    right.timelineStart < left.timelineEnd ||
    right.timelineStart - left.timelineEnd > 1
  )
    throw new Error('Captions are not safely adjacent');
  return {
    ...left,
    id: createId(),
    sourceEnd: right.sourceEnd,
    timelineEnd: right.timelineEnd,
    text: `${left.text.trim()} ${right.text.trim()}`.trim(),
    words: [...(left.words ?? []), ...(right.words ?? [])],
  };
}

const validCues = (cues: SubtitleCue[]) =>
  cues
    .filter(
      (cue) =>
        Number.isFinite(cue.timelineStart) &&
        Number.isFinite(cue.timelineEnd) &&
        cue.timelineStart >= 0 &&
        cue.timelineEnd > cue.timelineStart,
    )
    .sort((a, b) => a.timelineStart - b.timelineStart);
const clock = (seconds: number, decimal: ',' | '.') => {
  const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 3_600_000)).padStart(2, '0')}:${String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0')}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}${decimal}${String(ms % 1000).padStart(3, '0')}`;
};
export const serializeSrt = (cues: SubtitleCue[]) =>
  validCues(cues)
    .map(
      (cue, index) =>
        `${index + 1}\n${clock(cue.timelineStart, ',')} --> ${clock(cue.timelineEnd, ',')}\n${cue.text.trim()}`,
    )
    .join('\n\n') + (cues.length ? '\n' : '');
export const serializeVtt = (cues: SubtitleCue[]) =>
  `WEBVTT\n\n${validCues(cues)
    .map(
      (cue) =>
        `${clock(cue.timelineStart, '.')} --> ${clock(cue.timelineEnd, '.')}\n${cue.text.trim()}`,
    )
    .join('\n\n')}${cues.length ? '\n' : ''}`;
const assText = (text: string) =>
  text.replace(/\\/g, '\\N').replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
const assColor = (hex: string) =>
  `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
const assClock = (seconds: number) => {
  const cs = Math.round(seconds * 100);
  return `${Math.floor(cs / 360000)}:${String(Math.floor((cs % 360000) / 6000)).padStart(2, '0')}:${String(Math.floor((cs % 6000) / 100)).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
export function serializeAss(
  cues: SubtitleCue[],
  styles: CaptionStyle[],
  width: number,
  height: number,
): string {
  const styleLines = styles.map(
    (style) =>
      `Style: ${style.id},${style.fontFamily},${style.fontSize},${assColor(style.textColor)},&H000000FF,${assColor(style.outlineColor)},&H64000000,${style.fontWeight >= 700 ? -1 : 0},0,0,0,100,100,0,0,1,${style.outlineWidth},0,2,20,20,${style.bottomMargin},1`,
  );
  const events = validCues(cues).map(
    (cue) =>
      `Dialogue: 0,${assClock(cue.timelineStart)},${assClock(cue.timelineEnd)},${cue.styleId || 'clean'},,0,0,0,,${assText(cue.text)}`,
  );
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n${styleLines.join('\n')}\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n${events.join('\n')}\n`;
}
