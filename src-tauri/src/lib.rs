use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use walkdir::WalkDir;

const VIDEO_EXTENSIONS: &[&str] = &["mkv", "mp4", "webm", "mov", "avi", "m4v", "ts", "hevc"];
const AD_HOST_BLOCKLIST: &[&str] = &[
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "taboola.com",
    "outbrain.com",
    "popads.net",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalVideoItem {
    pub id: i64,
    pub path: String,
    pub title: String,
    pub folder: String,
    pub size_bytes: u64,
    pub resume_sec: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MpvPlaybackConfig {
    pub hwdec: String,          // "d3d11va" | "dxva2" | "vulkan" | "auto-safe"
    pub vo: String,             // "gpu-next"
    pub hdr_compute_peak: bool, // 4K/HDR tone mapping
    pub sub_ass: bool,          // libass ASS/SSA subtitle rendering
    pub audio_track_id: Option<i32>,
    pub subtitle_track_id: Option<i32>,
}

impl Default for MpvPlaybackConfig {
    fn default() -> Self {
        Self {
            hwdec: "d3d11va".to_string(),
            vo: "gpu-next".to_string(),
            hdr_compute_peak: true,
            sub_ass: true,
            audio_track_id: None,
            subtitle_track_id: None,
        }
    }
}

pub struct DesktopState {
    pub db: Mutex<Connection>,
    pub mpv_config: Mutex<MpvPlaybackConfig>,
    pub active_video_path: Mutex<Option<String>>,
}

fn init_sqlite_library(app_data_dir: &Path) -> Result<Connection, String> {
    std::fs::create_dir_all(app_data_dir).map_err(|e| e.to_string())?;
    let db_path = app_data_dir.join("mica_local_media.sqlite3");
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_videos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            folder TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            resume_sec REAL NOT NULL DEFAULT 0.0,
            indexed_at INTEGER NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

#[tauri::command]
fn library_scan_folder(
    folder_path: String,
    state: State<'_, DesktopState>,
) -> Result<usize, String> {
    let root = PathBuf::from(&folder_path);
    if !root.exists() || !root.is_dir() {
        return Err("Selected folder does not exist.".to_string());
    }

    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut inserted = 0usize;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    for entry in WalkDir::new(&root).max_depth(6).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_lowercase())
            .unwrap_or_default();
        if !VIDEO_EXTENSIONS.contains(&ext.as_str()) {
            continue;
        }
        let title = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .to_string();
        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let full_path = path.to_string_lossy().to_string();

        let _ = conn.execute(
            "INSERT INTO local_videos (path, title, folder, size_bytes, indexed_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(path) DO UPDATE SET size_bytes = excluded.size_bytes, indexed_at = excluded.indexed_at",
            params![full_path, title, folder_path, size_bytes as i64, now],
        );
        inserted += 1;
    }

    Ok(inserted)
}

#[tauri::command]
fn library_list_videos(state: State<'_, DesktopState>) -> Result<Vec<LocalVideoItem>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, path, title, folder, size_bytes, resume_sec
             FROM local_videos ORDER BY title ASC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(LocalVideoItem {
                id: row.get(0)?,
                path: row.get(1)?,
                title: row.get(2)?,
                folder: row.get(3)?,
                size_bytes: row.get::<_, i64>(4)? as u64,
                resume_sec: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(rows.flatten().collect())
}

#[tauri::command]
fn mpv_open_media(
    file_path: String,
    config: Option<MpvPlaybackConfig>,
    state: State<'_, DesktopState>,
) -> Result<MpvPlaybackConfig, String> {
    let media_path = PathBuf::from(&file_path);
    if !media_path.exists() || !media_path.is_file() {
        return Err("Local media file not found.".to_string());
    }
    let next_cfg = config.unwrap_or_default();
    {
        let mut cfg_guard = state.mpv_config.lock().map_err(|_| "MPV lock error")?;
        *cfg_guard = next_cfg.clone();
    }
    {
        let mut path_guard = state.active_video_path.lock().map_err(|_| "MPV lock error")?;
        *path_guard = Some(file_path);
    }
    // Native libmpv (FFmpeg + D3D11/DXVA2/Vulkan + libass) handle attaches here
    // when compiled with `--features native-libmpv` and bundled `libmpv-2.dll`.
    Ok(next_cfg)
}

#[tauri::command]
fn mpv_select_tracks(
    audio_track_id: Option<i32>,
    subtitle_track_id: Option<i32>,
    state: State<'_, DesktopState>,
) -> Result<MpvPlaybackConfig, String> {
    let mut cfg = state.mpv_config.lock().map_err(|_| "MPV lock error")?;
    cfg.audio_track_id = audio_track_id;
    cfg.subtitle_track_id = subtitle_track_id;
    Ok(cfg.clone())
}

#[tauri::command]
fn open_shield_pip_window(app: AppHandle, target_url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&target_url).map_err(|_| "Invalid URL")?;
    if parsed.scheme() != "https" {
        return Err("Shield PiP window only allows HTTPS URLs.".to_string());
    }

    if let Some(existing) = app.get_webview_window("shield-pip") {
        let _ = existing.set_focus();
        return Ok(());
    }

    WebviewWindowBuilder::new(&app, "shield-pip", WebviewUrl::External(parsed))
        .title("MICA Shield PiP")
        .inner_size(480.0, 270.0)
        .always_on_top(true)
        .resizable(true)
        .on_navigation(|url| {
            let host = url.host_str().unwrap_or_default().to_lowercase();
            !AD_HOST_BLOCKLIST
                .iter()
                .any(|blocked| host == *blocked || host.ends_with(&format!(".{blocked}")))
        })
        .build()
        .map_err(|e| e.to_string())?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let conn = init_sqlite_library(&data_dir)?;
            app.manage(DesktopState {
                db: Mutex::new(conn),
                mpv_config: Mutex::new(MpvPlaybackConfig::default()),
                active_video_path: Mutex::new(None),
            });

            // Windows System Tray integration
            let show_item = MenuItem::with_id(app, "show", "Show MICA", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit MICA", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .menu(&tray_menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library_scan_folder,
            library_list_videos,
            mpv_open_media,
            mpv_select_tracks,
            open_shield_pip_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running MICA desktop application");
}
