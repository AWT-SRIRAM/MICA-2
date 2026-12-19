mod shield_engine;
mod thumbs;
mod transcribe;
mod vlc_engine;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use shield_engine::{ShieldEngine, ShieldStats, SHIELD_COSMETIC_SCRIPT};
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, PlatformConfig};
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use vlc_engine::{VlcController, VlcStateSnapshot};
use walkdir::WalkDir;

const VIDEO_EXTENSIONS: &[&str] = &["mkv", "mp4", "webm", "mov", "avi", "m4v", "ts", "hevc"];
const AUDIO_EXTENSIONS: &[&str] = &["flac", "mp3", "wav", "m4a", "opus", "aac", "ogg"];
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
    pub thumb_path: Option<String>,
    pub duration_sec: f64,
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
            hwdec: "d3d11va,dxva2-copy,vulkan,auto-safe".to_string(),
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
    pub active_video_path: Arc<Mutex<Option<String>>>,
    pub stream_port: u16,
    pub vlc: VlcController,
    pub shield: Arc<ShieldEngine>,
    pub smtc: Mutex<Option<MediaControls>>,
    pub launch_file: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MpvOpenResponse {
    pub config: MpvPlaybackConfig,
    pub stream_url: String,
}

fn guess_video_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("mkv") => "video/x-matroska",
        Some("avi") => "video/x-msvideo",
        Some("ts") => "video/mp2t",
        _ => "application/octet-stream",
    }
}

fn start_local_video_server(active_video: Arc<Mutex<Option<String>>>) -> u16 {
    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(_) => return 0,
    };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(0);
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let active = Arc::clone(&active_video);
            std::thread::spawn(move || {
                let mut stream = stream;
                let mut reader = BufReader::new(match stream.try_clone() {
                    Ok(s) => s,
                    Err(_) => return,
                });
                let mut request_line = String::new();
                if reader.read_line(&mut request_line).is_err() {
                    return;
                }
                let is_head = request_line.starts_with("HEAD ");
                let mut range_header: Option<String> = None;
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).is_err() || line.trim().is_empty() {
                        break;
                    }
                    let lower = line.to_ascii_lowercase();
                    if let Some(rest) = lower.strip_prefix("range:") {
                        range_header = Some(rest.trim().to_string());
                    }
                }
                let video_path = active.lock().ok().and_then(|g| g.clone());
                let Some(path_str) = video_path else {
                    let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
                    return;
                };
                let path = PathBuf::from(&path_str);
                let mut file = match File::open(&path) {
                    Ok(f) => f,
                    Err(_) => {
                        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
                        return;
                    }
                };
                let total = match file.metadata() {
                    Ok(m) => m.len(),
                    Err(_) => return,
                };
                let mime = guess_video_mime(&path);
                let mut start: u64 = 0;
                let mut end: u64 = total.saturating_sub(1);
                let mut partial = false;
                if let Some(r) = range_header {
                    if let Some(spec) = r.strip_prefix("bytes=") {
                        let parts: Vec<&str> = spec.split('-').collect();
                        if let Some(s) = parts.first().and_then(|v| v.parse::<u64>().ok()) {
                            start = s.min(total.saturating_sub(1));
                            if let Some(e) = parts.get(1).and_then(|v| v.parse::<u64>().ok()) {
                                end = e.min(total.saturating_sub(1));
                            }
                            if end >= start {
                                partial = true;
                            }
                        }
                    }
                }
                let len = if total == 0 { 0 } else { end - start + 1 };
                let headers = if partial {
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{total}\r\nContent-Length: {len}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
                    )
                } else {
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nAccept-Ranges: bytes\r\nContent-Length: {total}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
                    )
                };
                if stream.write_all(headers.as_bytes()).is_err() || is_head {
                    return;
                }
                if file.seek(SeekFrom::Start(start)).is_err() {
                    return;
                }
                let mut remaining = len;
                let mut buf = [0u8; 65536];
                while remaining > 0 {
                    let to_read = remaining.min(buf.len() as u64) as usize;
                    match file.read(&mut buf[..to_read]) {
                        Ok(0) => break,
                        Ok(n) => {
                            if stream.write_all(&buf[..n]).is_err() {
                                break;
                            }
                            remaining -= n as u64;
                        }
                        Err(_) => break,
                    }
                }
            });
        }
    });
    port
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
            indexed_at INTEGER NOT NULL,
            thumb_path TEXT,
            duration_sec REAL NOT NULL DEFAULT 0.0
        );
        CREATE TABLE IF NOT EXISTS authorized_folders (
            path TEXT PRIMARY KEY,
            granted_at INTEGER NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;
    let _ = conn.execute("ALTER TABLE local_videos ADD COLUMN thumb_path TEXT", []);
    let _ = conn.execute(
        "ALTER TABLE local_videos ADD COLUMN duration_sec REAL NOT NULL DEFAULT 0.0",
        [],
    );
    Ok(conn)
}

