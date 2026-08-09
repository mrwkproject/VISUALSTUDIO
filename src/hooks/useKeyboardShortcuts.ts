import { useEffect } from 'react';
import { saveProject } from '../features/project/projectActions';
import { useEditorStore } from '../stores/editorStore';

export const PLAYBACK_TOGGLE_EVENT = 'viso:toggle-playback';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.matches('input, textarea, select') || target.isContentEditable;
}

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const state = useEditorStore.getState();
      const command = event.metaKey || event.ctrlKey;

      if (command && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveProject(false).catch((error) =>
          state.setError(
            error instanceof Error ? error.message : String(error),
          ),
        );
      } else if (command && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) state.redo();
        else state.undo();
      } else if (event.code === 'Space') {
        event.preventDefault();
        window.dispatchEvent(new Event(PLAYBACK_TOGGLE_EVENT));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        state.setPlayhead(state.playhead - 0.1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        state.setPlayhead(state.playhead + 0.1);
      } else if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        state.selectedClipId &&
        state.project.timeline.some(({ id }) => id === state.selectedClipId)
      ) {
        event.preventDefault();
        state.remove(state.selectedClipId);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
