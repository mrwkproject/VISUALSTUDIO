use crate::render::{build_ffmpeg_args, validate_plan, RenderPlan, RenderProgress};
use std::{
    collections::VecDeque,
    fs,
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Condvar, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

const STDERR_TAIL_LINES: usize = 80;

struct RenderArtifacts {
    video: PathBuf,
    subtitle: Option<PathBuf>,
    keep_video: bool,
}
impl Drop for RenderArtifacts {
    fn drop(&mut self) {
        if !self.keep_video {
            let _ = fs::remove_file(&self.video);
        }
        if let Some(path) = &self.subtitle {
            let _ = fs::remove_file(path);
        }
    }
}

#[derive(Clone, Default)]
pub struct RenderProcessState {
    running: Arc<(Mutex<bool>, Condvar)>,
    cancelled: Arc<AtomicBool>,
}

impl RenderProcessState {
    pub fn request_cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
    }

    pub fn cancel_and_wait(&self) -> Result<(), String> {
        self.request_cancel();
        let (running, condition) = &*self.running;
        let mut active = running.lock().map_err(|_| "Render state unavailable")?;
        while *active {
            active = condition
                .wait(active)
                .map_err(|_| "Render state unavailable")?;
        }
        Ok(())
    }
}

struct RunningGuard<'a>(&'a RenderProcessState);
impl Drop for RunningGuard<'_> {
    fn drop(&mut self) {
        let (running, condition) = &*self.0.running;
        if let Ok(mut running) = running.lock() {
            *running = false;
            condition.notify_all();
        }
        self.0.cancelled.store(false, Ordering::Release);
    }
}

pub fn run_render(
    app: &AppHandle,
    state: &RenderProcessState,
    plan: RenderPlan,
) -> Result<(), String> {
    validate_plan(&plan)?;
    {
        let mut running = state
            .running
            .0
            .lock()
            .map_err(|_| "Render state unavailable")?;
        if *running {
            return Err("An export is already running".into());
        }
        *running = true;
    }
    let _guard = RunningGuard(state);
    state.cancelled.store(false, Ordering::Release);
    emit_progress(app, "preparing", 0.0, plan.duration);

    let destination = Path::new(&plan.output_path);
    let parent = destination.parent().ok_or("Invalid export path")?;
    let token = uuid::Uuid::new_v4();
    let video_temp = parent.join(format!(".viso-{token}.rendering.mp4"));
    let subtitle_temp = plan
        .subtitle_ass
        .as_ref()
        .map(|_| parent.join(format!(".viso-{token}.captions.ass")));
    if let (Some(contents), Some(path)) = (&plan.subtitle_ass, &subtitle_temp) {
        fs::write(path, contents.as_bytes())
            .map_err(|e| format!("Unable to prepare subtitle file: {e}"))?;
    }
    let mut artifacts = RenderArtifacts {
        video: video_temp.clone(),
        subtitle: subtitle_temp.clone(),
        keep_video: false,
    };
    let mut execution_plan = plan.clone();
    execution_plan.output_path = video_temp.to_string_lossy().into_owned();

    let mut child = Command::new("ffmpeg")
        .args(build_ffmpeg_args(&execution_plan, subtitle_temp.as_deref()))
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "FFmpeg is not installed or not available in PATH")?;

    let stdout = child
        .stdout
        .take()
        .ok_or("Unable to read FFmpeg progress")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Unable to read FFmpeg diagnostics")?;
    let stderr_tail = Arc::new(Mutex::new(VecDeque::<String>::new()));
    let stderr_target = Arc::clone(&stderr_tail);
    let stderr_thread = thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Ok(mut tail) = stderr_target.lock() {
                if tail.len() == STDERR_TAIL_LINES {
                    tail.pop_front();
                }
                tail.push_back(line);
            }
        }
    });

    let (sender, receiver) = mpsc::channel();
    let stdout_thread = thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if sender.send(line).is_err() {
                break;
            }
        }
    });

    loop {
        if state.cancelled.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = stdout_thread.join();
            let _ = stderr_thread.join();
            return Err("Export cancelled".into());
        }
        match receiver.recv_timeout(Duration::from_millis(100)) {
            Ok(line) => {
                if let Some(value) = line.strip_prefix("out_time_us=") {
                    if let Ok(microseconds) = value.parse::<f64>() {
                        let processed = (microseconds / 1_000_000.0).min(plan.duration);
                        emit_progress(app, "rendering", processed, plan.duration);
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        if child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_some()
        {
            break;
        }
    }

    let status = child.wait().map_err(|error| error.to_string())?;
    let _ = stdout_thread.join();
    let _ = stderr_thread.join();
    if !status.success() {
        let details = stderr_tail
            .lock()
            .map(|tail| tail.iter().cloned().collect::<Vec<_>>().join("\n"))
            .unwrap_or_default();
        return Err(format!(
            "Export failed (FFmpeg exit code {}).\n\nTechnical details:\n{}",
            status
                .code()
                .map_or_else(|| "unknown".into(), |code| code.to_string()),
            details
        ));
    }
    emit_progress(app, "finalizing", plan.duration, plan.duration);
    fs::rename(&video_temp, destination)
        .map_err(|error| format!("Unable to promote completed export: {error}"))?;
    artifacts.keep_video = true;
    Ok(())
}

fn emit_progress(app: &AppHandle, phase: &'static str, processed: f64, total: f64) {
    let _ = app.emit(
        "render-progress",
        RenderProgress {
            phase,
            progress: if total > 0.0 {
                (processed / total).clamp(0.0, 1.0)
            } else {
                0.0
            },
            processed_seconds: processed,
            total_seconds: total,
        },
    );
}
