mod cache;
mod commands;
mod jobs;
mod media;
mod process;
mod render;

use process::RenderProcessState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(RenderProcessState::default())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let root = app
                .path()
                .app_cache_dir()
                .map_err(|error| error.to_string())?;
            let cache = cache::AnalysisCache::new(root)?;
            app.manage(jobs::JobManager::new(cache, app.handle().clone()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::detect_tools,
            commands::path_exists,
            commands::probe_media,
            commands::authorize_media,
            commands::read_project,
            commands::write_project_atomic,
            commands::render_timeline,
            commands::cancel_render,
            commands::enqueue_analysis,
            commands::enqueue_proxy,
            commands::cancel_analysis_job,
            commands::analysis_snapshot,
            commands::clear_analysis_cache,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VISO");
}
