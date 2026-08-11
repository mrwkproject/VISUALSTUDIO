use crate::cache::{
    fingerprint, AnalysisCache, MediaFingerprint, SceneRecord, TranscriptResult, WaveformRecord,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum JobType {
    Thumbnail,
    SceneDetection,
    SceneThumbnails,
    Waveform,
    Proxy,
    Transcription,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    Queued,
    Running,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisRequest {
    pub asset_id: String,
    pub source_path: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub codec: String,
    pub has_audio: bool,
    pub force_proxy: bool,
    #[serde(default)]
    pub transcription: Option<TranscriptionConfig>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionConfig {
    pub model: String,
    pub language: String,
    pub device: String,
    pub word_timestamps: bool,
    pub vad: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionRequest {
    pub asset_id: String,
    pub source_path: String,
    pub duration: f64,
    pub has_audio: bool,
    pub config: TranscriptionConfig,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobStatus {
    pub id: String,
    pub asset_id: String,
    pub cache_key: String,
    pub job_type: JobType,
    pub state: JobState,
    pub progress: f64,
    pub error: Option<String>,
    pub phase: Option<String>,
    pub processed_seconds: Option<f64>,
    pub total_seconds: Option<f64>,
}

#[derive(Clone)]
struct QueuedJob {
    status: JobStatus,
    request: AnalysisRequest,
    cancel: Arc<AtomicBool>,
}
struct Inner {
    queue: VecDeque<QueuedJob>,
    jobs: HashMap<String, JobStatus>,
    active_keys: HashMap<(String, JobType), String>,
    cancellations: HashMap<String, Arc<AtomicBool>>,
}

#[derive(Clone)]
pub struct JobManager {
    shared: Arc<(Mutex<Inner>, Condvar)>,
    cache: AnalysisCache,
    app: AppHandle,
    models_dir: PathBuf,
    engine_dir: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisSnapshot {
    pub cache_key: String,
    pub poster_path: Option<String>,
    pub scenes: Vec<SceneRecord>,
    pub waveform: Option<WaveformRecord>,
    pub proxy_path: Option<String>,
    pub transcript: Option<TranscriptResult>,
}

impl JobManager {
    pub fn new(
        cache: AnalysisCache,
        app: AppHandle,
        models_dir: PathBuf,
        engine_dir: PathBuf,
    ) -> Self {
        let manager = Self {
            shared: Arc::new((
                Mutex::new(Inner {
                    queue: VecDeque::new(),
                    jobs: HashMap::new(),
                    active_keys: HashMap::new(),
                    cancellations: HashMap::new(),
                }),
                Condvar::new(),
            )),
            cache,
            app,
            models_dir,
            engine_dir,
        };
        manager.start_worker();
        manager
    }
    fn start_worker(&self) {
        let manager = self.clone();
        thread::spawn(move || loop {
            let job = {
                let (lock, condition) = &*manager.shared;
                let mut inner = lock.lock().expect("job queue");
                while inner.queue.is_empty() {
                    inner = condition.wait(inner).expect("job queue");
                }
                inner.queue.pop_front().unwrap()
            };
            manager.execute(job);
        });
    }
    pub fn enqueue_pipeline(&self, request: AnalysisRequest) -> Result<Vec<JobStatus>, String> {
        let fp = fingerprint(&request.source_path)?;
        self.cache
            .upsert_media(&fp.key, &request.source_path, &fp, request.duration)?;
        let mut types = vec![
            JobType::Thumbnail,
            JobType::SceneDetection,
            JobType::SceneThumbnails,
            JobType::Waveform,
        ];
        if request.force_proxy
            || proxy_eligible(request.width, request.height, &request.codec, request.fps)
        {
            types.push(JobType::Proxy);
        }
        types
            .into_iter()
            .map(|kind| self.enqueue(request.clone(), &fp, kind))
            .collect()
    }
    pub fn enqueue_proxy(&self, mut request: AnalysisRequest) -> Result<JobStatus, String> {
        request.force_proxy = true;
        let fp = fingerprint(&request.source_path)?;
        self.cache
            .upsert_media(&fp.key, &request.source_path, &fp, request.duration)?;
        self.enqueue(request, &fp, JobType::Proxy)
    }
    pub fn enqueue_transcription(
        &self,
        request: TranscriptionRequest,
    ) -> Result<JobStatus, String> {
        if !request.has_audio {
            return Ok(JobStatus {
                id: Uuid::new_v4().to_string(),
                asset_id: request.asset_id,
                cache_key: String::new(),
                job_type: JobType::Transcription,
                state: JobState::Completed,
                progress: 1.0,
                error: Some("not-applicable: media has no audio".into()),
                phase: Some("not-applicable".into()),
                processed_seconds: Some(0.0),
                total_seconds: Some(request.duration),
            });
        }
        validate_transcription_config(&request.config)?;
        let fp = fingerprint(&request.source_path)?;
        self.cache
            .upsert_media(&fp.key, &request.source_path, &fp, request.duration)?;
        let config_key = transcription_cache_key(&fp.key, &request.config)?;
        let analysis = AnalysisRequest {
            asset_id: request.asset_id,
            source_path: request.source_path,
            duration: request.duration,
            width: 0,
            height: 0,
            fps: 0.0,
            codec: String::new(),
            has_audio: true,
            force_proxy: false,
            transcription: Some(request.config),
        };
        self.enqueue_with_key(analysis, JobType::Transcription, config_key)
    }
    fn enqueue(
        &self,
        request: AnalysisRequest,
        fp: &MediaFingerprint,
        kind: JobType,
    ) -> Result<JobStatus, String> {
        self.enqueue_with_key(request, kind, fp.key.clone())
    }
    fn enqueue_with_key(
        &self,
        request: AnalysisRequest,
        kind: JobType,
        job_key: String,
    ) -> Result<JobStatus, String> {
        if self.cached(&job_key, kind)? {
            return Ok(JobStatus {
                id: Uuid::new_v4().to_string(),
                asset_id: request.asset_id,
                cache_key: job_key,
                job_type: kind,
                state: JobState::Completed,
                progress: 1.0,
                error: None,
                phase: Some("cached".into()),
                processed_seconds: Some(request.duration),
                total_seconds: Some(request.duration),
            });
        }
        let (lock, condition) = &*self.shared;
        let mut inner = lock.lock().map_err(|_| "Job queue unavailable")?;
        if let Some(id) = inner.active_keys.get(&(job_key.clone(), kind)) {
            return Ok(inner.jobs[id].clone());
        }
        let status = JobStatus {
            id: Uuid::new_v4().to_string(),
            asset_id: request.asset_id.clone(),
            cache_key: job_key.clone(),
            job_type: kind,
            state: JobState::Queued,
            progress: 0.0,
            error: None,
            phase: Some(
                if kind == JobType::Transcription {
                    "preparing"
                } else {
                    "queued"
                }
                .into(),
            ),
            processed_seconds: Some(0.0),
            total_seconds: Some(request.duration),
        };
        let cancel = Arc::new(AtomicBool::new(false));
        inner.active_keys.insert((job_key, kind), status.id.clone());
        inner.jobs.insert(status.id.clone(), status.clone());
        inner
            .cancellations
            .insert(status.id.clone(), Arc::clone(&cancel));
        inner.queue.push_back(QueuedJob {
            status: status.clone(),
            request,
            cancel,
        });
        condition.notify_one();
        self.emit(&status);
        Ok(status)
    }
    fn cached(&self, key: &str, kind: JobType) -> Result<bool, String> {
        match kind {
            JobType::Thumbnail => Ok(self.cache.artifact(key, "poster")?.is_some()),
            JobType::SceneDetection => Ok(!self.cache.scenes(key)?.is_empty()),
            JobType::SceneThumbnails => {
                let scenes = self.cache.scenes(key)?;
                Ok(!scenes.is_empty()
                    && scenes.iter().all(|scene| {
                        scene
                            .thumbnail_path
                            .as_ref()
                            .is_some_and(|path| Path::new(path).is_file())
                    }))
            }
            JobType::Waveform => Ok(self.cache.waveform(key)?.is_some()),
            JobType::Proxy => Ok(self.cache.proxy(key)?.is_some()),
            JobType::Transcription => Ok(self.cache.transcript_by_config(key)?.is_some()),
        }
    }
    fn execute(&self, mut job: QueuedJob) {
        let started = Instant::now();
        job.status.state = JobState::Running;
        job.status.phase = Some(
            if job.status.job_type == JobType::Transcription {
                "loading-model"
            } else {
                "running"
            }
            .into(),
        );
        self.update(job.status.clone());
        let result = run_job(
            &self.cache,
            &self.app,
            &self.models_dir,
            &self.engine_dir,
            &job,
        );
        job.status.state = match &result {
            Ok(()) => JobState::Completed,
            Err(error) if error == "cancelled" => JobState::Cancelled,
            Err(_) => JobState::Failed,
        };
        job.status.progress = if result.is_ok() {
            1.0
        } else {
            job.status.progress
        };
        job.status.error = result.err();
        if job.status.state == JobState::Completed {
            job.status.phase = Some("finalizing".into());
            job.status.processed_seconds = job.status.total_seconds;
        }
        self.update(job.status.clone());
        eprintln!(
            "analysis job={} asset={} type={:?} state={:?} duration_ms={} error={:?}",
            job.status.id,
            job.status.asset_id,
            job.status.job_type,
            job.status.state,
            started.elapsed().as_millis(),
            job.status.error
        );
    }
    fn update(&self, status: JobStatus) {
        let (lock, _) = &*self.shared;
        if let Ok(mut inner) = lock.lock() {
            inner.jobs.insert(status.id.clone(), status.clone());
            if matches!(
                status.state,
                JobState::Completed | JobState::Failed | JobState::Cancelled
            ) {
                inner
                    .active_keys
                    .remove(&(status.cache_key.clone(), status.job_type));
                inner.cancellations.remove(&status.id);
            }
        }
        self.emit(&status);
    }
    fn emit(&self, status: &JobStatus) {
        let _ = self.app.emit("analysis-job", status);
    }
    pub fn cancel(&self, id: &str) -> Result<(), String> {
        let (lock, _) = &*self.shared;
        let mut inner = lock.lock().map_err(|_| "Job queue unavailable")?;
        if let Some(position) = inner.queue.iter().position(|job| job.status.id == id) {
            let mut job = inner.queue.remove(position).unwrap();
            job.status.state = JobState::Cancelled;
            inner
                .active_keys
                .remove(&(job.status.cache_key.clone(), job.status.job_type));
            inner.jobs.insert(id.into(), job.status.clone());
            inner.cancellations.remove(id);
            self.emit(&job.status);
            return Ok(());
        }
        if let Some(flag) = inner.cancellations.get(id) {
            flag.store(true, Ordering::Release);
            return Ok(());
        }
        Err("Analysis job not found".into())
    }
    pub fn snapshot(&self, path: &str) -> Result<AnalysisSnapshot, String> {
        let fp = fingerprint(path)?;
        Ok(AnalysisSnapshot {
            cache_key: fp.key.clone(),
            poster_path: self.cache.artifact(&fp.key, "poster")?,
            scenes: self.cache.scenes(&fp.key)?,
            waveform: self.cache.waveform(&fp.key)?,
            proxy_path: self.cache.proxy(&fp.key)?,
            transcript: self.cache.transcript(&fp.key)?,
        })
    }
    pub fn clear(&self, path: &str) -> Result<(), String> {
        let fp = fingerprint(path)?;
        self.cache.clear(&fp.key)
    }
}

pub fn proxy_eligible(width: u32, height: u32, codec: &str, fps: f64) -> bool {
    width >= 3840
        || height >= 2160
        || matches!(codec.to_ascii_lowercase().as_str(), "hevc" | "h265" | "av1")
        || fps > 60.0
}

fn run_job(
    cache: &AnalysisCache,
    app: &AppHandle,
    models_dir: &Path,
    engine_dir: &Path,
    job: &QueuedJob,
) -> Result<(), String> {
    match job.status.job_type {
        JobType::Thumbnail => thumbnail(cache, job),
        JobType::SceneDetection => scenes(cache, job),
        JobType::SceneThumbnails => scene_thumbnails(cache, job),
        JobType::Waveform => waveform(cache, job),
        JobType::Proxy => proxy(cache, app, job),
        JobType::Transcription => transcription(cache, job, models_dir, engine_dir),
    }
}

fn validate_transcription_config(config: &TranscriptionConfig) -> Result<(), String> {
    if !matches!(config.model.as_str(), "tiny" | "base" | "small" | "medium")
        || !matches!(config.language.as_str(), "auto" | "en" | "id")
        || !matches!(config.device.as_str(), "auto" | "cpu")
        || !config.word_timestamps
    {
        return Err("Unsupported transcription configuration".into());
    }
    Ok(())
}

fn transcription_cache_key(
    media_key: &str,
    config: &TranscriptionConfig,
) -> Result<String, String> {
    validate_transcription_config(config)?;
    use sha2::Digest;
    let mut digest = sha2::Sha256::new();
    digest.update(media_key.as_bytes());
    digest.update(b"faster-whisper:1");
    digest.update(serde_json::to_vec(config).map_err(|e| e.to_string())?);
    Ok(hex::encode(digest.finalize()))
}
fn atomic_promote(temp: &Path, final_path: &Path) -> Result<(), String> {
    fs::rename(temp, final_path).map_err(|e| e.to_string())
}
fn command_output_cancellable(mut command: Command, cancel: &AtomicBool) -> Result<String, String> {
    command.stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Process diagnostics unavailable")?;
    let diagnostics = Arc::new(Mutex::new(VecDeque::<String>::new()));
    let target = Arc::clone(&diagnostics);
    let drain = thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Ok(mut lines) = target.lock() {
                if lines.len() == 10_000 {
                    lines.pop_front();
                }
                lines.push_back(line);
            }
        }
    });
    let status = loop {
        if cancel.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = drain.join();
            return Err("cancelled".into());
        }
        if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
            break status;
        }
        thread::sleep(Duration::from_millis(50));
    };
    let _ = drain.join();
    let output = diagnostics
        .lock()
        .map(|lines| lines.iter().cloned().collect::<Vec<_>>().join("\n"))
        .unwrap_or_default();
    if status.success() {
        Ok(output)
    } else {
        Err(output
            .lines()
            .rev()
            .take(40)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n"))
    }
}

fn json_command_cancellable(mut command: Command, cancel: &AtomicBool) -> Result<String, String> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let mut stdout = child
        .stdout
        .take()
        .ok_or("Transcription output unavailable")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Transcription diagnostics unavailable")?;
    let diagnostics = Arc::new(Mutex::new(VecDeque::<String>::new()));
    let target = Arc::clone(&diagnostics);
    let drain = thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Ok(mut lines) = target.lock() {
                if lines.len() == 200 {
                    lines.pop_front();
                }
                lines.push_back(line);
            }
        }
    });
    let output = Arc::new(Mutex::new(Vec::new()));
    let output_target = Arc::clone(&output);
    let read_stdout = thread::spawn(move || {
        stdout.read_to_end(&mut output_target.lock().expect("transcription output"))
    });
    let status = loop {
        if cancel.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = drain.join();
            let _ = read_stdout.join();
            return Err("cancelled".into());
        }
        if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
            break status;
        }
        thread::sleep(Duration::from_millis(50));
    };
    let _ = drain.join();
    let _ = read_stdout.join();
    if !status.success() {
        return Err(diagnostics
            .lock()
            .map(|lines| lines.iter().cloned().collect::<Vec<_>>().join("\n"))
            .unwrap_or_else(|_| "Transcription failed".into()));
    }
    let bytes = output
        .lock()
        .map_err(|_| "Transcription output unavailable")?;
    if bytes.len() > 64 * 1024 * 1024 {
        return Err("Transcription output exceeded safety limit".into());
    }
    String::from_utf8(bytes.clone()).map_err(|_| "Transcription output was not UTF-8".into())
}

