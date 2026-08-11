use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

const SCHEMA_VERSION: i64 = 2;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptSegment {
    pub index: usize,
    pub start: f64,
    pub end: f64,
    pub text: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptWord {
    pub index: usize,
    pub segment_index: usize,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub probability: Option<f64>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptResult {
    #[serde(default)]
    pub run_id: String,
    pub language: String,
    pub duration: f64,
    pub engine: String,
    pub engine_version: String,
    pub model: String,
    pub segments: Vec<TranscriptSegment>,
    pub words: Vec<TranscriptWord>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFingerprint {
    pub version: u8,
    pub size: u64,
    pub modified_ns: u128,
    pub key: String,
}

#[derive(Clone)]
pub struct AnalysisCache {
    root: PathBuf,
    database: PathBuf,
}

impl AnalysisCache {
    fn resolve_relative(&self, relative: &str) -> Result<PathBuf, String> {
        let value = Path::new(relative);
        if value.is_absolute()
            || value.components().any(|component| {
                matches!(
                    component,
                    Component::ParentDir | Component::RootDir | Component::Prefix(_)
                )
            })
        {
            return Err("Unsafe artifact path in cache database".into());
        }
        Ok(self.root.join(value))
    }
    pub fn new(app_cache: PathBuf) -> Result<Self, String> {
        let root = app_cache.join("viso");
        fs::create_dir_all(root.join("artifacts")).map_err(|error| error.to_string())?;
        let cache = Self {
            database: root.join("analysis.sqlite3"),
            root,
        };
        cache.initialize()?;
        Ok(cache)
    }

    fn connection(&self) -> Result<Connection, String> {
        Connection::open(&self.database).map_err(|error| error.to_string())
    }

    fn initialize(&self) -> Result<(), String> {
        let connection = self.connection()?;
        connection
            .execute_batch(
                "PRAGMA journal_mode=WAL;
                 CREATE TABLE IF NOT EXISTS schema_meta(version INTEGER NOT NULL);
                 INSERT INTO schema_meta(version) SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM schema_meta);
                 CREATE TABLE IF NOT EXISTS media_cache(
                   cache_key TEXT PRIMARY KEY, source_path TEXT NOT NULL, fingerprint_json TEXT NOT NULL,
                   duration REAL NOT NULL, analysis_version INTEGER NOT NULL, updated_at TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS artifacts(
                   cache_key TEXT NOT NULL, kind TEXT NOT NULL, relative_path TEXT NOT NULL,
                   state TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(cache_key, kind));
                 CREATE TABLE IF NOT EXISTS scenes(
                   cache_key TEXT NOT NULL, scene_index INTEGER NOT NULL, start REAL NOT NULL,
                   end REAL NOT NULL, thumbnail_path TEXT, PRIMARY KEY(cache_key, scene_index));
                 CREATE TABLE IF NOT EXISTS waveforms(
                   cache_key TEXT PRIMARY KEY, state TEXT NOT NULL, peaks_json TEXT NOT NULL,
                   sample_count INTEGER NOT NULL, analysis_version INTEGER NOT NULL);
                 CREATE TABLE IF NOT EXISTS proxies(
                   cache_key TEXT PRIMARY KEY, relative_path TEXT NOT NULL, width INTEGER NOT NULL,
                   height INTEGER NOT NULL, duration REAL NOT NULL, file_size INTEGER NOT NULL,
                   state TEXT NOT NULL);",
            )
            .map_err(|error| error.to_string())?;
        let version: i64 = connection
            .query_row("SELECT version FROM schema_meta LIMIT 1", [], |row| {
                row.get(0)
            })
            .map_err(|error| error.to_string())?;
        if version != SCHEMA_VERSION {
            if version == 1 {
                connection.execute_batch(
                    "BEGIN IMMEDIATE;
                     CREATE TABLE IF NOT EXISTS transcription_runs(
                       id TEXT PRIMARY KEY, media_cache_key TEXT NOT NULL, config_key TEXT NOT NULL UNIQUE,
                       engine TEXT NOT NULL, engine_version TEXT NOT NULL, model TEXT NOT NULL,
                       language_requested TEXT NOT NULL, language_detected TEXT NOT NULL,
                       duration REAL NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
                     CREATE TABLE IF NOT EXISTS transcript_segments(
                       run_id TEXT NOT NULL, segment_index INTEGER NOT NULL, start REAL NOT NULL,
                       end REAL NOT NULL, text TEXT NOT NULL, PRIMARY KEY(run_id,segment_index));
                     CREATE TABLE IF NOT EXISTS transcript_words(
                       run_id TEXT NOT NULL, word_index INTEGER NOT NULL, segment_index INTEGER NOT NULL,
                       start REAL NOT NULL, end REAL NOT NULL, text TEXT NOT NULL, probability REAL,
                       PRIMARY KEY(run_id,word_index));
                     UPDATE schema_meta SET version=2;
                     COMMIT;",
                ).map_err(|error| error.to_string())?;
            } else {
                return Err(format!("Unsupported analysis cache schema {version}"));
            }
        }
        Ok(())
    }

    #[cfg(test)]
    fn schema_version(&self) -> Result<i64, String> {
        self.connection()?
            .query_row("SELECT version FROM schema_meta LIMIT 1", [], |row| {
                row.get(0)
            })
            .map_err(|error| error.to_string())
    }

    pub fn artifact_dir(&self, key: &str) -> Result<PathBuf, String> {
        if key.len() != 64 || !key.chars().all(|character| character.is_ascii_hexdigit()) {
            return Err("Unsafe cache key".into());
        }
        let directory = self.root.join("artifacts").join(key);
        fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
        Ok(directory)
    }

    pub fn upsert_media(
        &self,
        key: &str,
        source_path: &str,
        fingerprint: &MediaFingerprint,
        duration: f64,
    ) -> Result<(), String> {
        let connection = self.connection()?;
        connection.execute(
            "INSERT INTO media_cache(cache_key,source_path,fingerprint_json,duration,analysis_version,updated_at)
             VALUES(?1,?2,?3,?4,1,datetime('now'))
             ON CONFLICT(cache_key) DO UPDATE SET source_path=excluded.source_path,
             fingerprint_json=excluded.fingerprint_json,duration=excluded.duration,updated_at=datetime('now')",
            params![key, source_path, serde_json::to_string(fingerprint).map_err(|e|e.to_string())?, duration],
        ).map_err(|error|error.to_string())?;
        Ok(())
    }

    pub fn set_artifact(&self, key: &str, kind: &str, path: &Path) -> Result<(), String> {
        let relative = path
            .strip_prefix(&self.root)
            .map_err(|_| "Artifact escaped cache root")?;
        self.connection()?.execute(
            "INSERT INTO artifacts(cache_key,kind,relative_path,state,updated_at) VALUES(?1,?2,?3,'ready',datetime('now'))
             ON CONFLICT(cache_key,kind) DO UPDATE SET relative_path=excluded.relative_path,state='ready',updated_at=datetime('now')",
            params![key, kind, relative.to_string_lossy()],
        ).map_err(|error|error.to_string())?;
        Ok(())
    }

    pub fn artifact(&self, key: &str, kind: &str) -> Result<Option<String>, String> {
        let connection = self.connection()?;
        let result = connection.query_row(
            "SELECT relative_path FROM artifacts WHERE cache_key=?1 AND kind=?2 AND state='ready'",
            params![key, kind],
            |row| row.get::<_, String>(0),
        );
        match result {
            Ok(relative) => {
                let path = self.resolve_relative(&relative)?;
                Ok(path.is_file().then(|| path.to_string_lossy().into_owned()))
            }
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    pub fn set_scenes(&self, key: &str, scenes: &[(f64, f64)]) -> Result<(), String> {
        let mut connection = self.connection()?;
        let transaction = connection.transaction().map_err(|e| e.to_string())?;
        transaction
            .execute("DELETE FROM scenes WHERE cache_key=?1", [key])
            .map_err(|e| e.to_string())?;
        for (index, (start, end)) in scenes.iter().enumerate() {
            transaction
                .execute(
                    "INSERT INTO scenes(cache_key,scene_index,start,end) VALUES(?1,?2,?3,?4)",
                    params![key, index, start, end],
                )
                .map_err(|e| e.to_string())?;
        }
        transaction.commit().map_err(|e| e.to_string())
    }

    pub fn set_scene_thumbnail(&self, key: &str, index: usize, path: &Path) -> Result<(), String> {
        let relative = path
            .strip_prefix(&self.root)
            .map_err(|_| "Artifact escaped cache root")?
            .to_string_lossy();
        self.connection()?
            .execute(
                "UPDATE scenes SET thumbnail_path=?3 WHERE cache_key=?1 AND scene_index=?2",
                params![key, index, relative],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn scenes(&self, key: &str) -> Result<Vec<SceneRecord>, String> {
        let connection = self.connection()?;
        let mut statement=connection.prepare("SELECT scene_index,start,end,thumbnail_path FROM scenes WHERE cache_key=?1 ORDER BY scene_index").map_err(|e|e.to_string())?;
        let rows = statement
            .query_map([key], |row| {
                Ok((
                    row.get::<_, usize>(0)?,
                    row.get::<_, f64>(1)?,
                    row.get::<_, f64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        rows.map(|row| {
            let (index, start, end, relative) = row.map_err(|e| e.to_string())?;
            Ok(SceneRecord {
                index,
                start,
                end,
                duration: end - start,
                thumbnail_path: relative
                    .map(|path| self.resolve_relative(&path))
                    .transpose()?
                    .filter(|path| path.is_file())
                    .map(|path| path.to_string_lossy().into_owned()),
            })
        })
        .collect()
    }

    pub fn set_waveform(&self, key: &str, state: &str, peaks: &[f32]) -> Result<(), String> {
        self.connection()?.execute("INSERT INTO waveforms(cache_key,state,peaks_json,sample_count,analysis_version) VALUES(?1,?2,?3,?4,1) ON CONFLICT(cache_key) DO UPDATE SET state=excluded.state,peaks_json=excluded.peaks_json,sample_count=excluded.sample_count",params![key,state,serde_json::to_string(peaks).map_err(|e|e.to_string())?,peaks.len()]).map_err(|e|e.to_string())?;
        Ok(())
    }
    pub fn waveform(&self, key: &str) -> Result<Option<WaveformRecord>, String> {
        let connection = self.connection()?;
        let result = connection.query_row(
            "SELECT state,peaks_json FROM waveforms WHERE cache_key=?1",
            [key],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        );
        match result {
            Ok((state, json)) => Ok(Some(WaveformRecord {
                state,
                peaks: serde_json::from_str(&json).map_err(|e| e.to_string())?,
            })),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    pub fn set_proxy(
        &self,
        key: &str,
        path: &Path,
        width: u32,
        height: u32,
        duration: f64,
    ) -> Result<(), String> {
        let relative = path
            .strip_prefix(&self.root)
            .map_err(|_| "Artifact escaped cache root")?;
        let size = fs::metadata(path).map_err(|e| e.to_string())?.len();
        self.connection()?.execute("INSERT INTO proxies(cache_key,relative_path,width,height,duration,file_size,state) VALUES(?1,?2,?3,?4,?5,?6,'ready') ON CONFLICT(cache_key) DO UPDATE SET relative_path=excluded.relative_path,width=excluded.width,height=excluded.height,duration=excluded.duration,file_size=excluded.file_size,state='ready'",params![key,relative.to_string_lossy(),width,height,duration,size]).map_err(|e|e.to_string())?;
        Ok(())
    }
    pub fn proxy(&self, key: &str) -> Result<Option<String>, String> {
        let connection = self.connection()?;
        let result = connection.query_row(
            "SELECT relative_path FROM proxies WHERE cache_key=?1 AND state='ready'",
            [key],
            |row| row.get::<_, String>(0),
        );
        match result {
            Ok(relative) => {
                let path = self.resolve_relative(&relative)?;
                Ok(path.is_file().then(|| path.to_string_lossy().into_owned()))
            }
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    pub fn clear(&self, key: &str) -> Result<(), String> {
        let directory = self.artifact_dir(key)?;
        if directory.exists() {
            fs::remove_dir_all(&directory).map_err(|e| e.to_string())?;
        }
        let connection = self.connection()?;
        connection.execute("DELETE FROM transcript_words WHERE run_id IN (SELECT id FROM transcription_runs WHERE media_cache_key=?1)", [key]).map_err(|e| e.to_string())?;
        connection.execute("DELETE FROM transcript_segments WHERE run_id IN (SELECT id FROM transcription_runs WHERE media_cache_key=?1)", [key]).map_err(|e| e.to_string())?;
        connection
            .execute(
                "DELETE FROM transcription_runs WHERE media_cache_key=?1",
                [key],
            )
            .map_err(|e| e.to_string())?;
        for table in ["artifacts", "scenes", "waveforms", "proxies", "media_cache"] {
            connection
                .execute(&format!("DELETE FROM {table} WHERE cache_key=?1"), [key])
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn set_transcript(
        &self,
        media_key: &str,
        config_key: &str,
        requested_language: &str,
        result: &TranscriptResult,
    ) -> Result<(), String> {
        validate_transcript(result)?;
        let mut connection = self.connection()?;
        let transaction = connection
            .transaction()
            .map_err(|error| error.to_string())?;
        transaction.execute("DELETE FROM transcript_words WHERE run_id IN (SELECT id FROM transcription_runs WHERE config_key=?1)", [config_key]).map_err(|e| e.to_string())?;
        transaction.execute("DELETE FROM transcript_segments WHERE run_id IN (SELECT id FROM transcription_runs WHERE config_key=?1)", [config_key]).map_err(|e| e.to_string())?;
        transaction
            .execute(
                "DELETE FROM transcription_runs WHERE config_key=?1",
                [config_key],
            )
            .map_err(|e| e.to_string())?;
        transaction.execute("INSERT INTO transcription_runs(id,media_cache_key,config_key,engine,engine_version,model,language_requested,language_detected,duration,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'completed',datetime('now'),datetime('now'))", params![result.run_id,media_key,config_key,result.engine,result.engine_version,result.model,requested_language,result.language,result.duration]).map_err(|e| e.to_string())?;
        for segment in &result.segments {
            transaction.execute("INSERT INTO transcript_segments(run_id,segment_index,start,end,text) VALUES(?1,?2,?3,?4,?5)", params![result.run_id,segment.index,segment.start,segment.end,segment.text]).map_err(|e| e.to_string())?;
        }
        for word in &result.words {
            transaction.execute("INSERT INTO transcript_words(run_id,word_index,segment_index,start,end,text,probability) VALUES(?1,?2,?3,?4,?5,?6,?7)", params![result.run_id,word.index,word.segment_index,word.start,word.end,word.text,word.probability]).map_err(|e| e.to_string())?;
        }
        transaction.commit().map_err(|error| error.to_string())
    }

    pub fn transcript(&self, media_key: &str) -> Result<Option<TranscriptResult>, String> {
        let connection = self.connection()?;
        let run = connection.query_row("SELECT id,language_detected,duration,engine,engine_version,model FROM transcription_runs WHERE media_cache_key=?1 AND status='completed' ORDER BY updated_at DESC LIMIT 1", [media_key], |row| Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?,row.get::<_,f64>(2)?,row.get::<_,String>(3)?,row.get::<_,String>(4)?,row.get::<_,String>(5)?)));
        let (run_id, language, duration, engine, engine_version, model) = match run {
            Ok(value) => value,
            Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(None),
            Err(error) => return Err(error.to_string()),
        };
        let mut statement = connection.prepare("SELECT segment_index,start,end,text FROM transcript_segments WHERE run_id=?1 ORDER BY segment_index").map_err(|e|e.to_string())?;
        let segments = statement
            .query_map([&run_id], |row| {
                Ok(TranscriptSegment {
                    index: row.get(0)?,
                    start: row.get(1)?,
                    end: row.get(2)?,
                    text: row.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        let mut statement = connection.prepare("SELECT word_index,segment_index,start,end,text,probability FROM transcript_words WHERE run_id=?1 ORDER BY word_index").map_err(|e|e.to_string())?;
        let words = statement
            .query_map([&run_id], |row| {
                Ok(TranscriptWord {
                    index: row.get(0)?,
                    segment_index: row.get(1)?,
                    start: row.get(2)?,
                    end: row.get(3)?,
                    text: row.get(4)?,
                    probability: row.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(Some(TranscriptResult {
            run_id,
            language,
            duration,
            engine,
            engine_version,
            model,
            segments,
            words,
        }))
    }
    pub fn transcript_by_config(&self, config_key: &str) -> Result<Option<String>, String> {
        let connection = self.connection()?;
        match connection.query_row(
            "SELECT id FROM transcription_runs WHERE config_key=?1 AND status='completed'",
            [config_key],
            |row| row.get::<_, String>(0),
        ) {
            Ok(id) => Ok(Some(id)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }
}

pub fn validate_transcript(result: &TranscriptResult) -> Result<(), String> {
    if !result.duration.is_finite() || result.duration < 0.0 {
        return Err("Invalid transcript duration".into());
    }
    let mut previous = 0.0;
    for word in &result.words {
        if !word.start.is_finite()
            || !word.end.is_finite()
            || word.start < previous
            || word.end < word.start
            || word.end > result.duration + 0.25
        {
            return Err("Invalid transcript word timing".into());
        }
        previous = word.start;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneRecord {
    pub index: usize,
    pub start: f64,
    pub end: f64,
    pub duration: f64,
    pub thumbnail_path: Option<String>,
}
#[derive(Serialize)]
pub struct WaveformRecord {
    pub state: String,
    pub peaks: Vec<f32>,
}

pub fn fingerprint(path: &str) -> Result<MediaFingerprint, String> {
    let canonical = fs::canonicalize(path).map_err(|error| error.to_string())?;
    let metadata = fs::metadata(&canonical).map_err(|error| error.to_string())?;
    let modified_ns = metadata
        .modified()
        .map_err(|e| e.to_string())?
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let mut digest = Sha256::new();
    digest.update(canonical.to_string_lossy().as_bytes());
    digest.update(metadata.len().to_le_bytes());
    digest.update(modified_ns.to_le_bytes());
    Ok(MediaFingerprint {
        version: 1,
        size: metadata.len(),
        modified_ns,
        key: hex::encode(digest.finalize()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fingerprint_changes_with_metadata() {
        let folder = std::env::temp_dir().join(format!("viso-cache-test-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("a.mp4");
        fs::write(&file, b"a").unwrap();
        let first = fingerprint(file.to_str().unwrap()).unwrap();
        fs::write(&file, b"longer").unwrap();
        let second = fingerprint(file.to_str().unwrap()).unwrap();
        assert_ne!(first.key, second.key);
        let _ = fs::remove_dir_all(folder);
    }
    #[test]
    fn rejects_unsafe_artifact_key() {
        let cache = AnalysisCache::new(
            std::env::temp_dir().join(format!("viso-db-test-{}", std::process::id())),
        )
        .unwrap();
        assert!(cache.artifact_dir("../escape").is_err());
        assert!(cache.resolve_relative("../../source.mp4").is_err());
        assert!(cache.resolve_relative("/etc/passwd").is_err());
        assert_eq!(cache.schema_version().unwrap(), 2);
        let safe = "a".repeat(64);
        assert!(cache.artifact_dir(&safe).unwrap().ends_with(&safe));
    }
    #[test]
    fn migrates_v1_database_and_round_trips_transcript() {
        let root =
            std::env::temp_dir().join(format!("viso-migration-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("viso")).unwrap();
        let db = Connection::open(root.join("viso/analysis.sqlite3")).unwrap();
        db.execute_batch("CREATE TABLE schema_meta(version INTEGER NOT NULL); INSERT INTO schema_meta VALUES(1);").unwrap();
        drop(db);
        let cache = AnalysisCache::new(root.clone()).unwrap();
        assert_eq!(cache.schema_version().unwrap(), 2);
        let result = TranscriptResult {
            run_id: "run".into(),
            language: "id".into(),
            duration: 2.0,
            engine: "fixture".into(),
            engine_version: "1".into(),
            model: "tiny".into(),
            segments: vec![TranscriptSegment {
                index: 0,
                start: 0.0,
                end: 1.0,
                text: "Halo".into(),
            }],
            words: vec![TranscriptWord {
                index: 0,
                segment_index: 0,
                start: 0.0,
                end: 1.0,
                text: "Halo".into(),
                probability: Some(0.9),
            }],
        };
        cache
            .set_transcript("media", "config", "auto", &result)
            .unwrap();
        assert_eq!(
            cache.transcript("media").unwrap().unwrap().words[0].text,
            "Halo"
        );
        let _ = fs::remove_dir_all(root);
    }
}
