export interface ProjectSettings { width:number; height:number; fps:number }
export interface MediaAsset { id:string; originalPath:string; filename:string; duration:number; width:number; height:number; fps:number; codec:string; audioCodec:string|null; fileSize:number; importedAt:string; missing?:boolean }
export interface Track { id:string; name:string; kind:'video'|'audio'; locked:boolean; muted:boolean }
export interface TimelineClip { id:string; assetId:string; sourceIn:number; sourceOut:number; timelineStart:number; duration:number; trackId:string }
export interface VisoProject { version:1; projectId:string; name:string; createdAt:string; updatedAt:string; settings:ProjectSettings; assets:MediaAsset[]; tracks:Track[]; timeline:TimelineClip[] }
export interface ToolStatus { ffmpeg:boolean; ffprobe:boolean; ffmpegPath?:string; ffprobePath?:string }
export interface ProbeResult { duration:number; width:number; height:number; fps:number; codec:string; audioCodec:string|null; fileSize:number }
export interface RenderPlanClip { sourcePath:string; sourceIn:number; duration:number; hasAudio:boolean }
export interface RenderPlan { outputPath:string; width:number; height:number; fps:number; clips:RenderPlanClip[] }
