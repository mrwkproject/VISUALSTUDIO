use rusqlite::{params, Connection};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

const SCHEMA_VERSION: i64 = 1;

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
            return Err(format!("Unsupported analysis cache schema {version}"));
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
        for table in ["artifacts", "scenes", "waveforms", "proxies", "media_cache"] {
            connection
                .execute(&format!("DELETE FROM {table} WHERE cache_key=?1"), [key])
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }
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
        assert_eq!(cache.schema_version().unwrap(), 1);
        let safe = "a".repeat(64);
        assert!(cache.artifact_dir(&safe).unwrap().ends_with(&safe));
    }
}
