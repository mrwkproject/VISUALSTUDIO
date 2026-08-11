use crate::{
    jobs::{AnalysisRequest, AnalysisSnapshot, JobManager, JobStatus, TranscriptionRequest},
    media, process,
    render::RenderPlan,
};
use serde::Serialize;
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use tauri::{AppHandle, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionModelStatus {
    id: String,
    state: String,
    path: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionBackendStatus {
    available: bool,
    python_path: Option<String>,
    models_directory: String,
    models: Vec<TranscriptionModelStatus>,
    message: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    ffmpeg: bool,
    ffprobe: bool,
    ffmpeg_path: Option<String>,
    ffprobe_path: Option<String>,
    subtitles: bool,
}

fn available(name: &str) -> bool {
    Command::new(name)
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

#[tauri::command]
pub fn detect_tools() -> ToolStatus {
    let subtitles = Command::new("ffmpeg")
        .arg("-filters")
        .output()
        .is_ok_and(|output| {
            output.status.success()
                && filter_list_has_subtitles(&String::from_utf8_lossy(&output.stdout))
        });
    ToolStatus {
        ffmpeg: available("ffmpeg"),
        ffprobe: available("ffprobe"),
        ffmpeg_path: Some("ffmpeg".into()),
        ffprobe_path: Some("ffprobe".into()),
        subtitles,
    }
}

fn filter_list_has_subtitles(value: &str) -> bool {
    value
        .lines()
        .any(|line| line.split_whitespace().nth(1) == Some("subtitles"))
}

#[cfg(test)]
mod tests {
    use super::filter_list_has_subtitles;
    #[test]
    fn detects_exact_ffmpeg_subtitle_filter() {
        assert!(filter_list_has_subtitles(
            " T.C subtitles V->V Render text subtitles"
        ));
        assert!(!filter_list_has_subtitles(
            " T.C ass V->V Render ASS subtitles"
        ));
    }
}

#[tauri::command]
pub fn path_exists(path: String) -> bool {
    Path::new(&path).is_file()
}

fn has_extension(path: &Path, allowed: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            allowed
                .iter()
                .any(|item| extension.eq_ignore_ascii_case(item))
        })
}

fn validate_media_path(path: &str) -> Result<(), String> {
    let value = Path::new(path);
    if !value.is_file() {
        return Err("Media file does not exist".into());
    }
    if !has_extension(value, &["mp4", "mov", "mkv", "webm"]) {
        return Err("Unsupported media type".into());
    }
    Ok(())
}

#[tauri::command]
pub fn authorize_media(app: AppHandle, path: String) -> Result<(), String> {
    validate_media_path(&path)?;
    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn probe_media(app: AppHandle, path: String) -> Result<media::ProbeResult, String> {
    authorize_media(app, path.clone())?;
    media::probe(&path)
}

#[tauri::command]
pub fn read_project(path: String) -> Result<String, String> {
    if !has_extension(Path::new(&path), &["viso"]) {
        return Err("Project path must use the .viso extension".into());
    }
    fs::read_to_string(path).map_err(|error| format!("Unable to open project: {error}"))
}

#[tauri::command]
pub fn write_project_atomic(path: String, contents: String) -> Result<(), String> {
    let destination = Path::new(&path);
    if !has_extension(destination, &["viso"]) {
        return Err("Project path must use the .viso extension".into());
    }
    let value: serde_json::Value =
        serde_json::from_str(&contents).map_err(|_| "Refusing to write invalid project JSON")?;
    if value.get("version").and_then(|version| version.as_u64()) != Some(1) {
        return Err("Refusing to write an unsupported project version".into());
    }
    let parent = destination.parent().ok_or("Invalid project path")?;
    let file_name = destination
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Invalid project filename")?;
    let temporary = parent.join(format!(".{file_name}.tmp"));
    let mut file = fs::File::create(&temporary)
        .map_err(|error| format!("Unable to create temporary project: {error}"))?;
    file.write_all(contents.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|error| format!("Unable to write project safely: {error}"))?;
    fs::rename(&temporary, destination).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("Unable to replace project file: {error}")
    })
}

