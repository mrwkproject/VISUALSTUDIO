use serde::Serialize;
use std::{path::Path, process::Command};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    duration: f64,
    width: u64,
    height: u64,
    fps: f64,
    codec: String,
    audio_codec: Option<String>,
    file_size: u64,
}

pub fn probe(path: &str) -> Result<ProbeResult, String> {
    if !Path::new(path).is_file() {
        return Err("Media file does not exist".into());
    }
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate",
            "-of",
            "json",
            "--",
            path,
        ])
        .output()
        .map_err(|_| "FFprobe is not installed or not available in PATH")?;
    if !output.status.success() {
        return Err(format!(
            "Unable to read media: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    parse_probe_output(&output.stdout)
}

fn parse_probe_output(output: &[u8]) -> Result<ProbeResult, String> {
    let value: serde_json::Value = serde_json::from_slice(output).map_err(|e| e.to_string())?;
    let streams = value["streams"]
        .as_array()
        .ok_or("FFprobe returned no streams")?;
    let video = streams
        .iter()
        .find(|stream| stream["codec_type"] == "video")
        .ok_or("No video stream found")?;
    let rate = video["r_frame_rate"]
        .as_str()
        .unwrap_or("0/1")
        .split('/')
        .filter_map(|number| number.parse::<f64>().ok())
        .collect::<Vec<_>>();
    Ok(ProbeResult {
        duration: value["format"]["duration"]
            .as_str()
            .unwrap_or("0")
            .parse()
            .unwrap_or(0.0),
        width: video["width"].as_u64().unwrap_or(0),
        height: video["height"].as_u64().unwrap_or(0),
        fps: if rate.len() == 2 && rate[1] != 0.0 {
            rate[0] / rate[1]
        } else {
            0.0
        },
        codec: video["codec_name"].as_str().unwrap_or("unknown").into(),
        audio_codec: streams
            .iter()
            .find(|stream| stream["codec_type"] == "audio")
            .and_then(|stream| stream["codec_name"].as_str())
            .map(Into::into),
        file_size: value["format"]["size"]
            .as_str()
            .unwrap_or("0")
            .parse()
            .unwrap_or(0),
    })
}
