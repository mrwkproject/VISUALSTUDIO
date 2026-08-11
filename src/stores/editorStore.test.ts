import { beforeEach, describe, expect, it } from 'vitest';
import { createProject } from '../services/project';
import { CAPTION_STYLES } from '../services/subtitles';
import { useEditorStore } from './editorStore';

describe('caption project history', () => {
  beforeEach(() => useEditorStore.getState().setProject(createProject()));

  it('makes caption editing dirty, undoable, and redoable', () => {
    const cue = {
      id: 'cue',
      sourceAssetId: 'asset',
      sourceStart: 0,
      sourceEnd: 1,
      timelineStart: 0,
      timelineEnd: 1,
      text: 'Machine',
      styleId: 'clean',
    };
    useEditorStore.getState().setProject({
      ...createProject(),
      captions: {
        cues: [cue],
        styles: CAPTION_STYLES,
        activeStyleId: 'clean',
        transcriptEdits: {},
      },
    });
    useEditorStore.getState().updateCaption('cue', { text: 'Corrected' });
    expect(useEditorStore.getState().project.captions?.cues[0].text).toBe(
      'Corrected',
    );
    expect(useEditorStore.getState().dirty).toBe(true);
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().project.captions?.cues[0].text).toBe(
      'Machine',
    );
    useEditorStore.getState().redo();
    expect(useEditorStore.getState().project.captions?.cues[0].text).toBe(
      'Corrected',
    );
  });
});