#[tauri::command]
pub async fn render_timeline(
    app: AppHandle,
    state: State<'_, process::RenderProcessState>,
    plan: RenderPlan,
) -> Result<(), String> {
    let app_handle = app.clone();
    let state_handle = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        process::run_render(&app_handle, &state_handle, plan)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn cancel_render(state: State<'_, process::RenderProcessState>) -> Result<(), String> {
    let state_handle = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state_handle.cancel_and_wait())
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn enqueue_analysis(
    state: State<'_, JobManager>,
    request: AnalysisRequest,
) -> Result<Vec<JobStatus>, String> {
    state.enqueue_pipeline(request)
}

#[tauri::command]
pub fn enqueue_proxy(
    state: State<'_, JobManager>,
    request: AnalysisRequest,
) -> Result<JobStatus, String> {
    state.enqueue_proxy(request)
}

#[tauri::command]
pub fn cancel_analysis_job(state: State<'_, JobManager>, job_id: String) -> Result<(), String> {
    state.cancel(&job_id)
}

#[tauri::command]
pub fn analysis_snapshot(
    app: AppHandle,
    state: State<'_, JobManager>,
    source_path: String,
) -> Result<AnalysisSnapshot, String> {
    let snapshot = state.snapshot(&source_path)?;
    for path in snapshot
        .poster_path
        .iter()
        .chain(snapshot.proxy_path.iter())
        .chain(
            snapshot
                .scenes
                .iter()
                .filter_map(|scene| scene.thumbnail_path.as_ref()),
        )
    {
        app.asset_protocol_scope()
            .allow_file(path)
            .map_err(|error| error.to_string())?;
    }
    Ok(snapshot)
}

#[tauri::command]
pub fn clear_analysis_cache(
    state: State<'_, JobManager>,
    source_path: String,
) -> Result<(), String> {
    state.clear(&source_path)
}

#[tauri::command]
pub fn enqueue_transcription(
    state: State<'_, JobManager>,
    request: TranscriptionRequest,
) -> Result<JobStatus, String> {
    state.enqueue_transcription(request)
}

fn models_directory(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("viso/models");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}

#[tauri::command]
pub fn transcription_status(app: AppHandle) -> Result<TranscriptionBackendStatus, String> {
    let root = models_directory(&app)?;
    let python = std::env::var("VISO_PYTHON").unwrap_or_else(|_| "python3".into());
    let available = Command::new(&python)
        .args(["-c", "import faster_whisper"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    let models = ["tiny", "base", "small", "medium"]
        .into_iter()
        .map(|id| {
            let path = root.join(id);
            let state = if !path.exists() {
                "not-installed"
            } else if path.join("config.json").is_file() && path.join("model.bin").is_file() {
                "installed"
            } else {
                "invalid"
            };
            TranscriptionModelStatus {
                id: id.into(),
                state: state.into(),
                path: path.exists().then(|| path.to_string_lossy().into_owned()),
            }
        })
        .collect();
    Ok(TranscriptionBackendStatus {
        available,
        python_path: available.then_some(python),
        models_directory: root.to_string_lossy().into_owned(),
        models,
        message: (!available).then(|| {
            "Install VISO's optional faster-whisper dependency; media never leaves this device."
                .into()
        }),
    })
}

fn copy_directory(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let target = destination.join(entry.file_name());
        if entry.file_type().map_err(|e| e.to_string())?.is_dir() {
            copy_directory(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn import_transcription_model(
    app: AppHandle,
    model_id: String,
    source_directory: String,
) -> Result<(), String> {
    if !matches!(model_id.as_str(), "tiny" | "base" | "small" | "medium") {
        return Err("Unsupported model identifier".into());
    }
    let source = Path::new(&source_directory);
    if !source.join("config.json").is_file() || !source.join("model.bin").is_file() {
        return Err("Selected directory is not a valid CTranslate2 Whisper model".into());
    }
    let root = models_directory(&app)?;
    let target = root.join(&model_id);
    if target.exists() {
        return Err("A model with this identifier already exists".into());
    }
    let temporary = root.join(format!(".{model_id}.importing"));
    if temporary.exists() {
        fs::remove_dir_all(&temporary).map_err(|e| e.to_string())?;
    }
    copy_directory(source, &temporary).inspect_err(|_| {
        let _ = fs::remove_dir_all(&temporary);
    })?;
    fs::rename(&temporary, &target).map_err(|e| {
        let _ = fs::remove_dir_all(&temporary);
        e.to_string()
    })
}

#[tauri::command]
pub fn write_subtitle_atomic(path: String, contents: String) -> Result<(), String> {
    let destination = Path::new(&path);
    if !has_extension(destination, &["srt", "vtt", "ass"]) {
        return Err("Subtitle path must use .srt, .vtt, or .ass".into());
    }
    let parent = destination.parent().ok_or("Invalid subtitle path")?;
    let temporary = parent.join(format!(
        ".{}.tmp",
        destination
            .file_name()
            .and_then(|v| v.to_str())
            .ok_or("Invalid subtitle filename")?
    ));
    let mut file = fs::File::create(&temporary).map_err(|e| e.to_string())?;
    file.write_all(contents.as_bytes())
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    fs::rename(&temporary, destination).map_err(|e| {
        let _ = fs::remove_file(&temporary);
        e.to_string()
    })
}