fn decode_percent_uri(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn clean_input_path(raw: &str) -> PathBuf {
    let mut s = raw.trim();
    if (s.starts_with('"') && s.ends_with('"') && s.len() >= 2)
        || (s.starts_with('\'') && s.ends_with('\'') && s.len() >= 2)
    {
        s = &s[1..s.len() - 1];
    }
    let decoded = if s.to_ascii_lowercase().starts_with("file:///") {
        let stripped = &s[8..];
        let unescaped = decode_percent_uri(stripped);
        #[cfg(windows)]
        {
            unescaped.replace('/', "\\")
        }
        #[cfg(not(windows))]
        {
            format!("/{unescaped}")
        }
    } else {
        s.to_string()
    };
    PathBuf::from(decoded.trim())
}

fn is_supported_media_arg(raw: &str) -> Option<String> {
    if raw.trim().starts_with('-') {
        return None;
    }
    let path = clean_input_path(raw);
    if !path.is_file() {
        return None;
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if VIDEO_EXTENSIONS.contains(&ext.as_str()) || AUDIO_EXTENSIONS.contains(&ext.as_str()) {
        Some(path.to_string_lossy().to_string())
    } else {
        None
    }
}

fn scan_folder_inner(conn: &Connection, folder_path: &str) -> Result<usize, String> {
    let root = PathBuf::from(folder_path);
    if !root.exists() || !root.is_dir() {
        return Err("Selected folder does not exist.".to_string());
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let _ = conn.execute(
        "INSERT INTO authorized_folders (path, granted_at) VALUES (?1, ?2)
         ON CONFLICT(path) DO UPDATE SET granted_at = excluded.granted_at",
        params![folder_path, now],
    );
    let mut inserted = 0usize;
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
fn library_scan_folder(
    folder_path: String,
    state: State<'_, DesktopState>,
) -> Result<usize, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    scan_folder_inner(&conn, &folder_path)
}

#[tauri::command]
fn library_list_videos(state: State<'_, DesktopState>) -> Result<Vec<LocalVideoItem>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, path, title, folder, size_bytes, resume_sec, thumb_path, duration_sec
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
                thumb_path: row.get(6)?,
                duration_sec: row.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(rows.flatten().collect())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionState {
    pub default_videos_dir: Option<String>,
    pub authorized_folders: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GrantVideosResponse {
    pub folder_path: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolvedLocalPath {
    pub kind: String,
    pub video: Option<LocalVideoItem>,
    pub path: Option<String>,
    pub title: Option<String>,
    pub folder_path: Option<String>,
    pub count: Option<usize>,
}

#[tauri::command]
fn library_get_permission_state(state: State<'_, DesktopState>) -> Result<PermissionState, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare("SELECT path FROM authorized_folders ORDER BY granted_at DESC")
        .map_err(|e| e.to_string())?;
    let folders: Vec<String> = stmt
        .query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .flatten()
        .collect();
    let default_videos_dir = dirs::video_dir().map(|p| p.to_string_lossy().to_string());
    Ok(PermissionState {
        default_videos_dir,
        authorized_folders: folders,
    })
}

#[tauri::command]
fn library_grant_default_videos_folder(
    state: State<'_, DesktopState>,
) -> Result<GrantVideosResponse, String> {
    let videos_dir = dirs::video_dir()
        .filter(|p| p.is_dir())
        .ok_or_else(|| "Default Videos folder not found on this PC.".to_string())?;
    let folder_path = videos_dir.to_string_lossy().to_string();
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let count = scan_folder_inner(&conn, &folder_path)?;
    Ok(GrantVideosResponse { folder_path, count })
}

#[tauri::command]
async fn library_get_video_thumbnail(
    app: AppHandle,
    video_id: i64,
    video_path: String,
    state: State<'_, DesktopState>,
) -> Result<Option<String>, String> {
    let thumb_dir = app
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("thumbs");
    let vpath_clone = video_path.clone();
    let extracted = tokio::task::spawn_blocking(move || {
        thumbs::extract_video_thumbnail(&vpath_clone, &thumb_dir)
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Some(ref tp) = extracted {
        if let Ok(conn) = state.db.lock() {
            let _ = conn.execute(
                "UPDATE local_videos SET thumb_path = ?1 WHERE id = ?2",
                params![tp, video_id],
            );
        }
    }
    Ok(extracted)
}

#[tauri::command]
fn resolve_local_path(
    app: AppHandle,
    raw_path: String,
    state: State<'_, DesktopState>,
) -> Result<ResolvedLocalPath, String> {
    let path = clean_input_path(&raw_path);
    if !path.exists() {
        return Err("Path not found on this PC.".to_string());
    }
    let full_path = path.to_string_lossy().to_string();
    if path.is_dir() {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let count = scan_folder_inner(&conn, &full_path)?;
        return Ok(ResolvedLocalPath {
            kind: "folder".to_string(),
            video: None,
            path: None,
            title: None,
            folder_path: Some(full_path),
            count: Some(count),
        });
    }

    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .to_string();

    if AUDIO_EXTENSIONS.contains(&ext.as_str()) {
        return Ok(ResolvedLocalPath {
            kind: "audio".to_string(),
            video: None,
            path: Some(full_path),
            title: Some(title),
            folder_path: None,
            count: None,
        });
    }

    if !VIDEO_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Unsupported file format.".to_string());
    }

    let folder = path
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let thumb_dir = app
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("thumbs");
    let thumb_path = thumbs::extract_video_thumbnail(&full_path, &thumb_dir);

    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "INSERT INTO local_videos (path, title, folder, size_bytes, indexed_at, thumb_path)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(path) DO UPDATE SET size_bytes = excluded.size_bytes, indexed_at = excluded.indexed_at, thumb_path = COALESCE(excluded.thumb_path, local_videos.thumb_path)",
        params![full_path, title, folder, size_bytes as i64, now, thumb_path],
    )
    .map_err(|e| e.to_string())?;

    let video = conn
        .query_row(
            "SELECT id, path, title, folder, size_bytes, resume_sec, thumb_path, duration_sec
             FROM local_videos WHERE path = ?1",
            params![full_path],
            |row| {
                Ok(LocalVideoItem {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    title: row.get(2)?,
                    folder: row.get(3)?,
                    size_bytes: row.get::<_, i64>(4)? as u64,
                    resume_sec: row.get(5)?,
                    thumb_path: row.get(6)?,
                    duration_sec: row.get(7)?,
                })
            },
        )
        .map_err(|e| e.to_string())?;

    Ok(ResolvedLocalPath {
        kind: "video".to_string(),
        video: Some(video),
        path: None,
        title: None,
        folder_path: None,
        count: None,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalSubtitleItem {
    pub path: String,
    pub name: String,
    pub format: String,
}

#[tauri::command]
fn library_save_resume(
    video_id: i64,
    resume_sec: f64,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "UPDATE local_videos SET resume_sec = ?1 WHERE id = ?2",
        params![resume_sec.max(0.0), video_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn library_find_subtitles(video_path: String) -> Result<Vec<LocalSubtitleItem>, String> {
    let vpath = PathBuf::from(&video_path);
    let Some(parent) = vpath.parent() else {
        return Ok(Vec::new());
    };
    let stem = vpath
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let sub_exts = ["srt", "vtt", "ass", "ssa"];
    let mut dirs = vec![parent.to_path_buf()];
    let subs_sub = parent.join("Subs");
    if subs_sub.is_dir() {
        dirs.push(subs_sub);
    }
    let subtitles_sub = parent.join("Subtitles");
    if subtitles_sub.is_dir() {
        dirs.push(subtitles_sub);
    }

    let mut found = Vec::new();
    for dir in dirs {
        for entry in WalkDir::new(&dir).max_depth(2).into_iter().flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let p = entry.path();
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_lowercase())
                .unwrap_or_default();
            if !sub_exts.contains(&ext.as_str()) {
                continue;
            }
            let name = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Subtitle")
                .to_string();
            let name_lower = name.to_lowercase();
            // Prioritize subtitles matching video stem or inside Subs/ folder
            if !stem.is_empty() && !name_lower.contains(&stem) && dir == parent {
                continue;
            }
            found.push(LocalSubtitleItem {
                path: p.to_string_lossy().to_string(),
                name,
                format: ext,
            });
        }
    }
    Ok(found)
}

#[tauri::command]
fn library_read_subtitle(subtitle_path: String) -> Result<String, String> {
    let path = PathBuf::from(&subtitle_path);
    if !path.exists() || !path.is_file() {
        return Err("Subtitle file not found.".to_string());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() > 10 * 1024 * 1024 {
        return Err("Subtitle file exceeds 10MB limit.".to_string());
    }
    // Handle UTF-16 LE / BE BOM if present, otherwise UTF-8 lossy
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return Ok(String::from_utf16_lossy(&u16s));
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return Ok(String::from_utf16_lossy(&u16s));
    }
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

#[tauri::command]
fn mpv_open_media(
    file_path: String,
    config: Option<MpvPlaybackConfig>,
    state: State<'_, DesktopState>,
) -> Result<MpvOpenResponse, String> {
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
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let stream_url = format!("http://127.0.0.1:{}/stream?t={ts}", state.stream_port);
    Ok(MpvOpenResponse {
        config: next_cfg,
        stream_url,
    })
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
fn vlc_open(
    app: AppHandle,
    path_or_url: String,
    hwdec: Option<String>,
    resume_sec: Option<f64>,
    state: State<'_, DesktopState>,
) -> Result<VlcStateSnapshot, String> {
    #[cfg(windows)]
    let parent_hwnd = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize)
        .unwrap_or(0);
    #[cfg(not(windows))]
    let parent_hwnd = {
        let _ = app;
        0isize
    };
    let resume_ms = ((resume_sec.unwrap_or(0.0)) * 1000.0) as i64;
    state
        .vlc
        .open(parent_hwnd, &path_or_url, hwdec.as_deref().unwrap_or("d3d11va"), resume_ms)
}

#[tauri::command]
fn vlc_command(
    cmd: String,
    arg_str: Option<String>,
    arg_num: Option<f64>,
    state: State<'_, DesktopState>,
) -> Result<VlcStateSnapshot, String> {
    state
        .vlc
        .command(&cmd, arg_str.as_deref(), arg_num)
}

#[tauri::command]
fn vlc_set_viewport(
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    corner_radius: Option<i32>,
    cutouts: Option<Vec<vlc_engine::VlcCutoutRect>>,
    state: State<'_, DesktopState>,
) {
    state.vlc.set_viewport(x, y, w, h, corner_radius.unwrap_or(0), cutouts.unwrap_or_default());
}

#[tauri::command]
fn vlc_hide_viewport(state: State<'_, DesktopState>) {
    state.vlc.hide_viewport();
}

#[tauri::command]
fn vlc_get_state(state: State<'_, DesktopState>) -> VlcStateSnapshot {
    state.vlc.get_state()
}

#[tauri::command]
fn shield_check_url(
    target_url: String,
    source_url: Option<String>,
    resource_type: Option<String>,
    state: State<'_, DesktopState>,
) -> bool {
    state.shield.check_url(
        &target_url,
        source_url.as_deref().unwrap_or("https://www.youtube.com/"),
        resource_type.as_deref().unwrap_or("other"),
    )
}

#[tauri::command]
fn shield_get_stats(state: State<'_, DesktopState>) -> ShieldStats {
    state.shield.stats()
}

#[tauri::command]
fn shield_open_browser(
    app: AppHandle,
    target_url: String,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    let parsed = tauri::Url::parse(&target_url).map_err(|_| "Invalid URL")?;
    if parsed.scheme() != "https" {
        return Err("Shield browser only allows HTTPS URLs.".to_string());
    }
    if let Some(existing) = app.get_webview_window("shield-browser") {
        let _ = existing.eval(&format!(
            "window.location.href = {};",
            serde_json::to_string(parsed.as_str()).unwrap_or_default()
        ));
        let _ = existing.set_focus();
        return Ok(());
    }
    let shield_ref = Arc::clone(&state.shield);
    WebviewWindowBuilder::new(&app, "shield-browser", WebviewUrl::External(parsed))
        .title("MICA Shield Browser (Brave Adblock)")
        .inner_size(1120.0, 720.0)
        .resizable(true)
        .on_navigation(move |url| {
            let url_str = url.as_str();
            let host = url.host_str().unwrap_or_default().to_lowercase();
            let legacy_blocked = AD_HOST_BLOCKLIST
                .iter()
                .any(|blocked| host == *blocked || host.ends_with(&format!(".{blocked}")));
            if legacy_blocked {
                return false;
            }
            !shield_ref.check_url(url_str, url_str, "document")
        })
        .on_page_load(|window, _| {
            let _ = window.eval(SHIELD_COSMETIC_SCRIPT);
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn smtc_update_metadata(
    title: String,
    artist: String,
    album: String,
    is_playing: bool,
    state: State<'_, DesktopState>,
) {
    if let Ok(mut guard) = state.smtc.lock() {
        if let Some(controls) = guard.as_mut() {
            let _ = controls.set_metadata(MediaMetadata {
                title: Some(&title),
                artist: Some(&artist),
                album: Some(&album),
                ..Default::default()
            });
            let _ = controls.set_playback(if is_playing {
                MediaPlayback::Playing { progress: None }
            } else {
                MediaPlayback::Paused { progress: None }
            });
        }
    }
}

#[tauri::command]
fn library_write_temp_subtitle(content: String) -> Result<String, String> {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let temp_dir = std::env::temp_dir().join("mica_subs");
    let _ = std::fs::create_dir_all(&temp_dir);
    // Clean up older temp subtitle files so %TEMP%\mica_subs stays tidy
    if let Ok(entries) = std::fs::read_dir(&temp_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    let dest = temp_dir.join(format!("mica_sub_{ts}.srt"));
    std::fs::write(&dest, content.as_bytes()).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().to_string())
}

fn find_ffmpeg_exe() -> Option<PathBuf> {
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let cand = dir.join("ffmpeg.exe");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let winget_root = PathBuf::from(local).join("Microsoft").join("WinGet").join("Packages");
        if winget_root.is_dir() {
            for entry in WalkDir::new(&winget_root).max_depth(4).into_iter().flatten() {
                if entry.file_type().is_file()
                    && entry
                        .file_name()
                        .to_str()
                        .map(|n| n.eq_ignore_ascii_case("ffmpeg.exe"))
                        .unwrap_or(false)
                {
                    return Some(entry.into_path());
                }
            }
        }
    }
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeWord {
    pub word: String,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeSegment {
    pub text: String,
    pub start: f64,
    pub end: f64,
    pub words: Vec<TranscribeWord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscribeResponse {
    pub provider: String,
    pub language: String,
    pub segments: Vec<TranscribeSegment>,
}

fn build_speech_mask_8k(pcm_bytes: &[u8]) -> Vec<bool> {
    const FRAME_SAMPLES: usize = 160; // 20 ms at 8000 Hz
    let total_samples = pcm_bytes.len() / 2;
    let num_frames = total_samples / FRAME_SAMPLES;
    if num_frames < 10 {
        return Vec::new();
    }
    let mut frame_rms = Vec::with_capacity(num_frames);
    for f in 0..num_frames {
        let base = f * FRAME_SAMPLES * 2;
        let mut sum_sq = 0.0f64;
        for s in 0..FRAME_SAMPLES {
            let idx = base + s * 2;
            let sample = i16::from_le_bytes([pcm_bytes[idx], pcm_bytes[idx + 1]]) as f64 / 32768.0;
            sum_sq += sample * sample;
        }
        frame_rms.push((sum_sq / FRAME_SAMPLES as f64).sqrt() as f32);
    }
    let mut non_zero: Vec<f32> = frame_rms.iter().copied().filter(|&v| v > 0.0001).collect();
    non_zero.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let noise_floor = if !non_zero.is_empty() {
        non_zero[((non_zero.len() as f64 * 0.20) as usize).min(non_zero.len() - 1)]
    } else {
        0.0
    };
    let threshold = (noise_floor * 1.65).max(0.0045);
    let raw: Vec<bool> = frame_rms.iter().map(|&v| v >= threshold).collect();
    let mut bridged = raw.clone();
    for i in 1..(num_frames - 1) {
        if !raw[i] && raw[i - 1] && raw[i + 1] {
            bridged[i] = true;
        }
    }
    let mut mask = vec![false; num_frames];
    for (i, &active) in bridged.iter().enumerate() {
        if active {
            let from = i.saturating_sub(1); // 20 ms pre-roll (prevents early subtitle display)
            let to = (i + 6).min(num_frames - 1); // 120 ms hangover
            for m in &mut mask[from..=to] {
                *m = true;
            }
        }
    }
    mask
}

fn align_words_with_vad(words: &mut [TranscribeWord], mask: &[bool]) {
    if mask.is_empty() || words.is_empty() {
        return;
    }
    const FRAME_SEC: f64 = 0.020;
    let last_idx = mask.len() - 1;
    let len = words.len();

    // Pass 1: Collapse Whisper stretched-silence / linear-split runs into tight natural speech pacing
    let mut idx = 0;
    while idx < len {
        let d0 = words[idx].end - words[idx].start;
        let f0 = ((words[idx].start / FRAME_SEC) as usize).min(last_idx);
        let is_linear_run = idx + 1 < len
            && d0 > 1.2
            && (words[idx + 1].end - words[idx + 1].start) > 1.2
            && (words[idx + 1].start - words[idx].end) <= 0.35;
        let is_stretched_silence = d0 > 1.5 && !mask[f0];
        if !is_linear_run && !is_stretched_silence {
            idx += 1;
            continue;
        }
        let mut end_run = idx;
        while end_run + 1 < len {
            let next = &words[end_run + 1];
            let f_next = ((next.start / FRAME_SEC) as usize).min(last_idx);
            let gap = next.start - words[end_run].end;
            if gap <= 0.35 && ((next.end - next.start) > 1.2 || !mask[f_next]) {
                end_run += 1;
            } else {
                break;
            }
        }
        let span_start = words[idx].start;
        let span_end = words[end_run].end;
        let count = (end_run - idx + 1) as f64;
        let f_from = ((span_start / FRAME_SEC) as usize).min(last_idx);
        let f_to = ((span_end / FRAME_SEC) as usize).clamp(f_from, last_idx);
        let (burst_start, burst_end) = if let Some(last_speech) = (f_from..=f_to).rev().find(|&f| mask[f]) {
            let mut first_speech = last_speech;
            let mut silent_run = 0usize;
            for f in (f_from..=last_speech).rev() {
                if mask[f] {
                    first_speech = f;
                    silent_run = 0;
                } else {
                    silent_run += 1;
                    if silent_run > 15 {
                        break;
                    }
                }
            }
            let b_start = span_start.max(first_speech as f64 * FRAME_SEC);
            let b_end = (b_start + 0.25 * count).max(span_end.min(last_speech as f64 * FRAME_SEC + 0.12));
            (b_start, b_end)
        } else {
            let natural_span = (count * 0.38).min(span_end - span_start);
            (span_start.max(span_end - natural_span), span_end)
        };
        let word_dur = ((burst_end - burst_start) / count).clamp(0.18, 0.42);
        let packed_start = span_start.max(burst_end - count * word_dur);
        for k in idx..=end_run {
            let s = packed_start + (k - idx) as f64 * word_dur;
            words[k].start = s;
            words[k].end = s + word_dur;
        }
        idx = end_run + 1;
    }

    // Pass 2: Snap utterance onsets and trim trailing silence
    for i in 0..len {
        let prev_end = if i > 0 { words[i - 1].end } else { 0.0 };
        let w_start = words[i].start;
        let w_end = words[i].end;
        let is_onset = i == 0 || (w_start - prev_end) > 0.22;
        let mut new_start = w_start;
        if is_onset {
            let f_start = ((w_start / FRAME_SEC) as usize).min(last_idx);
            if !mask[f_start] {
                let f_limit = (((w_end - 0.06).min(w_start + 2.00) / FRAME_SEC).max(0.0) as usize)
                    .clamp(f_start, last_idx);
                if let Some(found) = (f_start..=f_limit).find(|&f| mask[f]) {
                    new_start = (prev_end + 0.02).max(found as f64 * FRAME_SEC);
                }
            }
        }
        let next_start = if i + 1 < len { words[i + 1].start } else { f64::MAX };
        let is_end = i + 1 == len || (next_start - w_end) > 0.30;
        let mut new_end = w_end;
        if is_end && (w_end - new_start) > 0.25 {
            let f_end = ((w_end / FRAME_SEC) as usize).min(last_idx);
            let f_min = (((new_start + 0.08) / FRAME_SEC).max(0.0) as usize).min(f_end);
            if let Some(last_active) = (f_min..=f_end).rev().find(|&f| mask[f]) {
                let active_end_sec = last_active as f64 * FRAME_SEC;
                if (w_end - active_end_sec) > 0.25 {
                    new_end = w_end.min(active_end_sec + 0.12);
                }
            }
        }
        words[i].start = new_start;
        words[i].end = new_end.max(new_start + 0.06);
    }
}

async fn detect_scene_cuts(ffmpeg: &PathBuf, video_path: &str) -> Vec<f64> {
    let output = tokio::time::timeout(
        std::time::Duration::from_secs(20),
        tokio::process::Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-i",
                video_path,
                "-an",
                "-vf",
                "scale=160:-1,select='gt(scene,0.35)',showinfo",
                "-f",
                "null",
                "-",
            ])
            .output(),
    )
    .await;
    let Ok(Ok(out)) = output else {
        return Vec::new();
    };
    let stderr = String::from_utf8_lossy(&out.stderr);
    let mut cuts = Vec::new();
    for line in stderr.lines() {
        if let Some(pos) = line.find("pts_time:") {
            let rest = &line[pos + 9..];
            let num_str: String = rest
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if let Ok(sec) = num_str.parse::<f64>() {
                if sec.is_finite() && sec > 0.1 {
                    cuts.push(sec);
                }
            }
        }
    }
    cuts
}

fn snap_words_to_scene_cuts(words: &mut [TranscribeWord], cuts: &[f64]) {
    if cuts.is_empty() || words.is_empty() {
        return;
    }
    const CLEARANCE: f64 = 0.083; // 2-frame Netflix TTSG shot-change clearance
    const WINDOW: f64 = 0.18;
    let len = words.len();
    for i in 0..len {
        let prev_end = if i > 0 { words[i - 1].end } else { 0.0 };
        let next_start = if i + 1 < len { words[i + 1].start } else { f64::MAX };
        let is_onset = i == 0 || (words[i].start - prev_end) > 0.22;
        let is_end = i + 1 == len || (next_start - words[i].end) > 0.30;
        for &cut in cuts {
            if is_onset && (words[i].start - cut).abs() <= WINDOW && words[i].start < cut + CLEARANCE {
                let snapped = cut + CLEARANCE;
                if snapped + 0.08 < words[i].end {
                    words[i].start = snapped;
                }
            }
            if is_end && (words[i].end - cut).abs() <= WINDOW && words[i].end > cut - CLEARANCE {
                let snapped = cut - CLEARANCE;
                if snapped > words[i].start + 0.08 {
                    words[i].end = snapped;
                }
            }
        }
    }
}

#[tauri::command]
async fn media_transcribe_subtitles(
    video_path: String,
    provider: String,
    api_key: String,
    language: Option<String>,
) -> Result<TranscribeResponse, String> {
    let key = api_key.trim().to_string();
    if key.is_empty() {
        return Err("API key is required for transcription.".to_string());
    }
    let src = PathBuf::from(&video_path);
    if !src.is_file() {
        return Err("Video file not found.".to_string());
    }
    let ffmpeg = find_ffmpeg_exe()
        .ok_or_else(|| "FFmpeg not found on this PC. Install FFmpeg to extract audio.".to_string())?;

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let temp_dir = std::env::temp_dir().join("mica_subs");
    let _ = std::fs::create_dir_all(&temp_dir);
    let audio_path = temp_dir.join(format!("mica_audio_{ts}.mp3"));
    let vad_path = temp_dir.join(format!("mica_vad_{ts}.pcm"));

    let status = tokio::process::Command::new(&ffmpeg)
        .args([
            "-y",
            "-i",
            &video_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-af",
            "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11",
            "-b:a",
            "64k",
        ])
        .arg(&audio_path)
        .args([
            "-vn",
            "-ac",
            "1",
            "-ar",
            "8000",
            "-af",
            "highpass=f=300,lowpass=f=3400",
            "-f",
            "s16le",
        ])
        .arg(&vad_path)
        .output()
        .await
        .map_err(|e| format!("Failed to run FFmpeg: {e}"))?;

    if !status.status.success() || !audio_path.is_file() {
        let _ = std::fs::remove_file(&vad_path);
        return Err("FFmpeg audio extraction failed.".to_string());
    }

    let bytes = std::fs::read(&audio_path).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&audio_path);
    let speech_mask = std::fs::read(&vad_path)
        .map(|pcm| build_speech_mask_8k(&pcm))
        .unwrap_or_default();
    let _ = std::fs::remove_file(&vad_path);
    let scene_cuts = detect_scene_cuts(&ffmpeg, &video_path).await;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;

    let prov = provider.trim().to_ascii_lowercase();
    if prov == "deepgram" {
        let mut url = "https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&punctuate=true&utterances=true".to_string();
        if let Some(ref lang) = language {
            if !lang.trim().is_empty() && lang != "auto" {
                url.push_str(&format!("&language={}", lang.trim()));
            } else {
                url.push_str("&detect_language=true");
            }
        } else {
            url.push_str("&detect_language=true");
        }

        let resp = client
            .post(&url)
            .header("Authorization", format!("Token {key}"))
            .header("Content-Type", "audio/mpeg")
            .body(bytes)
            .send()
            .await
            .map_err(|e| format!("Deepgram request failed: {e}"))?;
        if !resp.status().is_success() {
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Deepgram API error: {}", &txt[..txt.len().min(200)]));
        }
        let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        let alt = &json["results"]["channels"][0]["alternatives"][0];
        let mut words: Vec<TranscribeWord> = alt["words"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|w| {
                let word = w["punctuated_word"]
                    .as_str()
                    .or_else(|| w["word"].as_str())?
                    .trim()
                    .to_string();
                if word.is_empty() {
                    return None;
                }
                Some(TranscribeWord {
                    word,
                    start: w["start"].as_f64().unwrap_or(0.0),
                    end: w["end"].as_f64().unwrap_or(0.0),
                })
            })
            .collect();
        align_words_with_vad(&mut words, &speech_mask);
        snap_words_to_scene_cuts(&mut words, &scene_cuts);
        let text = alt["transcript"].as_str().unwrap_or("").to_string();
        let start = words.first().map(|w| w.start).unwrap_or(0.0);
        let end = words.last().map(|w| w.end).unwrap_or(0.0);
        return Ok(TranscribeResponse {
            provider: "deepgram".to_string(),
            language: json["results"]["channels"][0]["detected_language"]
                .as_str()
                .unwrap_or("en")
                .to_string(),
            segments: if words.is_empty() && text.is_empty() {
                Vec::new()
            } else {
                vec![TranscribeSegment { text, start, end, words }]
            },
        });
    }

    // Default: Groq Whisper large-v3-turbo (SRM_ONLINE_BOT primary ASR)
    let file_part = reqwest::multipart::Part::bytes(bytes)
        .file_name("audio.mp3")
        .mime_str("audio/mpeg")
        .map_err(|e| e.to_string())?;
    let mut form = reqwest::multipart::Form::new()
        .text("model", "whisper-large-v3-turbo")
        .text("response_format", "verbose_json")
        .text("timestamp_granularities[]", "word")
        .text("timestamp_granularities[]", "segment")
        .text("temperature", "0")
        .part("file", file_part);
    if let Some(ref lang) = language {
        if !lang.trim().is_empty() && lang != "auto" {
            form = form.text("language", lang.trim().to_string());
        }
    }

    let resp = client
        .post("https://api.groq.com/openai/v1/audio/transcriptions")
        .header("Authorization", format!("Bearer {key}"))
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Groq request failed: {e}"))?;
    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Groq API error: {}", &txt[..txt.len().min(200)]));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let detected = json["language"].as_str().unwrap_or("en").to_string();
    let mut words: Vec<TranscribeWord> = json["words"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|w| {
            let word = w["word"].as_str()?.trim().to_string();
            if word.is_empty() {
                return None;
            }
            Some(TranscribeWord {
                word,
                start: w["start"].as_f64().unwrap_or(0.0),
                end: w["end"].as_f64().unwrap_or(0.0),
            })
        })
        .collect();
    align_words_with_vad(&mut words, &speech_mask);
    snap_words_to_scene_cuts(&mut words, &scene_cuts);

    let segments = if !words.is_empty() {
        let start = words.first().map(|w| w.start).unwrap_or(0.0);
        let end = words.last().map(|w| w.end).unwrap_or(0.0);
        vec![TranscribeSegment {
            text: json["text"].as_str().unwrap_or("").to_string(),
            start,
            end,
            words,
        }]
    } else {
        json["segments"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|s| {
                let text = s["text"].as_str()?.trim().to_string();
                if text.is_empty() {
                    return None;
                }
                Some(TranscribeSegment {
                    text,
                    start: s["start"].as_f64().unwrap_or(0.0),
                    end: s["end"].as_f64().unwrap_or(0.0),
                    words: Vec::new(),
                })
            })
            .collect()
    };

    Ok(TranscribeResponse {
        provider: "groq".to_string(),
        language: detected,
        segments,
    })
}

#[tauri::command]
fn shield_embed_open(
    app: AppHandle,
    target_url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    state: State<'_, DesktopState>,
) -> Result<(), String> {
    let parsed = tauri::Url::parse(&target_url).map_err(|_| "Invalid URL")?;
    if parsed.scheme() != "https" {
        return Err("Shield browser only allows HTTPS URLs.".to_string());
    }
    if let Some(existing) = app.get_webview("shield-embed") {
        let _ = existing.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x, y)));
        let _ = existing.set_size(tauri::Size::Logical(tauri::LogicalSize::new(
            width.max(320.0),
            height.max(200.0),
        )));
        let _ = existing.show();
        let _ = existing.eval(&format!(
            "window.location.href = {};",
            serde_json::to_string(parsed.as_str()).unwrap_or_default()
        ));
        return Ok(());
    }
    let Some(main_window) = app.get_window("main") else {
        return Err("Main window not found.".to_string());
    };
    let shield_ref = Arc::clone(&state.shield);
    let builder = tauri::webview::WebviewBuilder::new("shield-embed", WebviewUrl::External(parsed))
        .on_navigation(move |url| {
            let url_str = url.as_str();
            let host = url.host_str().unwrap_or_default().to_lowercase();
            let legacy_blocked = AD_HOST_BLOCKLIST
                .iter()
                .any(|blocked| host == *blocked || host.ends_with(&format!(".{blocked}")));
            if legacy_blocked {
                return false;
            }
            !shield_ref.check_url(url_str, url_str, "document")
        })
        .on_page_load(|webview, _| {
            let _ = webview.eval(SHIELD_COSMETIC_SCRIPT);
        });
    main_window
        .add_child(
            builder,
            tauri::LogicalPosition::new(x, y),
            tauri::LogicalSize::new(width.max(320.0), height.max(200.0)),
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn shield_embed_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    if let Some(wv) = app.get_webview("shield-embed") {
        if visible && width > 10.0 && height > 10.0 {
            let _ = wv.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x, y)));
            let _ = wv.set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)));
            let _ = wv.show();
        } else {
            let _ = wv.hide();
        }
    }
    Ok(())
}

#[tauri::command]
fn shield_embed_hide(app: AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview("shield-embed") {
        let _ = wv.hide();
    }
    Ok(())
}

#[tauri::command]
fn take_launch_file(state: State<'_, DesktopState>) -> Option<String> {
    state.launch_file.lock().ok().and_then(|mut g| g.take())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkAreaInfo {
    pub width: f64,
    pub height: f64,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VlcEngineStatus {
    pub active: bool,
    pub bundled: bool,
    pub version: String,
    pub hwdec: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioEngineStatus {
    pub engine: String,
    pub eq_bands: usize,
    pub radio: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DatabaseEngineStatus {
    pub engine: String,
    pub video_count: i64,
    pub db_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MpvEngineStatus {
    pub active: bool,
    pub hwdec: String,
    pub lib_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MicaEnginesStatus {
    pub mpv: MpvEngineStatus,
    pub vlc: VlcEngineStatus,
    pub shield: ShieldStats,
    pub audio: AudioEngineStatus,
    pub database: DatabaseEngineStatus,
}

fn find_libmpv_path(resource_dir: Option<&Path>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(res) = resource_dir {
        candidates.push(res.join("lib").join("libmpv-2.dll"));
        candidates.push(res.join("libmpv-2.dll"));
    }
    if let Some(exe_dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf())) {
        candidates.push(exe_dir.join("lib").join("libmpv-2.dll"));
        candidates.push(exe_dir.join("libmpv-2.dll"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn clamp_window_to_work_area(win: &tauri::WebviewWindow) {
    if let Ok(Some(monitor)) = win.current_monitor() {
        let scale = monitor.scale_factor().max(1.0);
        let wa = monitor.work_area();
        let work_x = (wa.position.x as f64) / scale;
        let work_y = (wa.position.y as f64) / scale;
        let work_w = (wa.size.width as f64) / scale;
        let work_h = (wa.size.height as f64) / scale;
        let target_w = (1280.0_f64).min((work_w - 32.0).max(900.0));
        let target_h = (740.0_f64).min((work_h - 32.0).max(580.0));
        let target_x = work_x + ((work_w - target_w) / 2.0).max(0.0);
        let target_y = work_y + ((work_h - target_h) / 2.0).max(0.0);
        let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(target_w, target_h)));
        let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(target_x, target_y)));
    }
}

static VIDEO_FS_WAS_MAXIMIZED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
fn window_set_video_fullscreen(app: AppHandle, fullscreen: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        if fullscreen {
            let was_max = win.is_maximized().unwrap_or(false);
            VIDEO_FS_WAS_MAXIMIZED.store(was_max, std::sync::atomic::Ordering::SeqCst);
            if was_max {
                let _ = win.unmaximize();
            }
            win.set_fullscreen(true).map_err(|e| e.to_string())?;
        } else {
            win.set_fullscreen(false).map_err(|e| e.to_string())?;
            if VIDEO_FS_WAS_MAXIMIZED.swap(false, std::sync::atomic::Ordering::SeqCst) {
                let _ = win.maximize();
            } else {
                clamp_window_to_work_area(&win);
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn window_get_work_area(app: AppHandle) -> WorkAreaInfo {
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(Some(monitor)) = win.current_monitor() {
            let scale = monitor.scale_factor().max(1.0);
            let wa = monitor.work_area();
            return WorkAreaInfo {
                width: (wa.size.width as f64) / scale,
                height: (wa.size.height as f64) / scale,
                scale_factor: scale,
            };
        }
    }
    WorkAreaInfo {
        width: 1240.0,
        height: 740.0,
        scale_factor: 1.0,
    }
}

#[tauri::command]
async fn window_set_pip(app: AppHandle, enabled: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        if enabled {
            let was_max = win.is_maximized().unwrap_or(false);
            let was_fs = win.is_fullscreen().unwrap_or(false);
            if was_fs {
                let _ = win.set_fullscreen(false);
            }
            if was_max {
                let _ = win.unmaximize();
            }
            if was_fs || was_max {
                tokio::time::sleep(std::time::Duration::from_millis(90)).await;
            }
            let _ = win.set_decorations(false);
            let _ = win.set_always_on_top(true);
            let _ = win.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize::new(320.0, 180.0))));
            let pip_w = 420.0;
            let pip_h = 236.0;
            let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(pip_w, pip_h)));
            if let Ok(Some(monitor)) = win.current_monitor() {
                let scale = monitor.scale_factor();
                let wa = monitor.work_area();
                let wa_x = wa.position.x as f64 / scale;
                let wa_y = wa.position.y as f64 / scale;
                let wa_w = wa.size.width as f64 / scale;
                let wa_h = wa.size.height as f64 / scale;
                let pos_x = (wa_x + wa_w - pip_w - 16.0).max(wa_x);
                let pos_y = (wa_y + wa_h - pip_h - 16.0).max(wa_y);
                let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(pos_x, pos_y)));
            }
        } else {
            let _ = win.set_always_on_top(false);
            let _ = win.set_decorations(true);
            let _ = win.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize::new(900.0, 580.0))));
            let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(1120.0, 700.0)));
            clamp_window_to_work_area(&win);
        }
    }
    Ok(())
}

