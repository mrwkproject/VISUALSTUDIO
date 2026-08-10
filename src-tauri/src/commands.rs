use crate::{media, process, render::RenderPlan};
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
pub struct ToolStatus {
    ffmpeg: bool,
    ffprobe: bool,
    ffmpeg_path: Option<String>,
    ffprobe_path: Option<String>,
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
    ToolStatus {
        ffmpeg: available("ffmpeg"),
        ffprobe: available("ffprobe"),
        ffmpeg_path: Some("ffmpeg".into()),
        ffprobe_path: Some("ffprobe".into()),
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
