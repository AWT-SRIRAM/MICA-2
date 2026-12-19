use std::process::Command;

/// Extract lossless 16 kHz mono FLAC (~15-20 MB per 24-min episode) for upload to SRM Subtitle Engine API.
#[tauri::command]
pub async fn extract_audio_for_mica(video_path: String, out_flac: String) -> Result<String, String> {
    let status = Command::new("ffmpeg")
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            &video_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-af",
            "highpass=f=100,loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:a",
            "flac",
            &out_flac,
        ])
        .status()
        .map_err(|e| format!("FFmpeg launch failed: {e}"))?;

    if !status.success() {
        return Err("Audio extraction failed".into());
    }
    Ok(out_flac)
}

/// Detect hard camera shot-cut timestamps locally via FFmpeg so cloud audio-only jobs keep shot-snapping.
#[tauri::command]
pub async fn detect_shot_cuts_local(video_path: String) -> Result<Vec<f64>, String> {
    let output = Command::new("ffmpeg")
        .args([
            "-hide_banner",
            "-i",
            &video_path,
            "-an",
            "-vf",
            "scale=320:-1,select='gt(scene,0.35)',showinfo",
            "-f",
            "null",
            "-",
        ])
        .output()
        .map_err(|e| format!("FFmpeg launch failed: {e}"))?;

    let stderr = String::from_utf8_lossy(&output.stderr);
    let mut cuts = Vec::new();
    for line in stderr.lines() {
        if let Some(pos) = line.find("pts_time:") {
            let rest = &line[pos + 9..];
            let num_str: String = rest
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect();
            if let Ok(sec) = num_str.parse::<f64>() {
                if sec > 0.1 {
                    cuts.push(sec);
                }
            }
        }
    }
    Ok(cuts)
}

/// Extract lossless 16 kHz mono FLAC to a temp path and return the raw bytes + cleanup.
#[tauri::command]
pub async fn extract_audio_bytes_for_mica(video_path: String) -> Result<Vec<u8>, String> {
    let temp_name = format!(
        "mica_cloud_{}.flac",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    let out_path = std::env::temp_dir().join(temp_name);
    let out_str = out_path.to_string_lossy().to_string();
    let res = extract_audio_for_mica(video_path, out_str).await;
    if let Err(e) = res {
        let _ = std::fs::remove_file(&out_path);
        return Err(e);
    }
    let bytes = std::fs::read(&out_path).map_err(|e| format!("Failed reading extracted FLAC: {e}"));
    let _ = std::fs::remove_file(&out_path);
    bytes
}
