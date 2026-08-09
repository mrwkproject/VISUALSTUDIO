import { invoke } from '@tauri-apps/api/core';
import { convertFileSrc } from '@tauri-apps/api/core';
import type { ProbeResult, RenderPlan, ToolStatus } from '../types/project';
export const isTauri=()=>('__TAURI_INTERNALS__' in window);
export const native={status:():Promise<ToolStatus>=>invoke('detect_tools'),probe:(path:string):Promise<ProbeResult>=>invoke('probe_media',{path}),exists:(path:string):Promise<boolean>=>invoke('path_exists',{path}),render:(plan:RenderPlan):Promise<void>=>invoke('render_timeline',{plan}),cancel:():Promise<void>=>invoke('cancel_render'),previewUrl:(path:string)=>isTauri()?convertFileSrc(path):path};
