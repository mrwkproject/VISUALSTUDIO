import type { VisoProject } from '../types/project';
import { createId } from '../utils/id';
export const createProject=(name='Untitled Project'):VisoProject=>{const now=new Date().toISOString();return{version:1,projectId:createId(),name,createdAt:now,updatedAt:now,settings:{width:1080,height:1920,fps:30},assets:[],tracks:[{id:'video-1',name:'V1',kind:'video',locked:false,muted:false}],timeline:[]}};
export function serializeProject(project:VisoProject):string{return JSON.stringify({...project,updatedAt:new Date().toISOString()},null,2)}
export function deserializeProject(raw:string):VisoProject { const value:unknown=JSON.parse(raw); if(!value||typeof value!=='object'||!('version'in value)||(value as {version:number}).version!==1||!('assets'in value)||!Array.isArray((value as VisoProject).assets)||!Array.isArray((value as VisoProject).timeline)) throw new Error('Invalid or unsupported VISO project'); return value as VisoProject; }
