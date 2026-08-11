use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum RenderSegment {
    #[serde(rename = "media")]
    Media {
        timeline_start: f64,
        duration: f64,
        source_path: String,
        source_in: f64,
        has_audio: bool,
    },
    #[serde(rename = "gap")]
    Gap { timeline_start: f64, duration: f64 },
}

impl RenderSegment {
    fn timeline_start(&self) -> f64 {
        match self {
            Self::Media { timeline_start, .. } | Self::Gap { timeline_start, .. } => {
                *timeline_start
            }
        }
    }

    fn duration(&self) -> f64 {
        match self {
            Self::Media { duration, .. } | Self::Gap { duration, .. } => *duration,
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPlan {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub duration: f64,
    pub segments: Vec<RenderSegment>,
    #[serde(default)]
    pub subtitle_ass: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderProgress {
    pub phase: &'static str,
    pub progress: f64,
    pub processed_seconds: f64,
    pub total_seconds: f64,
}

pub fn validate_plan(plan: &RenderPlan) -> Result<(), String> {
    if plan.segments.is_empty() {
        return Err("Timeline is empty".into());
    }
    if plan.width == 0
        || plan.height == 0
        || !plan.fps.is_finite()
        || plan.fps <= 0.0
        || !plan.duration.is_finite()
        || plan.duration <= 0.0
    {
        return Err("Render plan has invalid output settings".into());
    }
    if !Path::new(&plan.output_path)
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mp4"))
    {
        return Err("Export path must use the .mp4 extension".into());
    }
    let mut cursor = 0.0;
    for segment in &plan.segments {
        if !segment.timeline_start().is_finite()
            || !segment.duration().is_finite()
            || segment.duration() <= 0.0
            || (segment.timeline_start() - cursor).abs() > 1e-5
        {
            return Err("Render segments must cover the timeline sequentially".into());
        }
        if let RenderSegment::Media {
            source_path,
            source_in,
            ..
        } = segment
        {
            let source = Path::new(source_path);
            let supported = source
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| {
                    ["mp4", "mov", "mkv", "webm"]
                        .iter()
                        .any(|item| extension.eq_ignore_ascii_case(item))
                });
            if !source.is_file() || !supported || !source_in.is_finite() || *source_in < 0.0 {
                return Err(format!("Missing or invalid source media: {source_path}"));
            }
        }
        cursor += segment.duration();
    }
    if (cursor - plan.duration).abs() > 1e-5 {
        return Err("Render plan duration does not match its segments".into());
    }
    if plan
        .subtitle_ass
        .as_ref()
        .is_some_and(|value| value.len() > 10 * 1024 * 1024)
    {
        return Err("Subtitle document exceeds safety limit".into());
    }
    Ok(())
}

fn escape_filter_path(path: &str) -> String {
    path.replace('\\', "\\\\")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

pub fn build_filter_graph(plan: &RenderPlan, subtitle_path: Option<&Path>) -> String {
    let mut graph = String::new();
    let mut input_index = 0;
    for (segment_index, segment) in plan.segments.iter().enumerate() {
        match segment {
            RenderSegment::Media {
                duration,
                has_audio,
                ..
            } => {
                graph.push_str(&format!(
                    "[{input_index}:v]scale={}:{}:force_original_aspect_ratio=decrease,pad={}:{}:(ow-iw)/2:(oh-ih)/2,fps={},trim=duration={duration},setpts=PTS-STARTPTS[v{segment_index}];",
                    plan.width, plan.height, plan.width, plan.height, plan.fps
                ));
                if *has_audio {
                    graph.push_str(&format!(
                        "[{input_index}:a]aresample=48000,atrim=duration={duration},asetpts=PTS-STARTPTS[a{segment_index}];"
                    ));
                } else {
                    graph.push_str(&silence_filter(segment_index, *duration));
                }
                input_index += 1;
            }
            RenderSegment::Gap { duration, .. } => {
                graph.push_str(&format!(
                    "color=c=black:s={}x{}:r={}:d={duration},setpts=PTS-STARTPTS[v{segment_index}];",
                    plan.width, plan.height, plan.fps
                ));
                graph.push_str(&silence_filter(segment_index, *duration));
            }
        }
    }
    for index in 0..plan.segments.len() {
        graph.push_str(&format!("[v{index}][a{index}]"));
    }
    if let Some(path) = subtitle_path {
        graph.push_str(&format!(
            "concat=n={}:v=1:a=1[basev][outa];[basev]subtitles='{}'[outv]",
            plan.segments.len(),
            escape_filter_path(&path.to_string_lossy())
        ));
    } else {
        graph.push_str(&format!(
            "concat=n={}:v=1:a=1[outv][outa]",
            plan.segments.len()
        ));
    }
    graph
}

fn silence_filter(index: usize, duration: f64) -> String {
    format!("anullsrc=r=48000:cl=stereo,atrim=duration={duration},asetpts=PTS-STARTPTS[a{index}];")
}

pub fn build_ffmpeg_args(plan: &RenderPlan, subtitle_path: Option<&Path>) -> Vec<String> {
    let mut args = vec!["-y".into()];
    for segment in &plan.segments {
        if let RenderSegment::Media {
            source_path,
            source_in,
            duration,
            ..
        } = segment
        {
            args.extend([
                "-ss".into(),
                source_in.to_string(),
                "-t".into(),
                duration.to_string(),
                "-i".into(),
                source_path.clone(),
            ]);
        }
    }
    args.extend([
        "-filter_complex".into(),
        build_filter_graph(plan, subtitle_path),
        "-map".into(),
        "[outv]".into(),
        "-map".into(),
        "[outa]".into(),
        "-c:v".into(),
        "libx264".into(),
        "-c:a".into(),
        "aac".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-r".into(),
        plan.fps.to_string(),
        "-movflags".into(),
        "+faststart".into(),
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        plan.output_path.clone(),
    ]);
    args
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, process::Command};

    fn plan(segments: Vec<RenderSegment>, duration: f64) -> RenderPlan {
        RenderPlan {
            output_path: "/tmp/out.mp4".into(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            duration,
            segments,
            subtitle_ass: None,
        }
    }

    #[test]
    fn graph_contains_media_and_gap_sources() {
        let graph = build_filter_graph(
            &plan(
                vec![
                    RenderSegment::Media {
                        timeline_start: 0.0,
                        duration: 2.0,
                        source_path: "/tmp/source.mp4".into(),
                        source_in: 1.0,
                        has_audio: true,
                    },
                    RenderSegment::Gap {
                        timeline_start: 2.0,
                        duration: 2.0,
                    },
                ],
                4.0,
            ),
            None,
        );
        assert!(graph.contains("[0:v]scale=1920:1080"));
        assert!(graph.contains("color=c=black:s=1920x1080:r=30:d=2"));
        assert!(graph.contains("concat=n=2:v=1:a=1"));
    }

    #[test]
    fn arguments_use_machine_readable_progress() {
        let args = build_ffmpeg_args(
            &plan(
                vec![RenderSegment::Gap {
                    timeline_start: 0.0,
                    duration: 1.0,
                }],
                1.0,
            ),
            None,
        );
        assert!(args.windows(2).any(|pair| pair == ["-progress", "pipe:1"]));
        assert!(args.contains(&"libx264".to_string()));
        assert!(args.contains(&"aac".to_string()));
    }

    #[test]
    fn ffmpeg_preserves_two_second_gap_when_available() {
        if Command::new("ffmpeg").arg("-version").output().is_err()
            || Command::new("ffprobe").arg("-version").output().is_err()
        {
            eprintln!("Skipping FFmpeg integration smoke test: tools unavailable");
            return;
        }
        let folder = std::env::temp_dir().join(format!("viso-render-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&folder);
        let source = folder.join("source.mp4");
        let output = folder.join("output.mp4");
        let generated = Command::new("ffmpeg")
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=red:s=64x64:r=30:d=2",
                "-pix_fmt",
                "yuv420p",
                source.to_str().unwrap(),
            ])
            .output()
            .expect("generate synthetic source");
        assert!(generated.status.success());

        let value = plan(
            vec![
                RenderSegment::Media {
                    timeline_start: 0.0,
                    duration: 2.0,
                    source_path: source.to_string_lossy().into_owned(),
                    source_in: 0.0,
                    has_audio: false,
                },
                RenderSegment::Gap {
                    timeline_start: 2.0,
                    duration: 2.0,
                },
                RenderSegment::Media {
                    timeline_start: 4.0,
                    duration: 2.0,
                    source_path: source.to_string_lossy().into_owned(),
                    source_in: 0.0,
                    has_audio: false,
                },
            ],
            6.0,
        );
        let rendered = Command::new("ffmpeg")
            .args(build_ffmpeg_args(
                &RenderPlan {
                    output_path: output.to_string_lossy().into_owned(),
                    width: 64,
                    height: 64,
                    ..value
                },
                None,
            ))
            .output()
            .expect("render timeline");
        assert!(
            rendered.status.success(),
            "{}",
            String::from_utf8_lossy(&rendered.stderr)
        );
        let duration = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                output.to_str().unwrap(),
            ])
            .output()
            .expect("probe output");
        let seconds: f64 = String::from_utf8_lossy(&duration.stdout)
            .trim()
            .parse()
            .expect("duration number");
        assert!((seconds - 6.0).abs() < 0.15, "actual duration: {seconds}");
        let _ = fs::remove_dir_all(folder);
    }

    #[test]
    fn burn_in_uses_subtitle_file_without_interpolating_cue_text() {
        let mut value = plan(
            vec![RenderSegment::Gap {
                timeline_start: 0.0,
                duration: 1.0,
            }],
            1.0,
        );
        value.subtitle_ass = Some("Dialogue: malicious;[text]".into());
        let args = build_ffmpeg_args(&value, Some(Path::new("/tmp/captions.ass")));
        let graph = args
            .windows(2)
            .find(|pair| pair[0] == "-filter_complex")
            .unwrap()[1]
            .clone();
        assert!(graph.contains("subtitles='/tmp/captions.ass'"));
        assert!(!graph.contains("malicious"));
    }

    #[test]
    fn ffmpeg_burns_tiny_ass_when_filter_is_available() {
        let filters = match Command::new("ffmpeg").arg("-filters").output() {
            Ok(value) => value,
            Err(_) => return,
        };
        if !String::from_utf8_lossy(&filters.stdout)
            .lines()
            .any(|line| line.split_whitespace().nth(1) == Some("subtitles"))
        {
            eprintln!("Skipping burn-in smoke test: subtitles filter unavailable");
            return;
        }
        let folder =
            std::env::temp_dir().join(format!("viso-subtitle-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&folder).unwrap();
        let ass = folder.join("captions.ass");
        let output = folder.join("burned.mp4");
        fs::write(&ass, "[Script Info]\nScriptType: v4.00+\nPlayResX: 64\nPlayResY: 64\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: clean,Arial,12,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,5,5,5,1\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\nDialogue: 0,0:00:00.00,0:00:00.80,clean,,0,0,0,,Halo 世界\n").unwrap();
        let value = RenderPlan {
            output_path: output.to_string_lossy().into_owned(),
            width: 64,
            height: 64,
            fps: 24.0,
            duration: 1.0,
            segments: vec![RenderSegment::Gap {
                timeline_start: 0.0,
                duration: 1.0,
            }],
            subtitle_ass: Some(String::new()),
        };
        let rendered = Command::new("ffmpeg")
            .args(build_ffmpeg_args(&value, Some(&ass)))
            .output()
            .unwrap();
        assert!(
            rendered.status.success(),
            "{}",
            String::from_utf8_lossy(&rendered.stderr)
        );
        assert!(fs::metadata(&output).is_ok_and(|metadata| metadata.len() > 0));
        let _ = fs::remove_dir_all(folder);
    }
}
