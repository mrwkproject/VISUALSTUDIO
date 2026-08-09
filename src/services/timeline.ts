import type { TimelineClip, VisoProject } from '../types/project';
import { createId } from '../utils/id';
const EPSILON=1e-6;
export function validateClip(clip:TimelineClip):boolean { return clip.sourceIn>=0&&clip.sourceOut>clip.sourceIn+EPSILON&&clip.timelineStart>=0&&Math.abs(clip.duration-(clip.sourceOut-clip.sourceIn))<EPSILON; }
export function addClip(project:VisoProject,assetId:string,trackId:string):TimelineClip { const asset=project.assets.find(a=>a.id===assetId); if(!asset) throw new Error('Media asset not found'); const end=project.timeline.filter(c=>c.trackId===trackId).reduce((m,c)=>Math.max(m,c.timelineStart+c.duration),0); return {id:createId(),assetId,sourceIn:0,sourceOut:asset.duration,timelineStart:end,duration:asset.duration,trackId}; }
export function moveClip(clip:TimelineClip,start:number):TimelineClip { return {...clip,timelineStart:Math.max(0,start)}; }
export function trimClip(clip:TimelineClip,sourceIn:number,sourceOut:number):TimelineClip { const next={...clip,sourceIn,sourceOut,duration:sourceOut-sourceIn}; if(!validateClip(next)) throw new Error('Invalid clip range'); return next; }
export function splitClip(clip:TimelineClip,at:number):[TimelineClip,TimelineClip] { const offset=at-clip.timelineStart; if(offset<=EPSILON||offset>=clip.duration-EPSILON) throw new Error('Playhead must be inside the clip'); const sourceSplit=clip.sourceIn+offset; return [{...clip,id:createId(),sourceOut:sourceSplit,duration:offset},{...clip,id:createId(),sourceIn:sourceSplit,timelineStart:at,duration:clip.sourceOut-sourceSplit}]; }
export function projectDuration(clips:TimelineClip[]):number { return clips.reduce((m,c)=>Math.max(m,c.timelineStart+c.duration),0); }
