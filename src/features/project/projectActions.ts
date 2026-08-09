import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { deserializeProject, serializeProject } from '../../services/project';
import { native } from '../../services/native';
import { useEditorStore } from '../../stores/editorStore';
const filters=[{name:'VISO Project',extensions:['viso']}];
export async function saveProject(saveAs=false){const s=useEditorStore.getState();let path=s.projectPath;if(!path||saveAs)path=await save({defaultPath:`${s.project.name}.viso`,filters});if(!path)return;await writeTextFile(path,serializeProject(s.project));s.setProjectPath(path)}
export async function openProject(){const path=await open({multiple:false,directory:false,filters});if(typeof path!=='string')return;const project=deserializeProject(await readTextFile(path));project.assets=await Promise.all(project.assets.map(async a=>({...a,missing:!(await native.exists(a.originalPath))})));useEditorStore.getState().setProject(project,path)}
export async function autosave(){const s=useEditorStore.getState();if(!s.dirty||!s.projectPath)return;await writeTextFile(s.projectPath.replace(/\.viso$/,'.autosave.viso'),serializeProject(s.project))}
