import type {
  MediaAsset,
  RenderSegment,
  TimelineClip,
  Track,
  VisoProject,
} from '../types/project';
import { createId } from '../utils/id';

export const TIME_EPSILON = 1e-6;

export interface TimelineValidationContext {
  assets: MediaAsset[];
  tracks: Track[];
}

export interface TimelineValidationResult {
  valid: boolean;
  errors: string[];
}

const finite = (value: number) => Number.isFinite(value);
const endOf = (clip: TimelineClip) => clip.timelineStart + clip.duration;

export function validateClip(
  clip: TimelineClip,
  context?: TimelineValidationContext,
): TimelineValidationResult {
  const errors: string[] = [];
  const numbers = [
    clip.sourceIn,
    clip.sourceOut,
    clip.timelineStart,
    clip.duration,
  ];

  if (numbers.some((value) => !finite(value))) {
    errors.push(`Clip ${clip.id} contains a non-finite time value`);
  } else {
    if (clip.sourceIn < 0)
      errors.push(`Clip ${clip.id} has a negative source in`);
    if (clip.sourceOut <= clip.sourceIn + TIME_EPSILON) {
      errors.push(`Clip ${clip.id} has an invalid source range`);
    }
    if (clip.timelineStart < 0) {
      errors.push(`Clip ${clip.id} has a negative timeline start`);
    }
    if (clip.duration <= TIME_EPSILON) {
      errors.push(`Clip ${clip.id} has an invalid duration`);
    }
    if (
      Math.abs(clip.duration - (clip.sourceOut - clip.sourceIn)) > TIME_EPSILON
    ) {
      errors.push(`Clip ${clip.id} duration does not match its source range`);
    }
  }

  if (context) {
    const asset = context.assets.find(({ id }) => id === clip.assetId);
    if (!asset)
      errors.push(`Clip ${clip.id} references missing asset ${clip.assetId}`);
    if (
      asset &&
      finite(clip.sourceOut) &&
      clip.sourceOut > asset.duration + TIME_EPSILON
    ) {
      errors.push(`Clip ${clip.id} exceeds source duration`);
    }
    if (!context.tracks.some(({ id }) => id === clip.trackId)) {
      errors.push(`Clip ${clip.id} references missing track ${clip.trackId}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function detectOverlap(
  clips: TimelineClip[],
): [TimelineClip, TimelineClip] | null {
  const byTrack = new Map<string, TimelineClip[]>();
  for (const clip of clips) {
    byTrack.set(clip.trackId, [...(byTrack.get(clip.trackId) ?? []), clip]);
  }

  for (const trackClips of byTrack.values()) {
    const sorted = [...trackClips].sort(
      (left, right) => left.timelineStart - right.timelineStart,
    );
    for (let index = 1; index < sorted.length; index += 1) {
      if (
        sorted[index].timelineStart <
        endOf(sorted[index - 1]) - TIME_EPSILON
      ) {
        return [sorted[index - 1], sorted[index]];
      }
    }
  }
  return null;
}

export function validateTimeline(
  clips: TimelineClip[],
  context: TimelineValidationContext,
): TimelineValidationResult {
  const errors = clips.flatMap((clip) => validateClip(clip, context).errors);
  const overlap = detectOverlap(clips);
  if (overlap) {
    errors.push(`Clips ${overlap[0].id} and ${overlap[1].id} overlap`);
  }
  return { valid: errors.length === 0, errors };
}

export function assertValidTimeline(project: VisoProject): void {
  const result = validateTimeline(project.timeline, project);
  if (!result.valid) throw new Error(result.errors[0]);
}

export function getClipAtTime(
  clips: TimelineClip[],
  time: number,
): TimelineClip | undefined {
  if (!finite(time)) return undefined;
  return clips.find(
    (clip) =>
      time >= clip.timelineStart - TIME_EPSILON &&
      time < endOf(clip) - TIME_EPSILON,
  );
}

export function getNextClip(
  clips: TimelineClip[],
  time: number,
): TimelineClip | undefined {
  return [...clips]
    .filter((clip) => clip.timelineStart >= time - TIME_EPSILON)
    .sort((left, right) => left.timelineStart - right.timelineStart)[0];
}

export function projectDuration(clips: TimelineClip[]): number {
  return clips.reduce((maximum, clip) => Math.max(maximum, endOf(clip)), 0);
}

export function calculateTimelineSegments(
  project: VisoProject,
): RenderSegment[] {
  assertValidTimeline(project);
  const sorted = [...project.timeline].sort(
    (left, right) => left.timelineStart - right.timelineStart,
  );
  const segments: RenderSegment[] = [];
  let cursor = 0;

  for (const clip of sorted) {
    if (clip.timelineStart > cursor + TIME_EPSILON) {
      segments.push({
        kind: 'gap',
        timelineStart: cursor,
        duration: clip.timelineStart - cursor,
      });
    }
    const asset = project.assets.find(({ id }) => id === clip.assetId)!;
    if (asset.missing) throw new Error(`Missing media: ${asset.filename}`);
    segments.push({
      kind: 'media',
      timelineStart: clip.timelineStart,
      duration: clip.duration,
      sourcePath: asset.originalPath,
      sourceIn: clip.sourceIn,
      hasAudio: Boolean(asset.audioCodec),
    });
    cursor = endOf(clip);
  }
  return segments;
}

export function addClip(
  project: VisoProject,
  assetId: string,
  trackId: string,
): TimelineClip {
  const asset = project.assets.find(({ id }) => id === assetId);
  if (!asset) throw new Error('Media asset not found');
  if (!project.tracks.some(({ id }) => id === trackId)) {
    throw new Error('Timeline track not found');
  }
  const timelineStart = projectDuration(
    project.timeline.filter((clip) => clip.trackId === trackId),
  );
  return {
    id: createId(),
    assetId,
    sourceIn: 0,
    sourceOut: asset.duration,
    timelineStart,
    duration: asset.duration,
    trackId,
  };
}

export function addSourceRangeToTimeline(
  project: VisoProject,
  assetId: string,
  sourceIn: number,
  sourceOut: number,
  trackId = 'video-1',
): TimelineClip {
  const asset = project.assets.find(({ id }) => id === assetId);
  if (!asset) throw new Error('Media asset not found');
  const clip: TimelineClip = {
    id: createId(),
    assetId,
    sourceIn,
    sourceOut,
    timelineStart: projectDuration(project.timeline),
    duration: sourceOut - sourceIn,
    trackId,
  };
  const validation = validateTimeline([...project.timeline, clip], project);
  if (!validation.valid) throw new Error(validation.errors[0]);
  return clip;
}

function validateMutation(
  project: VisoProject,
  timeline: TimelineClip[],
): TimelineClip[] {
  const result = validateTimeline(timeline, project);
  if (!result.valid) throw new Error(result.errors[0]);
  return timeline;
}

export function moveClip(
  project: VisoProject,
  clipId: string,
  timelineStart: number,
): TimelineClip[] {
  if (!finite(timelineStart) || timelineStart < 0) {
    throw new Error('Timeline start must be a finite non-negative number');
  }
  return validateMutation(
    project,
    project.timeline.map((clip) =>
      clip.id === clipId ? { ...clip, timelineStart } : clip,
    ),
  );
}

export function trimClip(
  project: VisoProject,
  clipId: string,
  sourceIn: number,
  sourceOut: number,
): TimelineClip[] {
  return validateMutation(
    project,
    project.timeline.map((clip) =>
      clip.id === clipId
        ? { ...clip, sourceIn, sourceOut, duration: sourceOut - sourceIn }
        : clip,
    ),
  );
}

export function splitClip(
  project: VisoProject,
  clipId: string,
  at: number,
): [TimelineClip, TimelineClip] {
  const clip = project.timeline.find(({ id }) => id === clipId);
  if (!clip) throw new Error('Timeline clip not found');
  const offset = at - clip.timelineStart;
  if (
    !finite(at) ||
    offset <= TIME_EPSILON ||
    offset >= clip.duration - TIME_EPSILON
  ) {
    throw new Error('Playhead must be inside the clip');
  }
  const sourceSplit = clip.sourceIn + offset;
  const parts: [TimelineClip, TimelineClip] = [
    { ...clip, id: createId(), sourceOut: sourceSplit, duration: offset },
    {
      ...clip,
      id: createId(),
      sourceIn: sourceSplit,
      timelineStart: at,
      duration: clip.sourceOut - sourceSplit,
    },
  ];
  validateMutation(
    project,
    project.timeline.flatMap((item) => (item.id === clipId ? parts : [item])),
  );
  return parts;
}

export function deleteClip(
  project: VisoProject,
  clipId: string,
): TimelineClip[] {
  return validateMutation(
    project,
    project.timeline.filter(({ id }) => id !== clipId),
  );
}