fn transcription(
    cache: &AnalysisCache,
    job: &QueuedJob,
    models_dir: &Path,
    engine_dir: &Path,
) -> Result<(), String> {
    let config = job
        .request
        .transcription
        .as_ref()
        .ok_or("Missing transcription config")?;
    validate_transcription_config(config)?;
    let model_path = models_dir.join(&config.model);
    if !model_path.is_dir() {
        return Err(format!(
            "Model '{}' is not installed. Import it into {}",
            config.model,
            models_dir.display()
        ));
    }
    if !engine_dir.join("viso_engine").is_dir() {
        return Err("VISO Python engine was not found".into());
    }
    let python = std::env::var("VISO_PYTHON").unwrap_or_else(|_| "python3".into());
    let mut command = Command::new(python);
    command.env("PYTHONPATH", engine_dir).args([
        "-m",
        "viso_engine",
        "transcribe",
        &job.request.source_path,
        "--model-path",
        model_path.to_str().ok_or("Invalid model path")?,
        "--model",
        &config.model,
        "--language",
        &config.language,
        "--device",
        &config.device,
    ]);
    if config.vad {
        command.arg("--vad");
    }
    let output = json_command_cancellable(command, &job.cancel)?;
    let mut result: TranscriptResult = serde_json::from_str(&output)
        .map_err(|error| format!("Invalid transcription output: {error}"))?;
    result.run_id = Uuid::new_v4().to_string();
    let media = fingerprint(&job.request.source_path)?;
    cache.set_transcript(&media.key, &job.status.cache_key, &config.language, &result)
}
fn thumbnail(cache: &AnalysisCache, job: &QueuedJob) -> Result<(), String> {
    if cache.artifact(&job.status.cache_key, "poster")?.is_some() {
        return Ok(());
    }
    let dir = cache.artifact_dir(&job.status.cache_key)?;
    let temp = dir.join("poster.tmp.jpg");
    let final_path = dir.join("poster.jpg");
    let seek = (job.request.duration * 0.1).clamp(0.1, 30.0).to_string();
    let mut command = Command::new("ffmpeg");
    command.args([
        "-y",
        "-ss",
        &seek,
        "-i",
        &job.request.source_path,
        "-frames:v",
        "1",
        "-vf",
        "scale='if(gt(iw,ih),min(480,iw),-2)':'if(gt(iw,ih),-2,min(480,ih))'",
        temp.to_str().unwrap(),
    ]);
    command_output_cancellable(command, &job.cancel).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })?;
    atomic_promote(&temp, &final_path)?;
    cache.set_artifact(&job.status.cache_key, "poster", &final_path)
}
fn scenes(cache: &AnalysisCache, job: &QueuedJob) -> Result<(), String> {
    if !cache.scenes(&job.status.cache_key)?.is_empty() {
        return Ok(());
    }
    let mut command = Command::new("ffmpeg");
    command.args([
        "-i",
        &job.request.source_path,
        "-filter:v",
        "select='gt(scene,0.3)',showinfo",
        "-f",
        "null",
        "-",
    ]);
    let stderr = command_output_cancellable(command, &job.cancel)?;
    let mut cuts = vec![0.0];
    for line in stderr.lines() {
        if let Some(rest) = line.split("pts_time:").nth(1) {
            if let Some(value) = rest
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<f64>().ok())
            {
                if value > 0.01 && value < job.request.duration - 0.01 {
                    cuts.push(value);
                }
            }
        }
    }
    let ranges = build_scene_ranges(cuts, job.request.duration)?;
    cache.set_scenes(&job.status.cache_key, &ranges)
}