#[tauri::command]
fn get_mica_engines_status(app: AppHandle, state: State<'_, DesktopState>) -> MicaEnginesStatus {
    let vlc_avail = state.vlc.is_available();
    let vlc_ver = state.vlc.version();
    let mpv_path = find_libmpv_path(app.path().resource_dir().ok().as_deref());
    let video_count: i64 = state
        .db
        .lock()
        .ok()
        .and_then(|conn| {
            conn.query_row("SELECT COUNT(*) FROM local_videos", [], |r| r.get(0)).ok()
        })
        .unwrap_or(0);
    MicaEnginesStatus {
        mpv: MpvEngineStatus {
            active: mpv_path.is_some(),
            hwdec: "Auto (D3D11VA)".to_string(),
            lib_path: mpv_path.map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        },
        vlc: VlcEngineStatus {
            active: vlc_avail,
            bundled: vlc_avail,
            version: if vlc_ver.is_empty() {
                "Not Loaded".to_string()
            } else {
                vlc_ver
            },
            hwdec: "D3D11VA".to_string(),
        },
        shield: state.shield.stats(),
        audio: AudioEngineStatus {
            engine: "MICA Audio Engine".to_string(),
            eq_bands: 10,
            radio: "Kodai 100.5 FM".to_string(),
        },
        database: DatabaseEngineStatus {
            engine: "SQLite Local Index".to_string(),
            video_count,
            db_ready: true,
        },
    }
}

