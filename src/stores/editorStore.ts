import { create } from 'zustand';
import { createProject } from '../services/project';
import {
  addClip,
  deleteClip,
  moveClip,
  splitClip,
  trimClip,
  addSourceRangeToTimeline,
} from '../services/timeline';
import type { MediaAsset, SubtitleCue, VisoProject } from '../types/project';
import { resolveAssetIdentity } from '../services/media';
import {
  CAPTION_STYLES,
  mergeSubtitleCues,
  splitSubtitleCue,
} from '../services/subtitles';

type Snapshot = { project: VisoProject };

interface EditorState {
  project: VisoProject;
  projectPath: string | null;
  selectedAssetId: string | null;
  selectedClipId: string | null;
  selectedCaptionId: string | null;
  playhead: number;
  sourcePreviewTime: number;
  zoom: number;
  past: Snapshot[];
  future: Snapshot[];
  dirty: boolean;
  error: string | null;
  setProject: (project: VisoProject, path?: string | null) => void;
  setProjectPath: (path: string | null) => void;
  setError: (error: string | null) => void;
  selectAsset: (id: string | null) => void;
  selectClip: (id: string | null) => void;
  selectCaption: (id: string | null) => void;
  setPlayhead: (time: number) => void;
  setSourcePreviewTime: (time: number) => void;
  setZoom: (zoom: number) => void;
  addAsset: (asset: MediaAsset) => string;
  addToTimeline: (assetId: string) => void;
  addRangeToTimeline: (
    assetId: string,
    sourceIn: number,
    sourceOut: number,
  ) => void;
  move: (clipId: string, start: number) => void;
  trim: (clipId: string, sourceIn: number, sourceOut: number) => void;
  split: (clipId: string, at: number) => void;
  remove: (clipId: string) => void;
  undo: () => void;
  redo: () => void;
  newProject: () => void;
  updateSettings: (width: number, height: number) => void;
  replaceCaptions: (cues: SubtitleCue[]) => void;
  updateCaption: (id: string, update: Partial<SubtitleCue>) => void;
  deleteCaption: (id: string) => void;
  splitCaption: (id: string, at: number) => void;
  mergeCaptionNext: (id: string) => void;
  editTranscript: (
    assetId: string,
    segmentIndex: number,
    text: string | null,
  ) => void;
}

const clone = (project: VisoProject): VisoProject => structuredClone(project);
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const committed = (state: EditorState, project: VisoProject) => ({
  project: { ...project, updatedAt: new Date().toISOString() },
  past: [...state.past.slice(-49), { project: clone(state.project) }],
  future: [],
  dirty: true,
  error: null,
});

