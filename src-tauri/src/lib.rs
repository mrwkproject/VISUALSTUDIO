mod commands;
mod media;
mod process;
mod render;

use process::RenderProcessState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(RenderProcessState::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::detect_tools,
            commands::path_exists,
            commands::probe_media,
            commands::authorize_media,
            commands::read_project,
            commands::write_project_atomic,
            commands::render_timeline,
            commands::cancel_render,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VISO");
}