fn build_scene_ranges(mut cuts: Vec<f64>, duration: f64) -> Result<Vec<(f64, f64)>, String> {
    if !duration.is_finite() || duration <= 0.0 {
        return Err("Invalid media duration for scene detection".into());
    }
    cuts.retain(|cut| cut.is_finite() && *cut > 0.01 && *cut < duration - 0.01);
    cuts.push(0.0);
    cuts.sort_by(|left, right| left.total_cmp(right));
    cuts.dedup_by(|left, right| (*left - *right).abs() < 0.05);
    cuts.push(duration);
    let ranges = cuts
        .windows(2)
        .filter_map(|window| (window[1] - window[0] > 0.01).then_some((window[0], window[1])))
        .collect::<Vec<_>>();
    if ranges.first().is_none_or(|scene| scene.0.abs() > 1e-6)
        || ranges
            .last()
            .is_none_or(|scene| (scene.1 - duration).abs() > 0.01)
        || ranges.windows(2).any(|pair| pair[0].1 > pair[1].0 + 1e-6)
    {
        return Err("Invalid scene timing result".into());
    }
    Ok(ranges)
}
fn scene_thumbnails(cache: &AnalysisCache, job: &QueuedJob) -> Result<(), String> {
    let scenes = cache.scenes(&job.status.cache_key)?;
    if scenes.is_empty() {
        return Err("Scene metadata unavailable".into());
    }
    let dir = cache.artifact_dir(&job.status.cache_key)?.join("scenes");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for scene in scenes {
        if job.cancel.load(Ordering::Acquire) {
            return Err("cancelled".into());
        }
        let final_path = dir.join(format!("scene-{:04}.jpg", scene.index));
        if final_path.is_file() {
            continue;
        }
        let temp = dir.join(format!("scene-{:04}.tmp.jpg", scene.index));
        let seek = ((scene.start + scene.end) / 2.0).to_string();
        let mut command = Command::new("ffmpeg");
        command.args([
            "-y",
            "-ss",
            &seek,
            "-i",
            &job.request.source_path,
            "-frames:v",
            "1",
            "-vf",
            "scale=320:-2",
            temp.to_str().unwrap(),
        ]);
        command_output_cancellable(command, &job.cancel).inspect_err(|_| {
            let _ = fs::remove_file(&temp);
        })?;
        atomic_promote(&temp, &final_path)?;
        cache.set_scene_thumbnail(&job.status.cache_key, scene.index, &final_path)?;
    }
    Ok(())
}
fn waveform(cache: &AnalysisCache, job: &QueuedJob) -> Result<(), String> {
    if cache.waveform(&job.status.cache_key)?.is_some() {
        return Ok(());
    }
    if !job.request.has_audio {
        return cache.set_waveform(&job.status.cache_key, "not-applicable", &[]);
    }
    let mut child = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-i",
            &job.request.source_path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "100",
            "-f",
            "f32le",
            "pipe:1",
        ])
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut reader = child.stdout.take().ok_or("waveform pipe unavailable")?;
    let total = (job.request.duration * 100.0).ceil().max(1.0) as usize;
    let bins = total.min(2000);
    let mut peaks = vec![0.0f32; bins];
    let mut index = 0usize;
    let mut bytes = [0u8; 4096];
    loop {
        if job.cancel.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("cancelled".into());
        }
        let count = reader.read(&mut bytes).map_err(|e| e.to_string())?;
        if count == 0 {
            break;
        }
        for chunk in bytes[..count].chunks_exact(4) {
            let value = f32::from_le_bytes(chunk.try_into().unwrap())
                .abs()
                .clamp(0.0, 1.0);
            let bin = (index * bins / total).min(bins - 1);
            peaks[bin] = peaks[bin].max(value);
            index += 1;
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("Waveform decode failed".into());
    }
    cache.set_waveform(&job.status.cache_key, "ready", &peaks)
}
fn proxy(cache: &AnalysisCache, app: &AppHandle, job: &QueuedJob) -> Result<(), String> {
    if cache.proxy(&job.status.cache_key)?.is_some() {
        return Ok(());
    }
    let dir = cache.artifact_dir(&job.status.cache_key)?;
    let temp = dir.join("proxy.tmp.mp4");
    let final_path = dir.join("proxy.mp4");
    let args = build_proxy_args(&job.request, &temp);
    let mut child = Command::new("ffmpeg")
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("proxy progress unavailable")?;
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if job.cancel.load(Ordering::Acquire) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = fs::remove_file(&temp);
            return Err("cancelled".into());
        }
        if let Some(value) = line
            .strip_prefix("out_time_us=")
            .and_then(|v| v.parse::<f64>().ok())
        {
            let mut status = job.status.clone();
            status.progress = (value / 1_000_000.0 / job.request.duration).clamp(0.0, 1.0);
            let _ = app.emit("analysis-job", status);
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if !status.success() {
        let _ = fs::remove_file(&temp);
        return Err("Proxy generation failed".into());
    }
    let proxy_duration = probe_duration(&temp).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })?;
    let tolerance = (job.request.duration * 0.005).max(0.25);
    if (proxy_duration - job.request.duration).abs() > tolerance {
        let _ = fs::remove_file(&temp);
        return Err(format!(
            "Proxy duration mismatch: source {:.3}s, proxy {:.3}s",
            job.request.duration, proxy_duration
        ));
    }
    atomic_promote(&temp, &final_path)?;
    cache.set_proxy(
        &job.status.cache_key,
        &final_path,
        job.request.width.min(1280),
        job.request.height.min(720),
        proxy_duration,
    )
}

