import type {
  CaptionProjectData,
  MediaAsset,
  ProjectSettings,
  TimelineClip,
  Track,
  VisoProject,
} from '../types/project';
import { createId } from '../utils/id';
import { assertValidTimeline } from './timeline';

type RecordValue = Record<string, unknown>;

const object = (value: unknown, label: string): RecordValue => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as RecordValue;
};
const string = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
};
const finite = (value: unknown, label: string, minimum?: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be finite`);
  }
  if (minimum !== undefined && value < minimum) {
    throw new Error(`${label} must be at least ${minimum}`);
  }
  return value;
};
const positive = (value: unknown, label: string) => {
  const result = finite(value, label);
  if (result <= 0) throw new Error(`${label} must be positive`);
  return result;
};
const timestamp = (value: unknown, label: string) => {
  const result = string(value, label);
  if (Number.isNaN(Date.parse(result))) throw new Error(`${label} is invalid`);
  return result;
};
const array = (value: unknown, label: string): unknown[] => {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  return value;
};

function assertUnique(values: string[], label: string): void {
  const duplicate = values.find(
    (value, index) => values.indexOf(value) !== index,
  );
  if (duplicate) throw new Error(`Duplicate ${label}: ${duplicate}`);
}

function parseSettings(value: unknown): ProjectSettings {
  const source = object(value, 'settings');
  return {
    width: positive(source.width, 'settings.width'),
    height: positive(source.height, 'settings.height'),
    fps: positive(source.fps, 'settings.fps'),
  };
}

function parseAsset(value: unknown, index: number): MediaAsset {
  const label = `assets[${index}]`;
  const source = object(value, label);
  if (source.audioCodec !== null && typeof source.audioCodec !== 'string') {
    throw new Error(`${label}.audioCodec must be a string or null`);
  }
  return {
    id: string(source.id, `${label}.id`),
    originalPath: string(source.originalPath, `${label}.originalPath`),
    filename: string(source.filename, `${label}.filename`),
    duration: positive(source.duration, `${label}.duration`),
    width: positive(source.width, `${label}.width`),
    height: positive(source.height, `${label}.height`),
    fps: positive(source.fps, `${label}.fps`),
    codec: string(source.codec, `${label}.codec`),
    audioCodec: source.audioCodec as string | null,
    fileSize: finite(source.fileSize, `${label}.fileSize`, 0),
    importedAt: timestamp(source.importedAt, `${label}.importedAt`),
    ...(typeof source.missing === 'boolean' ? { missing: source.missing } : {}),
  };
}

function parseTrack(value: unknown, index: number): Track {
  const label = `tracks[${index}]`;
  const source = object(value, label);
  if (source.kind !== 'video' && source.kind !== 'audio') {
    throw new Error(`${label}.kind must be video or audio`);
  }
  if (typeof source.locked !== 'boolean' || typeof source.muted !== 'boolean') {
    throw new Error(`${label} lock and mute flags must be boolean`);
  }
  return {
    id: string(source.id, `${label}.id`),
    name: string(source.name, `${label}.name`),
    kind: source.kind,
    locked: source.locked,
    muted: source.muted,
  };
}

function parseClip(value: unknown, index: number): TimelineClip {
  const label = `timeline[${index}]`;
  const source = object(value, label);
  return {
    id: string(source.id, `${label}.id`),
    assetId: string(source.assetId, `${label}.assetId`),
    sourceIn: finite(source.sourceIn, `${label}.sourceIn`),
    sourceOut: finite(source.sourceOut, `${label}.sourceOut`),
    timelineStart: finite(source.timelineStart, `${label}.timelineStart`),
    duration: finite(source.duration, `${label}.duration`),
    trackId: string(source.trackId, `${label}.trackId`),
  };
}

function parseCaptions(value: unknown): CaptionProjectData {
  const source = object(value, 'captions');
  const styles = array(source.styles, 'captions.styles').map((value, index) => {
    const style = object(value, `captions.styles[${index}]`);
    if (!['Clean', 'Bold', 'Karaoke'].includes(String(style.name)))
      throw new Error('Invalid caption style name');
    if (!['left', 'center', 'right'].includes(String(style.alignment)))
      throw new Error('Invalid caption alignment');
    if (!['top', 'middle', 'bottom'].includes(String(style.position)))
      throw new Error('Invalid caption position');
    return {
      id: string(style.id, 'caption style id'),
      name: style.name as 'Clean' | 'Bold' | 'Karaoke',
      fontFamily: string(style.fontFamily, 'caption font'),
      fontSize: positive(style.fontSize, 'caption font size'),
      fontWeight: positive(style.fontWeight, 'caption font weight'),
      alignment: style.alignment as 'left' | 'center' | 'right',
      position: style.position as 'top' | 'middle' | 'bottom',
      textColor: string(style.textColor, 'caption color'),
      outlineColor: string(style.outlineColor, 'caption outline'),
      outlineWidth: finite(style.outlineWidth, 'caption outline width', 0),
      backgroundColor:
        style.backgroundColor === null
          ? null
          : string(style.backgroundColor, 'caption background'),
      bottomMargin: finite(style.bottomMargin, 'caption margin', 0),
    };
  });
  const cues = array(source.cues, 'captions.cues').map((value, index) => {
    const cue = object(value, `captions.cues[${index}]`);
    const timelineStart = finite(cue.timelineStart, 'caption start', 0);
    const timelineEnd = finite(cue.timelineEnd, 'caption end', 0);
    if (timelineEnd <= timelineStart)
      throw new Error('Caption end must follow start');
    return {
      id: string(cue.id, 'caption id'),
      sourceAssetId: string(cue.sourceAssetId, 'caption asset'),
      sourceStart: finite(cue.sourceStart, 'caption source start', 0),
      sourceEnd: finite(cue.sourceEnd, 'caption source end', 0),
      timelineStart,
      timelineEnd,
      text: string(cue.text, 'caption text'),
      styleId: string(cue.styleId, 'caption style'),
    };
  });
  const edits = object(
    source.transcriptEdits ?? {},
    'captions.transcriptEdits',
  );
  return {
    cues,
    styles,
    activeStyleId: string(source.activeStyleId, 'active caption style'),
    transcriptEdits: edits as Record<string, Record<string, string>>,
  };
}

export const createProject = (name = 'Untitled Project'): VisoProject => {
  const now = new Date().toISOString();
  return {
    version: 1,
    projectId: createId(),
    name,
    createdAt: now,
    updatedAt: now,
    settings: { width: 1080, height: 1920, fps: 30 },
    assets: [],
    tracks: [
      { id: 'video-1', name: 'V1', kind: 'video', locked: false, muted: false },
    ],
    timeline: [],
  };
};

export function serializeProject(project: VisoProject): string {
  return JSON.stringify(
    { ...project, updatedAt: new Date().toISOString() },
    null,
    2,
  );
}

export function deserializeProject(raw: string): VisoProject {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Project file is not valid JSON');
  }
  const source = object(value, 'project');
  if (source.version !== 1) throw new Error('Unsupported VISO project version');
  const project: VisoProject = {
    version: 1,
    projectId: string(source.projectId, 'projectId'),
    name: string(source.name, 'name'),
    createdAt: timestamp(source.createdAt, 'createdAt'),
    updatedAt: timestamp(source.updatedAt, 'updatedAt'),
    settings: parseSettings(source.settings),
    assets: array(source.assets, 'assets').map(parseAsset),
    tracks: array(source.tracks, 'tracks').map(parseTrack),
    timeline: array(source.timeline, 'timeline').map(parseClip),
    ...(source.captions === undefined
      ? {}
      : { captions: parseCaptions(source.captions) }),
  };
  assertUnique(
    project.assets.map(({ id }) => id),
    'asset ID',
  );
  assertUnique(
    project.assets.map(({ originalPath }) => originalPath),
    'media source path',
  );
  assertUnique(
    project.tracks.map(({ id }) => id),
    'track ID',
  );
  assertUnique(
    project.timeline.map(({ id }) => id),
    'timeline clip ID',
  );
  if (project.tracks.filter(({ kind }) => kind === 'video').length !== 1) {
    throw new Error('V0.1.1 projects must contain exactly one video track');
  }
  assertValidTimeline(project);
  return project;
}