export const useEditorStore = create<EditorState>((set, get) => ({
  project: createProject(),
  projectPath: null,
  selectedAssetId: null,
  selectedClipId: null,
  selectedCaptionId: null,
  playhead: 0,
  sourcePreviewTime: 0,
  zoom: 12,
  past: [],
  future: [],
  dirty: false,
  error: null,
  setProject: (project, path = null) =>
    set({
      project,
      projectPath: path,
      past: [],
      future: [],
      dirty: false,
      selectedClipId: null,
      selectedCaptionId: null,
      selectedAssetId: null,
      playhead: 0,
      sourcePreviewTime: 0,
      error: null,
    }),
  setProjectPath: (projectPath) => set({ projectPath, dirty: false }),
  setError: (error) => set({ error }),
  selectAsset: (selectedAssetId) =>
    set({ selectedAssetId, selectedClipId: null, selectedCaptionId: null }),
  selectClip: (selectedClipId) =>
    set({ selectedClipId, selectedCaptionId: null }),
  selectCaption: (selectedCaptionId) =>
    set({ selectedCaptionId, selectedClipId: null }),
  setPlayhead: (playhead) =>
    set({ playhead: Number.isFinite(playhead) ? Math.max(0, playhead) : 0 }),
  setSourcePreviewTime: (sourcePreviewTime) =>
    set({
      sourcePreviewTime: Number.isFinite(sourcePreviewTime)
        ? Math.max(0, sourcePreviewTime)
        : 0,
    }),
  setZoom: (zoom) => set({ zoom: Math.min(60, Math.max(4, zoom)) }),
  addAsset: (asset) => {
    const state = get();
    const resolved = resolveAssetIdentity(state.project.assets, asset);
    if (resolved.added) {
      set(
        committed(state, {
          ...state.project,
          assets: resolved.assets,
        }),
      );
    }
    return resolved.effectiveAssetId;
  },
  addToTimeline: (assetId) =>
    set((state) => {
      try {
        const clip = addClip(state.project, assetId, 'video-1');
        return {
          ...committed(state, {
            ...state.project,
            timeline: [...state.project.timeline, clip],
          }),
          selectedClipId: clip.id,
        };
      } catch (error) {
        return { error: message(error) };
      }
    }),
  addRangeToTimeline: (assetId, sourceIn, sourceOut) =>
    set((state) => {
      try {
        const clip = addSourceRangeToTimeline(
          state.project,
          assetId,
          sourceIn,
          sourceOut,
        );
        return {
          ...committed(state, {
            ...state.project,
            timeline: [...state.project.timeline, clip],
          }),
          selectedClipId: clip.id,
        };
      } catch (error) {
        return { error: message(error) };
      }
    }),
  move: (clipId, start) =>
    set((state) => {
      try {
        return committed(state, {
          ...state.project,
          timeline: moveClip(state.project, clipId, start),
        });
      } catch (error) {
        return { error: message(error) };
      }
    }),
  trim: (clipId, sourceIn, sourceOut) =>
    set((state) => {
      try {
        return committed(state, {
          ...state.project,
          timeline: trimClip(state.project, clipId, sourceIn, sourceOut),
        });
      } catch (error) {
        return { error: message(error) };
      }
    }),
  split: (clipId, at) =>
    set((state) => {
      try {
        const parts = splitClip(state.project, clipId, at);
        return {
          ...committed(state, {
            ...state.project,
            timeline: state.project.timeline.flatMap((clip) =>
              clip.id === clipId ? parts : [clip],
            ),
          }),
          selectedClipId: parts[1].id,
        };
      } catch (error) {
        return { error: message(error) };
      }
    }),
  remove: (clipId) =>
    set((state) => ({
      ...committed(state, {
        ...state.project,
        timeline: deleteClip(state.project, clipId),
      }),
      selectedClipId: null,
    })),
  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous) return {};
      return {
        project: clone(previous.project),
        past: state.past.slice(0, -1),
        future: [{ project: clone(state.project) }, ...state.future],
        dirty: true,
      };
    }),
  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next) return {};
      return {
        project: clone(next.project),
        past: [...state.past, { project: clone(state.project) }],
        future: state.future.slice(1),
        dirty: true,
      };
    }),
  newProject: () => get().setProject(createProject()),
  updateSettings: (width, height) =>
    set((state) =>
      committed(state, {
        ...state.project,
        settings: { ...state.project.settings, width, height },
      }),
    ),
  replaceCaptions: (cues) =>
    set((state) =>
      committed(state, {
        ...state.project,
        captions: {
          cues,
          styles:
            state.project.captions?.styles ?? structuredClone(CAPTION_STYLES),
          activeStyleId: state.project.captions?.activeStyleId ?? 'clean',
          transcriptEdits: state.project.captions?.transcriptEdits ?? {},
        },
      }),
    ),
  updateCaption: (id, update) =>
    set((state) => {
      if (!state.project.captions) return {};
      const cues = state.project.captions.cues.map((cue) =>
        cue.id === id ? { ...cue, ...update } : cue,
      );
      return committed(state, {
        ...state.project,
        captions: { ...state.project.captions, cues },
      });
    }),
  deleteCaption: (id) =>
    set((state) =>
      state.project.captions
        ? {
            ...committed(state, {
              ...state.project,
              captions: {
                ...state.project.captions,
                cues: state.project.captions.cues.filter(
                  (cue) => cue.id !== id,
                ),
              },
            }),
            selectedCaptionId: null,
          }
        : {},
    ),
  splitCaption: (id, at) =>
    set((state) => {
      if (!state.project.captions) return {};
      const cue = state.project.captions.cues.find((item) => item.id === id);
      if (!cue) return {};
      try {
        const parts = splitSubtitleCue(cue, at);
        const cues = state.project.captions.cues.flatMap((item) =>
          item.id === id ? parts : [item],
        );
        return {
          ...committed(state, {
            ...state.project,
            captions: { ...state.project.captions, cues },
          }),
          selectedCaptionId: parts[1].id,
        };
      } catch (error) {
        return { error: message(error) };
      }
    }),
  mergeCaptionNext: (id) =>
    set((state) => {
      if (!state.project.captions) return {};
      const ordered = [...state.project.captions.cues].sort(
        (left, right) => left.timelineStart - right.timelineStart,
      );
      const index = ordered.findIndex((cue) => cue.id === id);
      if (index < 0 || !ordered[index + 1])
        return { error: 'No following caption to merge' };
      try {
        const merged = mergeSubtitleCues(ordered[index], ordered[index + 1]);
        const removed = new Set([ordered[index].id, ordered[index + 1].id]);
        const cues = [
          ...state.project.captions.cues.filter((cue) => !removed.has(cue.id)),
          merged,
        ].sort((left, right) => left.timelineStart - right.timelineStart);
        return {
          ...committed(state, {
            ...state.project,
            captions: { ...state.project.captions, cues },
          }),
          selectedCaptionId: merged.id,
        };
      } catch (error) {
        return { error: message(error) };
      }
    }),
  editTranscript: (assetId, segmentIndex, text) =>
    set((state) => {
      const captions = state.project.captions ?? {
        cues: [],
        styles: structuredClone(CAPTION_STYLES),
        activeStyleId: 'clean',
        transcriptEdits: {},
      };
      const assetEdits = { ...(captions.transcriptEdits[assetId] ?? {}) };
      if (text === null) delete assetEdits[String(segmentIndex)];
      else assetEdits[String(segmentIndex)] = text;
      return committed(state, {
        ...state.project,
        captions: {
          ...captions,
          transcriptEdits: {
            ...captions.transcriptEdits,
            [assetId]: assetEdits,
          },
        },
      });
    }),
}));