#[tauri::command]
fn open_mini_hud(app: AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("mini-hud") {
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "mini-hud", WebviewUrl::App("index.html?hud=1".into()))
        .title("MICA Mini HUD")
        .inner_size(380.0, 120.0)
        .always_on_top(true)
        .resizable(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub download_url: String,
    pub asset_name: String,
    pub release_notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProgressPayload {
    pub percent: u8,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
}

fn parse_semver_tuple(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
async fn app_check_update() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get("https://api.github.com/repos/AWT-SRIRAM/MICA-2/releases/latest")
        .header("User-Agent", "MICA-Desktop")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API returned status {}", resp.status()));
    }

    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let tag_name = json["tag_name"].as_str().unwrap_or(&current_version);
    let latest_version = tag_name.trim_start_matches(['v', 'V']).to_string();
    let has_update = parse_semver_tuple(&latest_version) > parse_semver_tuple(&current_version);
    let release_notes = json["body"].as_str().unwrap_or("").to_string();

    let assets = json["assets"].as_array().cloned().unwrap_or_default();
    let picked = assets
        .iter()
        .find(|a| {
            a["name"]
                .as_str()
                .map(|n| n.to_ascii_lowercase().ends_with(".exe"))
                .unwrap_or(false)
        })
        .or_else(|| {
            assets.iter().find(|a| {
                a["name"]
                    .as_str()
                    .map(|n| n.to_ascii_lowercase().ends_with(".msi"))
                    .unwrap_or(false)
            })
        });

    let asset_name = picked
        .and_then(|a| a["name"].as_str())
        .unwrap_or("")
        .to_string();
    let download_url = picked
        .and_then(|a| a["browser_download_url"].as_str())
        .unwrap_or("")
        .to_string();

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        has_update,
        download_url,
        asset_name,
        release_notes,
    })
}

