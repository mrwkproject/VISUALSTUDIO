import { open, save } from '@tauri-apps/plugin-dialog';
import { native } from '../../services/native';
import { deserializeProject, serializeProject } from '../../services/project';
import { useEditorStore } from '../../stores/editorStore';

const filters = [{ name: 'VISO Project', extensions: ['viso'] }];

export async function saveProject(saveAs = false): Promise<void> {
  const state = useEditorStore.getState();
  let path = state.projectPath;
  if (!path || saveAs) {
    path = await save({ defaultPath: `${state.project.name}.viso`, filters });
  }
  if (!path) return;
  await native.writeProjectAtomic(path, serializeProject(state.project));
  useEditorStore.getState().setProjectPath(path);
}

export async function openProject(): Promise<void> {
  const path = await open({ multiple: false, directory: false, filters });
  if (typeof path !== 'string') return;
  const project = deserializeProject(await native.readProject(path));
  project.assets = await Promise.all(
    project.assets.map(async (asset) => {
      const exists = await native.exists(asset.originalPath);
      if (exists) await native.authorizeMedia(asset.originalPath);
      return { ...asset, missing: !exists };
    }),
  );
  useEditorStore.getState().setProject(project, path);
}

export async function autosave(): Promise<void> {
  const state = useEditorStore.getState();
  if (!state.dirty || !state.projectPath) return;
  const autosavePath = state.projectPath.replace(/\.viso$/, '.autosave.viso');
  await native.writeProjectAtomic(
    autosavePath,
    serializeProject(state.project),
  );
}
