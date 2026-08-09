import type { RenderPlan, VisoProject } from '../types/project';
import { calculateTimelineSegments, projectDuration } from './timeline';

export function createRenderPlan(
  project: VisoProject,
  outputPath: string,
): RenderPlan {
  if (!project.timeline.length) throw new Error('Timeline is empty');
  const segments = calculateTimelineSegments(project);
  return {
    outputPath,
    width: project.settings.width,
    height: project.settings.height,
    fps: project.settings.fps,
    duration: projectDuration(project.timeline),
    segments,
  };
}