#[tauri::command]
async fn app_download_and_install_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<(), String> {
    use futures_util::StreamExt;

    if !download_url.starts_with("https://github.com/AWT-SRIRAM/MICA-2/releases/download/") {
        return Err("Invalid update download origin.".to_string());
    }
    let safe_name = Path::new(&asset_name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| n.ends_with(".exe") || n.ends_with(".msi"))
        .ok_or_else(|| "Invalid installer filename.".to_string())?;

    let dest_path = std::env::temp_dir().join(safe_name);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(&download_url)
        .header("User-Agent", "MICA-Desktop")
        .send()
        .await
        .map_err(|e| format!("Download failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Download returned HTTP {}", resp.status()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let mut file = std::fs::File::create(&dest_path).map_err(|e| e.to_string())?;
    let mut stream = resp.bytes_stream();
    let mut downloaded_bytes: u64 = 0;
    let mut last_emit = std::time::Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Stream error: {e}"))?;
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        downloaded_bytes += chunk.len() as u64;

        if last_emit.elapsed() >= std::time::Duration::from_millis(100) {
            let percent = if total_bytes > 0 {
                ((downloaded_bytes.saturating_mul(100)) / total_bytes).min(100) as u8
            } else {
                0
            };
            let _ = app.emit(
                "update:progress",
                UpdateProgressPayload {
                    percent,
                    downloaded_bytes,
                    total_bytes,
                },
            );
            last_emit = std::time::Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);

    if downloaded_bytes == 0 {
        return Err("Downloaded installer is empty.".to_string());
    }

    let _ = app.emit(
        "update:progress",
        UpdateProgressPayload {
            percent: 100,
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
        },
    );

    std::process::Command::new(&dest_path)
        .spawn()
        .map_err(|e| format!("Failed to launch installer: {e}"))?;
    app.exit(0);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
            if let Some(media_path) = argv.iter().skip(1).find_map(|a| is_supported_media_arg(a)) {
                let _ = app.emit("desktop:open-file", media_path);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_libmpv::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let conn = init_sqlite_library(&data_dir)?;
            let active_video_path = Arc::new(Mutex::new(None));
            let stream_port = start_local_video_server(Arc::clone(&active_video_path));
            let launch_file = std::env::args()
                .skip(1)
                .find_map(|arg| is_supported_media_arg(&arg));

            #[cfg(windows)]
            let smtc_controls = {
                let hwnd_ptr = app
                    .get_webview_window("main")
                    .and_then(|w| w.hwnd().ok())
                    .map(|h| h.0 as *mut std::ffi::c_void);
                let cfg = PlatformConfig {
                    dbus_name: "mica",
                    display_name: "MICA",
                    hwnd: hwnd_ptr,
                };
                match MediaControls::new(cfg) {
                    Ok(mut controls) => {
                        let handle = app.handle().clone();
                        let _ = controls.attach(move |ev| {
                            let cmd = match ev {
                                MediaControlEvent::Play => Some("play"),
                                MediaControlEvent::Pause => Some("pause"),
                                MediaControlEvent::Toggle => Some("toggle"),
                                MediaControlEvent::Next => Some("next"),
                                MediaControlEvent::Previous => Some("previous"),
                                MediaControlEvent::Stop => Some("stop"),
                                _ => None,
                            };
                            if let Some(c) = cmd {
                                let _ = handle.emit("smtc:command", c);
                            }
                        });
                        Some(controls)
                    }
                    Err(_) => None,
                }
            };
            #[cfg(not(windows))]
            let smtc_controls: Option<MediaControls> = None;

            vlc_engine::set_vlc_app_handle(app.handle().clone());
            if let Some(main_win) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = main_win.set_icon(icon);
                }
                clamp_window_to_work_area(&main_win);
            }
            let resource_dir = app.path().resource_dir().ok();

            app.manage(DesktopState {
                db: Mutex::new(conn),
                mpv_config: Mutex::new(MpvPlaybackConfig::default()),
                active_video_path,
                stream_port,
                vlc: VlcController::new(resource_dir),
                shield: Arc::new(ShieldEngine::new()),
                smtc: Mutex::new(smtc_controls),
                launch_file: Mutex::new(launch_file),
            });

            // Windows System Tray integration
            let show_item = MenuItem::with_id(app, "show", "Show MICA", true, None::<&str>)?;
            let toggle_item = MenuItem::with_id(app, "toggle", "Play / Pause", true, None::<&str>)?;
            let stop_item = MenuItem::with_id(app, "stop", "Stop Playback", true, None::<&str>)?;
            let kodai_item = MenuItem::with_id(app, "kodai", "Kodai 100.5 FM", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit MICA", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&show_item, &toggle_item, &stop_item, &kodai_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "toggle" | "stop" | "kodai" => {
                        let _ = app.emit("tray:command", event.id.as_ref());
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library_scan_folder,
            library_list_videos,
            library_save_resume,
            library_find_subtitles,
            library_read_subtitle,
            library_write_temp_subtitle,
            media_transcribe_subtitles,
            transcribe::extract_audio_for_mica,
            transcribe::extract_audio_bytes_for_mica,
            transcribe::detect_shot_cuts_local,
            shield_embed_open,
            shield_embed_set_bounds,
            shield_embed_hide,
            library_get_permission_state,
            library_grant_default_videos_folder,
            library_get_video_thumbnail,
            resolve_local_path,
            app_check_update,
            app_download_and_install_update,
            mpv_open_media,
            mpv_select_tracks,
            vlc_open,
            vlc_command,
            vlc_set_viewport,
            vlc_hide_viewport,
            vlc_get_state,
            shield_check_url,
            shield_get_stats,
            shield_open_browser,
            smtc_update_metadata,
            take_launch_file,
            window_set_video_fullscreen,
            window_set_pip,
            window_get_work_area,
            get_mica_engines_status,
            open_mini_hud,
            open_shield_pip_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running MICA desktop application");
}