fn probe_duration(path: &Path) -> Result<f64, String> {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path.to_str().ok_or("Invalid proxy path")?,
        ])
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err("Unable to validate proxy duration".into());
    }
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f64>()
        .map_err(|_| "Invalid proxy duration".into())
}

pub fn build_proxy_args(request: &AnalysisRequest, output: &Path) -> Vec<String> {
    let mut args = vec![
        "-y".into(),
        "-i".into(),
        request.source_path.clone(),
        "-vf".into(),
        "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease".into(),
        "-c:v".into(),
        "libx264".into(),
        "-preset".into(),
        "veryfast".into(),
        "-crf".into(),
        "24".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
    ];
    if request.has_audio {
        args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), "128k".into()]);
    } else {
        args.push("-an".into());
    }
    args.extend([
        "-movflags".into(),
        "+faststart".into(),
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        output.to_string_lossy().into_owned(),
    ]);
    args
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn proxy_policy_is_deterministic() {
        assert!(proxy_eligible(3840, 2160, "h264", 30.0));
        assert!(proxy_eligible(1920, 1080, "hevc", 30.0));
        assert!(!proxy_eligible(1920, 1080, "h264", 30.0));
    }

    #[test]
    fn scene_ranges_are_sorted_and_cover_source() {
        let ranges = build_scene_ranges(vec![4.0, f64::NAN, -1.0, 2.0, 2.01], 6.0).unwrap();
        assert_eq!(ranges.first(), Some(&(0.0, 2.0)));
        assert_eq!(ranges.last().map(|scene| scene.1), Some(6.0));
        assert!(ranges.iter().all(|scene| scene.1 > scene.0));
        assert!(ranges
            .iter()
            .all(|scene| ((scene.0 + scene.1) / 2.0) > scene.0));
    }
    #[test]
    fn proxy_arguments_are_webview_compatible() {
        let request = AnalysisRequest {
            asset_id: "a".into(),
            source_path: "/source.mp4".into(),
            duration: 2.0,
            width: 3840,
            height: 2160,
            fps: 30.0,
            codec: "hevc".into(),
            has_audio: true,
            force_proxy: true,
            transcription: None,
        };
        let args = build_proxy_args(&request, Path::new("/proxy.mp4"));
        assert!(args.contains(&"libx264".into()));
        assert!(args.contains(&"yuv420p".into()));
        assert!(args.contains(&"aac".into()));
        assert!(args.windows(2).any(|pair| pair == ["-progress", "pipe:1"]));
    }

    #[test]
    fn synthetic_media_analysis_pipeline_when_ffmpeg_is_available() {
        if Command::new("ffmpeg").arg("-version").output().is_err() {
            eprintln!("Skipping media-analysis smoke test: FFmpeg unavailable");
            return;
        }
        let root = std::env::temp_dir().join(format!("viso-analysis-test-{}", std::process::id()));
        let source = root.join("source.mp4");
        fs::create_dir_all(&root).unwrap();
        let generated = Command::new("ffmpeg")
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=red:s=160x90:r=30:d=1",
                "-f",
                "lavfi",
                "-i",
                "color=blue:s=160x90:r=30:d=1",
                "-f",
                "lavfi",
                "-i",
                "color=green:s=160x90:r=30:d=1",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=3",
                "-filter_complex",
                "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]",
                "-map",
                "[v]",
                "-map",
                "3:a",
                "-c:v",
                "libx264",
                "-c:a",
                "aac",
                source.to_str().unwrap(),
            ])
            .output()
            .unwrap();
        assert!(
            generated.status.success(),
            "{}",
            String::from_utf8_lossy(&generated.stderr)
        );
        let original = fs::metadata(&source).unwrap();
        let cache = AnalysisCache::new(root.join("cache")).unwrap();
        let fp = fingerprint(source.to_str().unwrap()).unwrap();
        cache
            .upsert_media(&fp.key, source.to_str().unwrap(), &fp, 3.0)
            .unwrap();
        let request = AnalysisRequest {
            asset_id: "asset".into(),
            source_path: source.to_string_lossy().into_owned(),
            duration: 3.0,
            width: 160,
            height: 90,
            fps: 30.0,
            codec: "h264".into(),
            has_audio: true,
            force_proxy: true,
            transcription: None,
        };
        let make_job = |kind| QueuedJob {
            status: JobStatus {
                id: Uuid::new_v4().to_string(),
                asset_id: "asset".into(),
                cache_key: fp.key.clone(),
                job_type: kind,
                state: JobState::Running,
                progress: 0.0,
                error: None,
                phase: None,
                processed_seconds: None,
                total_seconds: Some(3.0),
            },
            request: request.clone(),
            cancel: Arc::new(AtomicBool::new(false)),
        };
        thumbnail(&cache, &make_job(JobType::Thumbnail)).unwrap();
        scenes(&cache, &make_job(JobType::SceneDetection)).unwrap();
        scene_thumbnails(&cache, &make_job(JobType::SceneThumbnails)).unwrap();
        waveform(&cache, &make_job(JobType::Waveform)).unwrap();
        assert!(cache.artifact(&fp.key, "poster").unwrap().is_some());
        let detected = cache.scenes(&fp.key).unwrap();
        assert!(detected.len() >= 3, "detected {} scenes", detected.len());
        assert!(detected.iter().all(|scene| scene.duration > 0.0));
        assert!(detected.iter().all(|scene| scene
            .thumbnail_path
            .as_ref()
            .is_some_and(|path| Path::new(path).is_file())));
        assert_eq!(cache.waveform(&fp.key).unwrap().unwrap().state, "ready");
        let mut silent_job = make_job(JobType::Waveform);
        silent_job.status.cache_key = "b".repeat(64);
        silent_job.request.has_audio = false;
        waveform(&cache, &silent_job).unwrap();
        assert_eq!(
            cache
                .waveform(&silent_job.status.cache_key)
                .unwrap()
                .unwrap()
                .state,
            "not-applicable"
        );

        let proxy_temp = root.join("proxy.tmp.mp4");
        let proxy_final = root.join("proxy.mp4");
        let proxy_output = Command::new("ffmpeg")
            .args(build_proxy_args(&request, &proxy_temp))
            .output()
            .unwrap();
        assert!(
            proxy_output.status.success(),
            "{}",
            String::from_utf8_lossy(&proxy_output.stderr)
        );
        atomic_promote(&proxy_temp, &proxy_final).unwrap();
        let duration = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                proxy_final.to_str().unwrap(),
            ])
            .output()
            .unwrap();
        let seconds: f64 = String::from_utf8_lossy(&duration.stdout)
            .trim()
            .parse()
            .unwrap();
        assert!((seconds - 3.0).abs() < 0.15);
        let dimensions = Command::new("ffprobe")
            .args([
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0:s=x",
                proxy_final.to_str().unwrap(),
            ])
            .output()
            .unwrap();
        let dimensions = String::from_utf8_lossy(&dimensions.stdout);
        let (width, height) = dimensions.trim().split_once('x').unwrap();
        assert!(width.parse::<u32>().unwrap() <= 1280);
        assert!(height.parse::<u32>().unwrap() <= 720);
        let after = fs::metadata(&source).unwrap();
        assert_eq!(original.len(), after.len());
        assert_eq!(original.modified().unwrap(), after.modified().unwrap());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn transcription_config_is_safe_and_changes_cache_identity() {
        let config = TranscriptionConfig {
            model: "tiny".into(),
            language: "auto".into(),
            device: "cpu".into(),
            word_timestamps: true,
            vad: true,
        };
        let first = transcription_cache_key("media", &config).unwrap();
        let mut changed = config.clone();
        changed.language = "id".into();
        assert_ne!(first, transcription_cache_key("media", &changed).unwrap());
        changed.model = "../escape".into();
        assert!(transcription_cache_key("media", &changed).is_err());
    }
}
