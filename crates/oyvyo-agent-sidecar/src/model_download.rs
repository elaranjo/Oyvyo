use fs2::available_space as fs_available_space;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;

const SHOWUI_MODEL: Artifact = Artifact {
    url: "https://huggingface.co/localattention/ShowUI-2B-Q4_K_M-GGUF/resolve/cfd699cde040d7957268808340f60fbf46764085/showui-2b-q4_k_m.gguf",
    filename: "showui-2b-q4_k_m.gguf",
    bytes: 1_117_319_680,
    sha256: "b0b54bed46b8ff5aa242d5006fd38aec06adf262ac762f51f067e5526096e34c",
    revision: "cfd699cde040d7957268808340f60fbf46764085",
    license: "MIT",
};
const SHOWUI_MMPROJ: Artifact = Artifact {
    url: "https://huggingface.co/ggml-org/Qwen2-VL-2B-Instruct-GGUF/resolve/bb307c036e8a1ed7b663bbd0c35b41c4c9294cfd/mmproj-Qwen2-VL-2B-Instruct-f16.gguf",
    filename: "mmproj-Qwen2-VL-2B-Instruct-f16.gguf",
    bytes: 1_331_656_160,
    sha256: "ecb20cabcdd8dbc277de06bd6eb980aeb2adfaaba9f199a434e328d205675d03",
    revision: "bb307c036e8a1ed7b663bbd0c35b41c4c9294cfd",
    license: "Apache-2.0",
};
const QWEN_MODEL: Artifact = Artifact {
    url: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf",
    filename: "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    bytes: 491_400_032,
    sha256: "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
    revision: "9217f5db79a29953eb74d5343926648285ec7e67",
    license: "Apache-2.0",
};

fn available_space(path: &Path) -> std::io::Result<u64> {
    fs_available_space(path)
}

#[derive(Clone, Copy)]
struct Artifact {
    url: &'static str,
    filename: &'static str,
    bytes: u64,
    sha256: &'static str,
    revision: &'static str,
    license: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct ModelDownloadStatus {
    pub model_id: String,
    pub status: String,
    pub file: Option<String>,
    pub received: u64,
    pub total: u64,
    pub error: Option<String>,
}

impl ModelDownloadStatus {
    fn idle(model_id: &str, status: &str) -> Self {
        Self {
            model_id: model_id.to_owned(),
            status: status.to_owned(),
            file: None,
            received: 0,
            total: 0,
            error: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct FileVersion {
    path: PathBuf,
    bytes: u64,
    modified: std::time::SystemTime,
    #[cfg(unix)]
    identity: (u64, u64),
}

/// Created only from a completed pinned-catalog verification. Metadata is an
/// invalidation witness, not an immutable filesystem/content lock.
#[derive(Clone)]
pub struct ModelIntegrityLease {
    models_dir: PathBuf,
    model_id: String,
    files: Vec<Artifact>,
    snapshot: Vec<FileVersion>,
}
impl ModelIntegrityLease {
    pub fn validate(&self) -> Result<(), String> {
        if file_versions(&self.models_dir, &self.model_id, &self.files)
            .ok()
            .as_ref()
            == Some(&self.snapshot)
        {
            Ok(())
        } else {
            Err("verified model artifacts changed".into())
        }
    }
    pub fn is_for_model(&self, model_id: &str) -> bool {
        self.model_id == model_id
    }
    pub fn is_for_directory(&self, directory: &Path) -> bool {
        fs::canonicalize(&self.models_dir).ok().as_deref() == Some(directory)
    }
    pub fn matches(&self, other: &Self) -> bool {
        self.models_dir == other.models_dir
            && self.model_id == other.model_id
            && self.snapshot == other.snapshot
    }
}

pub struct ModelDownloadManager {
    models_dir: PathBuf,
    states: Arc<Mutex<HashMap<String, ModelDownloadStatus>>>,
    cancel: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    available_space: fn(&Path) -> std::io::Result<u64>,
    gate: Arc<Mutex<()>>,
    stopped: Arc<AtomicBool>,
    verified: Arc<Mutex<HashMap<String, Vec<FileVersion>>>>,
    done: Arc<Condvar>,
    supervisor: bool,
}

impl Clone for ModelDownloadManager {
    fn clone(&self) -> Self {
        Self {
            models_dir: self.models_dir.clone(),
            states: Arc::clone(&self.states),
            cancel: Arc::clone(&self.cancel),
            available_space: self.available_space,
            gate: Arc::clone(&self.gate),
            stopped: Arc::clone(&self.stopped),
            verified: Arc::clone(&self.verified),
            done: Arc::clone(&self.done),
            supervisor: false,
        }
    }
}
impl Drop for ModelDownloadManager {
    fn drop(&mut self) {
        if self.supervisor {
            self.cancel_all();
        }
    }
}

impl ModelDownloadManager {
    pub fn from_env() -> Option<Self> {
        let models_dir = std::env::var_os("OYVYO_MODELS_DIR").map(PathBuf::from)?;
        ensure_private_model_directory(&models_dir).ok()?;
        Some(Self::new(models_dir, available_space))
    }

    fn new(models_dir: PathBuf, available_space: fn(&Path) -> std::io::Result<u64>) -> Self {
        Self {
            models_dir,
            available_space,
            states: Arc::default(),
            cancel: Arc::default(),
            gate: Arc::default(),
            stopped: Arc::default(),
            verified: Arc::default(),
            done: Arc::default(),
            supervisor: true,
        }
    }

    pub fn status(&self, model_id: &str) -> ModelDownloadStatus {
        match artifacts(model_id) {
            Ok(files) => self.status_for(model_id, files),
            Err(_) => ModelDownloadStatus::idle(model_id, "missing"),
        }
    }

    fn status_for(&self, model_id: &str, files: Vec<Artifact>) -> ModelDownloadStatus {
        let _gate = self.gate.lock().expect("model job gate");
        if self.stopped.load(Ordering::Relaxed) {
            return ModelDownloadStatus::idle(model_id, "unavailable");
        }
        {
            let mut states = self.states.lock().expect("model states");
            if let Some(state) = states.get(model_id) {
                if state.status != "installed" {
                    return state.clone();
                }
                let snapshot = self
                    .verified
                    .lock()
                    .ok()
                    .and_then(|snapshots| snapshots.get(model_id).cloned());
                if snapshot.is_some()
                    && snapshot == file_versions(&self.models_dir, model_id, &files).ok()
                {
                    return state.clone();
                }
                states.remove(model_id);
                self.verified.lock().unwrap().remove(model_id);
            }
        }
        if installed(&self.models_dir, model_id, &files) {
            let cancellation = Arc::new(AtomicBool::new(false));
            self.cancel
                .lock()
                .unwrap()
                .insert(model_id.to_owned(), Arc::clone(&cancellation));
            let verifying = ModelDownloadStatus::idle(model_id, "verifying");
            self.set_status(verifying.clone());
            let manager = self.clone();
            let id = model_id.to_owned();
            let failure_token = Arc::clone(&cancellation);
            let spawn = thread::Builder::new()
                .name(format!("model-verify-{model_id}"))
                .spawn(move || {
                    let before = file_versions(&manager.models_dir, &id, &files);
                    let total = files.iter().map(|file| file.bytes).sum();
                    let valid = verify_installed_files_cancellable(
                        &manager.models_dir,
                        &id,
                        &files,
                        &cancellation,
                        |file, received| {
                            manager.job_progress(
                                &cancellation,
                                ModelDownloadStatus {
                                    model_id: id.clone(),
                                    status: "verifying".into(),
                                    file: Some(file.into()),
                                    received,
                                    total,
                                    error: None,
                                },
                            );
                        },
                    );
                    let after = file_versions(&manager.models_dir, &id, &files);
                    let (result, expected) = match (before, after, valid) {
                        (Ok(before), Ok(after), Ok(true)) if before == after => {
                            (Ok(()), Some(after))
                        }
                        _ => (
                            Err("model integrity verification did not complete".into()),
                            None,
                        ),
                    };
                    manager.finish_job(&id, &cancellation, &files, result, false, expected);
                });
            if spawn.is_err() {
                self.cancel.lock().unwrap().remove(model_id);
                self.done.notify_all();
                failure_token.store(true, Ordering::Relaxed);
                self.set_status(ModelDownloadStatus {
                    error: Some("could not start model integrity verification".into()),
                    ..ModelDownloadStatus::idle(model_id, "error")
                });
            }
            return self
                .states
                .lock()
                .unwrap()
                .get(model_id)
                .cloned()
                .unwrap_or(verifying);
        }
        ModelDownloadStatus::idle(
            model_id,
            if files.iter().any(|file| {
                self.models_dir.join(file.filename).exists()
                    || self
                        .models_dir
                        .join(format!("{}.partial", file.filename))
                        .exists()
                    || self
                        .models_dir
                        .join(format!("{}.tmp", file.filename))
                        .exists()
            }) {
                "partial"
            } else {
                "missing"
            },
        )
    }

    pub fn verified_for_load(
        &self,
        model_id: &str,
        cancelled: &AtomicBool,
    ) -> Result<ModelIntegrityLease, String> {
        self.verified_for(model_id, artifacts(model_id)?, cancelled)
    }
    fn verified_for(
        &self,
        model_id: &str,
        files: Vec<Artifact>,
        cancelled: &AtomicBool,
    ) -> Result<ModelIntegrityLease, String> {
        let started = std::time::Instant::now();
        loop {
            if cancelled.load(Ordering::Relaxed) {
                return Err("model load cancelled".into());
            }
            let status = self.status_for(model_id, files.clone());
            if status.status == "installed" {
                let _gate = self
                    .gate
                    .lock()
                    .map_err(|_| "model integrity gate unavailable")?;
                if cancelled.load(Ordering::Relaxed) {
                    return Err("model load cancelled".into());
                }
                if self.stopped.load(Ordering::Relaxed) {
                    return Err("model integrity service is stopped".into());
                }
                let snapshot = self
                    .verified
                    .lock()
                    .map_err(|_| "model integrity state unavailable")?
                    .get(model_id)
                    .cloned()
                    .ok_or("model integrity is unconfirmed")?;
                let lease = ModelIntegrityLease {
                    models_dir: self.models_dir.clone(),
                    model_id: model_id.into(),
                    files,
                    snapshot,
                };
                lease.validate()?;
                return Ok(lease);
            }
            if status.status != "verifying" {
                return Err("model artifacts are not verified".into());
            }
            if started.elapsed() >= std::time::Duration::from_secs(300) {
                return Err("model integrity verification timed out".into());
            }
            thread::sleep(std::time::Duration::from_millis(25));
        }
    }

    fn current_job(&self, id: &str, token: &Arc<AtomicBool>) -> bool {
        self.cancel
            .lock()
            .ok()
            .and_then(|jobs| jobs.get(id).cloned())
            .is_some_and(|current| Arc::ptr_eq(&current, token))
    }

    fn finish_job(
        &self,
        id: &str,
        token: &Arc<AtomicBool>,
        files: &[Artifact],
        mut result: Result<(), String>,
        manifest: bool,
        expected: Option<Vec<FileVersion>>,
    ) {
        let _gate = self.gate.lock().expect("model job gate");
        if !self.current_job(id, token) {
            return;
        }
        if !self.stopped.load(Ordering::Relaxed) {
            if token.load(Ordering::Relaxed) {
                self.set_status(ModelDownloadStatus::idle(id, "partial"));
            } else {
                if manifest && result.is_ok() {
                    result = write_manifest(&self.models_dir, id, files);
                }
                let snapshot = if result.is_ok() {
                    file_versions(&self.models_dir, id, files).ok()
                } else {
                    None
                };
                let snapshot =
                    snapshot.filter(|current| manifest || expected.as_ref() == Some(current));
                if let Some(snapshot) = snapshot {
                    // Download completion is not an installed verification
                    // witness: never bind an earlier digest to a later file
                    // snapshot. The next status/load rehashes before admission.
                    if manifest {
                        self.verified.lock().unwrap().remove(id);
                    } else {
                        self.verified.lock().unwrap().insert(id.into(), snapshot);
                    }
                    self.set_status(ModelDownloadStatus::idle(id, "installed"));
                } else {
                    self.verified.lock().unwrap().remove(id);
                    self.set_status(ModelDownloadStatus {
                        error: Some("model preparation did not complete".into()),
                        ..ModelDownloadStatus::idle(id, if manifest { "error" } else { "partial" })
                    });
                }
            }
        }
        self.cancel.lock().unwrap().remove(id);
        self.done.notify_all();
    }

    fn job_progress(&self, token: &Arc<AtomicBool>, state: ModelDownloadStatus) {
        let _gate = self.gate.lock().expect("model job gate");
        if !self.stopped.load(Ordering::Relaxed)
            && !token.load(Ordering::Relaxed)
            && self.current_job(&state.model_id, token)
        {
            self.set_status(state);
        }
    }

    pub fn start(&self, model_id: &str) -> Result<ModelDownloadStatus, String> {
        let files = artifacts(model_id)?;
        let current = self.status(model_id);
        let _gate = self.gate.lock().map_err(|_| "model job gate unavailable")?;
        if self.stopped.load(Ordering::Relaxed) {
            return Err("model service is stopped".into());
        }
        if current.status == "installed" || current.status == "verifying" {
            return Ok(current);
        }
        {
            let states = self
                .states
                .lock()
                .map_err(|_| "model state lock poisoned")?;
            if states.get(model_id).is_some_and(|state| {
                state.status == "downloading"
                    || state.status == "verifying"
                    || state.status == "installed"
            }) {
                return Ok(states[model_id].clone());
            }
            if states
                .iter()
                .any(|(active_id, state)| active_id != model_id && state.status == "downloading")
            {
                return Err("another local model download is already active".into());
            }
        }
        ensure_private_model_directory(&self.models_dir)?;
        let _ = fs::remove_file(self.models_dir.join(format!("{model_id}.verified.json")));
        let required_space = files
            .iter()
            .map(|artifact| {
                let final_path = self.models_dir.join(artifact.filename);
                if final_path
                    .metadata()
                    .is_ok_and(|metadata| metadata.len() == artifact.bytes)
                {
                    return 0;
                }
                let partial_path = self
                    .models_dir
                    .join(format!("{}.partial", artifact.filename));
                let legacy_path = self.models_dir.join(format!("{}.tmp", artifact.filename));
                let partial_bytes = partial_path
                    .metadata()
                    .or_else(|_| legacy_path.metadata())
                    .map(|metadata| metadata.len())
                    .unwrap_or(0)
                    .min(artifact.bytes);
                artifact.bytes.saturating_sub(partial_bytes)
            })
            .sum::<u64>();
        let available =
            (self.available_space)(&self.models_dir).map_err(|error| error.to_string())?;
        if available < required_space {
            let message = format!(
                "insufficient disk space: need {required_space} bytes, have {available} bytes"
            );
            self.set_status(ModelDownloadStatus {
                model_id: model_id.to_owned(),
                status: "error".into(),
                file: None,
                received: 0,
                total: required_space,
                error: Some(message.clone()),
            });
            return Err(message);
        }
        let cancellation = Arc::new(AtomicBool::new(false));
        self.cancel
            .lock()
            .map_err(|_| "model cancellation lock poisoned")?
            .insert(model_id.to_owned(), Arc::clone(&cancellation));
        self.set_status(ModelDownloadStatus {
            model_id: model_id.to_owned(),
            status: "downloading".into(),
            file: None,
            received: 0,
            total: files.iter().map(|file| file.bytes).sum(),
            error: None,
        });

        let manager = self.clone();
        let id = model_id.to_owned();
        let spawn = thread::Builder::new()
            .name(format!("model-download-{model_id}"))
            .spawn(move || {
                let overall_total = files.iter().map(|file| file.bytes).sum();
                let mut completed_bytes = 0_u64;
                let result = files.iter().try_for_each(|artifact| {
                    let offset = completed_bytes;
                    let result = download_artifact(
                        &manager.models_dir,
                        artifact,
                        &cancellation,
                        |received| {
                            manager.job_progress(
                                &cancellation,
                                ModelDownloadStatus {
                                    model_id: id.clone(),
                                    status: "downloading".into(),
                                    file: Some(artifact.filename.into()),
                                    received: offset + received,
                                    total: overall_total,
                                    error: None,
                                },
                            );
                        },
                    );
                    if result.is_ok() {
                        completed_bytes += artifact.bytes;
                    }
                    result
                });
                manager.finish_job(&id, &cancellation, &files, result, true, None);
            });
        if let Err(_error) = spawn {
            if let Ok(mut cancel) = self.cancel.lock() {
                cancel.remove(model_id);
                self.done.notify_all();
            }
            self.set_status(ModelDownloadStatus {
                model_id: model_id.to_owned(),
                status: "error".into(),
                file: None,
                received: 0,
                total: 0,
                error: Some("MODEL_DOWNLOAD_START_FAILED".into()),
            });
            return Err("MODEL_DOWNLOAD_START_FAILED".into());
        }
        drop(_gate);
        Ok(self.status(model_id))
    }

    pub fn cancel(&self, model_id: &str) -> Result<ModelDownloadStatus, String> {
        self.cancel_for(model_id, &artifacts(model_id)?)
    }
    fn cancel_for(
        &self,
        model_id: &str,
        files: &[Artifact],
    ) -> Result<ModelDownloadStatus, String> {
        let _gate = self.gate.lock().map_err(|_| "model job gate unavailable")?;
        if self.stopped.load(Ordering::Relaxed) {
            return Ok(ModelDownloadStatus::idle(model_id, "unavailable"));
        }
        if let Some(token) = self
            .cancel
            .lock()
            .map_err(|_| "model cancellation lock poisoned")?
            .get(model_id)
        {
            token.store(true, Ordering::Relaxed);
            return Ok(self
                .states
                .lock()
                .ok()
                .and_then(|states| states.get(model_id).cloned())
                .unwrap_or_else(|| ModelDownloadStatus::idle(model_id, "partial")));
        }
        let cached = self
            .states
            .lock()
            .ok()
            .and_then(|states| states.get(model_id).cloned());
        if let Some(state) = cached {
            if state.status != "installed" {
                return Ok(state);
            }
            let snapshot = self
                .verified
                .lock()
                .ok()
                .and_then(|verified| verified.get(model_id).cloned());
            if snapshot.is_some()
                && snapshot == file_versions(&self.models_dir, model_id, &files).ok()
            {
                return Ok(state);
            }
        }
        // A cancellation query must never start a new verification job.
        self.verified.lock().unwrap().remove(model_id);
        let state = ModelDownloadStatus::idle(
            model_id,
            if files
                .iter()
                .any(|file| self.models_dir.join(file.filename).exists())
            {
                "partial"
            } else {
                "missing"
            },
        );
        self.set_status(state.clone());
        Ok(state)
    }

    pub fn cancel_all(&self) {
        let _gate = self.gate.lock().expect("model job gate");
        self.stopped.store(true, Ordering::Relaxed);
        if let Ok(jobs) = self.cancel.lock() {
            for token in jobs.values() {
                token.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn shutdown(&self, timeout: std::time::Duration) -> bool {
        self.cancel_all();
        let Ok(jobs) = self.cancel.lock() else {
            return false;
        };
        self.done
            .wait_timeout_while(jobs, timeout, |jobs| !jobs.is_empty())
            .is_ok_and(|(jobs, _)| jobs.is_empty())
    }

    fn set_status(&self, state: ModelDownloadStatus) {
        if let Ok(mut states) = self.states.lock() {
            states.insert(state.model_id.clone(), state);
        }
    }
}

fn artifacts(model_id: &str) -> Result<Vec<Artifact>, String> {
    match model_id {
        "qwen2.5-0.5b" => Ok(vec![QWEN_MODEL]),
        "showui-2b" => Ok(vec![SHOWUI_MODEL, SHOWUI_MMPROJ]),
        _ => Err("unsupported local model id".into()),
    }
}

fn file_versions(
    models_dir: &Path,
    model_id: &str,
    files: &[Artifact],
) -> Result<Vec<FileVersion>, String> {
    let paths = std::iter::once(models_dir.join(format!("{model_id}.verified.json")))
        .chain(files.iter().map(|file| models_dir.join(file.filename)));
    paths
        .enumerate()
        .map(|(index, path)| {
            let metadata = fs::symlink_metadata(&path).map_err(|_| "model metadata unavailable")?;
            if !metadata.is_file()
                || metadata.file_type().is_symlink()
                || index == 0 && metadata.len() > 64 * 1024
            {
                return Err("invalid model file identity".into());
            }
            Ok(FileVersion {
                path,
                bytes: metadata.len(),
                modified: metadata
                    .modified()
                    .map_err(|_| "model timestamp unavailable")?,
                #[cfg(unix)]
                identity: {
                    use std::os::unix::fs::MetadataExt;
                    (metadata.dev(), metadata.ino())
                },
            })
        })
        .collect()
}

fn installed(models_dir: &Path, model_id: &str, files: &[Artifact]) -> bool {
    let manifest = models_dir.join(format!("{model_id}.verified.json"));
    if file_versions(models_dir, model_id, files).is_err() {
        return false;
    }
    let Ok(file) = File::open(manifest) else {
        return false;
    };
    let mut contents = String::new();
    if file
        .take(64 * 1024 + 1)
        .read_to_string(&mut contents)
        .is_err()
        || contents.len() > 64 * 1024
    {
        return false;
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&contents) else {
        return false;
    };
    files.iter().enumerate().all(|(index, artifact)| {
        let size_matches = models_dir
            .join(artifact.filename)
            .metadata()
            .is_ok_and(|metadata| metadata.len() == artifact.bytes);
        let hash_matches = value
            .get("files")
            .and_then(|files| files.get(artifact.filename))
            .and_then(|file| {
                file.get("sha256")
                    .and_then(|hash| hash.as_str())
                    .or_else(|| file.as_str())
            })
            .or_else(|| {
                // Existing installs used this manifest shape; accept it only
                // when its recorded pinned hashes exactly match the catalog.
                value
                    .get(if index == 0 {
                        "modelSha256"
                    } else {
                        "mmprojSha256"
                    })
                    .and_then(|hash| hash.as_str())
            })
            == Some(artifact.sha256);
        size_matches && hash_matches
    })
}

#[cfg(test)]
fn verify_installed_files(models_dir: &Path, model_id: &str, files: &[Artifact]) -> bool {
    verify_installed_files_cancellable(
        models_dir,
        model_id,
        files,
        &AtomicBool::new(false),
        |_, _| {},
    )
    .unwrap_or(false)
}

fn verify_installed_files_cancellable(
    models_dir: &Path,
    model_id: &str,
    files: &[Artifact],
    cancellation: &AtomicBool,
    mut progress: impl FnMut(&str, u64),
) -> Result<bool, String> {
    if cancellation.load(Ordering::Relaxed) {
        return Err("model verification cancelled".into());
    }
    if !installed(models_dir, model_id, files) {
        return Ok(false);
    }
    let mut completed = 0;
    for artifact in files {
        let mut update = |received| progress(artifact.filename, completed + received);
        let (size, hash) = hash_file_cancellable(
            &models_dir.join(artifact.filename),
            cancellation,
            artifact.bytes,
            Some(&mut update),
        )?;
        if size != artifact.bytes || hash != artifact.sha256 {
            return Ok(false);
        }
        completed += size;
    }
    if cancellation.load(Ordering::Relaxed) {
        return Err("model verification cancelled".into());
    }
    Ok(true)
}

fn write_manifest(models_dir: &Path, model_id: &str, files: &[Artifact]) -> Result<(), String> {
    let manifest_files: HashMap<&str, serde_json::Value> = files
        .iter()
        .map(|file| {
            (
                file.filename,
                serde_json::json!({
                    "sha256": file.sha256,
                    "revision": file.revision,
                    "license": file.license,
                }),
            )
        })
        .collect();
    let temporary = models_dir.join(format!("{model_id}.verified.json.partial"));
    let destination = models_dir.join(format!("{model_id}.verified.json"));
    let contents = serde_json::to_vec(&serde_json::json!({ "files": manifest_files }))
        .map_err(|error| error.to_string())?;
    let mut output = create_private_model_file(&temporary, false)?;
    output
        .write_all(&contents)
        .map_err(|error| error.to_string())?;
    output.sync_all().map_err(|error| error.to_string())?;
    let _ = fs::remove_file(&destination);
    fs::rename(temporary, destination).map_err(|error| error.to_string())
}

fn download_artifact(
    models_dir: &Path,
    artifact: &Artifact,
    cancellation: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> Result<(), String> {
    let destination = models_dir.join(artifact.filename);
    if let Ok(metadata) = destination.metadata() {
        if metadata.len() == artifact.bytes {
            let (size, hash) =
                hash_file_cancellable(&destination, cancellation, artifact.bytes, None)?;
            if size == artifact.bytes && hash == artifact.sha256 {
                return Ok(());
            }
        }
        if cancellation.load(Ordering::Relaxed) {
            return Err("download cancelled".into());
        }
        fs::remove_file(&destination).map_err(|error| error.to_string())?;
    }
    let temporary = models_dir.join(format!("{}.partial", artifact.filename));
    let legacy_temporary = models_dir.join(format!("{}.tmp", artifact.filename));
    if !temporary.exists() && legacy_temporary.exists() {
        fs::rename(&legacy_temporary, &temporary).map_err(|error| error.to_string())?;
    }
    let result = (|| {
        let client = reqwest::blocking::Client::builder()
            .user_agent("OyvyoBrowser/1.0")
            .connect_timeout(std::time::Duration::from_secs(20))
            .build()
            .map_err(|error| error.to_string())?;
        let resume_at = temporary
            .metadata()
            .map(|metadata| metadata.len())
            .unwrap_or(0);
        let mut request = client.get(artifact.url);
        if resume_at > 0 && resume_at < artifact.bytes {
            request = request.header(reqwest::header::RANGE, format!("bytes={resume_at}-"));
        }
        let mut response = request.send().map_err(|error| error.to_string())?;
        let append = resume_at > 0
            && resume_at < artifact.bytes
            && response.status() == reqwest::StatusCode::PARTIAL_CONTENT;
        if !response.status().is_success() {
            return Err(format!(
                "model download returned HTTP {}",
                response.status()
            ));
        }
        let mut digest = Sha256::new();
        let mut total = 0_u64;
        if append {
            set_private_file_permissions(&temporary)?;
            let mut partial = File::open(&temporary).map_err(|error| error.to_string())?;
            let mut prefix = vec![0_u8; 1024 * 1024];
            loop {
                if cancellation.load(Ordering::Relaxed) {
                    return Err("download cancelled".into());
                }
                let count = partial
                    .read(&mut prefix)
                    .map_err(|error| error.to_string())?;
                if count == 0 {
                    break;
                }
                digest.update(&prefix[..count]);
                total += count as u64;
            }
        }
        let mut output = create_private_model_file(&temporary, append)?;
        progress(total);
        let mut buffer = vec![0_u8; 1024 * 1024];
        loop {
            if cancellation.load(Ordering::Relaxed) {
                return Err("download cancelled".into());
            }
            let count = response
                .read(&mut buffer)
                .map_err(|error| error.to_string())?;
            if count == 0 {
                break;
            }
            total += count as u64;
            if total > artifact.bytes {
                return Err("model download exceeded expected size".into());
            }
            output
                .write_all(&buffer[..count])
                .map_err(|error| error.to_string())?;
            digest.update(&buffer[..count]);
            progress(total);
        }
        output.sync_all().map_err(|error| error.to_string())?;
        let hash = format!("{:x}", digest.finalize());
        if total != artifact.bytes || hash != artifact.sha256 {
            let _ = fs::remove_file(&temporary);
            return Err(format!(
                "model artifact failed integrity check (size {total}/{}, sha256 {hash})",
                artifact.bytes
            ));
        }
        if cancellation.load(Ordering::Relaxed) {
            return Err("download cancelled".into());
        }
        fs::rename(&temporary, &destination).map_err(|error| error.to_string())?;
        Ok(())
    })();
    if result.as_ref().is_err_and(|error| {
        error.contains("integrity check") || error.contains("exceeded expected size")
    }) {
        let _ = fs::remove_file(temporary);
    }
    result
}

fn ensure_private_model_directory(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))
            .map_err(|_| "model directory permissions could not be set".to_string())?;
    }
    Ok(())
}

fn create_private_model_file(path: &Path, append: bool) -> Result<File, String> {
    let mut options = OpenOptions::new();
    options.write(true);
    if append {
        options.append(true);
    } else {
        options.create(true).truncate(true);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.open(path).map_err(|error| error.to_string())?;
    set_private_file_permissions(path)?;
    Ok(file)
}

fn set_private_file_permissions(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))
            .map_err(|_| "model file permissions could not be set".to_string())?;
    }
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}

fn hash_file_cancellable(
    path: &Path,
    cancellation: &AtomicBool,
    max_bytes: u64,
    progress: Option<&mut dyn FnMut(u64)>,
) -> Result<(u64, String), String> {
    if cancellation.load(Ordering::Relaxed) {
        return Err("model verification cancelled".into());
    }
    let mut file = File::open(path).map_err(|_| "model artifact unavailable".to_string())?;
    hash_reader(&mut file, cancellation, max_bytes, progress)
}

fn hash_reader(
    file: &mut impl Read,
    cancellation: &AtomicBool,
    max_bytes: u64,
    mut progress: Option<&mut dyn FnMut(u64)>,
) -> Result<(u64, String), String> {
    let mut digest = Sha256::new();
    let mut buffer = vec![0_u8; 1024 * 1024];
    let mut size = 0_u64;
    loop {
        if cancellation.load(Ordering::Relaxed) {
            return Err("model verification cancelled".into());
        }
        let count = file
            .read(&mut buffer)
            .map_err(|_| "model artifact read failed".to_string())?;
        if cancellation.load(Ordering::Relaxed) {
            return Err("model verification cancelled".into());
        }
        if count == 0 {
            break;
        }
        size += count as u64;
        if size > max_bytes {
            return Err("model artifact exceeded expected size".into());
        }
        digest.update(&buffer[..count]);
        if let Some(update) = progress.as_mut() {
            update(size);
        }
    }
    Ok((size, format!("{:x}", digest.finalize())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[cfg(unix)]
    #[test]
    fn model_cache_and_partial_artifacts_are_private_to_the_current_user() {
        use std::os::unix::fs::PermissionsExt;

        let directory = std::env::temp_dir().join(format!(
            "oyvyo-private-models-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&directory).unwrap();
        fs::set_permissions(&directory, fs::Permissions::from_mode(0o777)).unwrap();

        ensure_private_model_directory(&directory).unwrap();
        let partial = directory.join("model.gguf.partial");
        drop(create_private_model_file(&partial, false).unwrap());

        assert_eq!(
            fs::metadata(&directory).unwrap().permissions().mode() & 0o777,
            0o700
        );
        assert_eq!(
            fs::metadata(&partial).unwrap().permissions().mode() & 0o777,
            0o600
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn resumes_partial_file_and_activates_only_after_hash_verification() {
        let bytes = b"verified model payload";
        let prefix = b"verified model ";
        let expected_hash = Box::leak(format!("{:x}", Sha256::digest(bytes)).into_boxed_str());
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let remaining = bytes[prefix.len()..].to_vec();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0_u8; 2048];
            let count = stream.read(&mut request).unwrap();
            let request = String::from_utf8_lossy(&request[..count]);
            assert!(
                request.contains(&format!("Range: bytes={}-", prefix.len()))
                    || request.contains(&format!("range: bytes={}-", prefix.len()))
            );
            write!(stream, "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                prefix.len(), bytes.len() - 1, bytes.len(), remaining.len()).unwrap();
            stream.write_all(&remaining).unwrap();
        });

        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("oyvyo-model-download-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("fixture.gguf.tmp"), prefix).unwrap();
        let artifact = Artifact {
            url: Box::leak(format!("http://{address}/fixture").into_boxed_str()),
            filename: "fixture.gguf",
            bytes: bytes.len() as u64,
            sha256: expected_hash,
            revision: "fixture",
            license: "test",
        };
        download_artifact(&dir, &artifact, &AtomicBool::new(false), |_| {}).unwrap();
        server.join().unwrap();
        assert_eq!(fs::read(dir.join("fixture.gguf")).unwrap(), bytes);
        assert!(!dir.join("fixture.gguf.partial").exists());
        assert!(!dir.join("fixture.gguf.tmp").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_tampered_bytes_even_when_legacy_manifest_hash_matches_catalog() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("oyvyo-legacy-model-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        let expected = b"expected bytes";
        let altered = b"tampered bytes";
        assert_eq!(expected.len(), altered.len());
        let fixture = Artifact {
            url: "https://example.test/model.gguf",
            filename: "legacy.gguf",
            bytes: expected.len() as u64,
            sha256: Box::leak(format!("{:x}", Sha256::digest(expected)).into_boxed_str()),
            revision: "legacy-rev",
            license: "test",
        };
        fs::write(dir.join(fixture.filename), altered).unwrap();
        fs::write(
            dir.join("legacy-model.verified.json"),
            serde_json::json!({
                "modelRevision": fixture.revision,
                "modelSha256": fixture.sha256,
            })
            .to_string(),
        )
        .unwrap();
        assert!(installed(&dir, "legacy-model", &[fixture]));
        assert!(!verify_installed_files(&dir, "legacy-model", &[fixture]));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn verifies_legacy_manifest_and_artifact_bytes_before_installing() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("oyvyo-legacy-valid-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        let bytes = b"legacy model bytes";
        let fixture = Artifact {
            url: "https://example.test/model.gguf",
            filename: "legacy.gguf",
            bytes: bytes.len() as u64,
            sha256: Box::leak(format!("{:x}", Sha256::digest(bytes)).into_boxed_str()),
            revision: "legacy-rev",
            license: "test",
        };
        fs::write(dir.join(fixture.filename), bytes).unwrap();
        fs::write(
            dir.join("legacy-model.verified.json"),
            serde_json::json!({ "modelRevision": fixture.revision, "modelSha256": fixture.sha256 })
                .to_string(),
        )
        .unwrap();
        assert!(verify_installed_files(&dir, "legacy-model", &[fixture]));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn cancellation_sets_the_active_model_download_signal() {
        let manager = ModelDownloadManager::new(std::env::temp_dir(), available_space);
        let cancellation = Arc::new(AtomicBool::new(false));
        manager
            .cancel
            .lock()
            .unwrap()
            .insert("showui-2b".into(), Arc::clone(&cancellation));
        manager.cancel("showui-2b").unwrap();
        assert!(cancellation.load(Ordering::Relaxed));
    }

    #[test]
    fn refuses_download_before_writing_when_disk_space_is_insufficient() {
        fn no_space(_: &Path) -> std::io::Result<u64> {
            Ok(0)
        }
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("oyvyo-model-no-space-{unique}"));
        let manager = ModelDownloadManager::new(dir.clone(), no_space);

        let error = manager.start("qwen2.5-0.5b").unwrap_err();
        assert!(error.contains("insufficient disk space"));
        assert_eq!(manager.status("qwen2.5-0.5b").status, "error");
        assert!(fs::read_dir(&dir).unwrap().next().is_none());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reports_network_failure_without_installing_or_claiming_model_ready() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("oyvyo-model-offline-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        let artifact = Artifact {
            url: Box::leak(format!("http://{address}/fixture").into_boxed_str()),
            filename: "offline.gguf",
            bytes: 8,
            sha256: Box::leak(format!("{:x}", Sha256::digest(b"12345678")).into_boxed_str()),
            revision: "fixture",
            license: "test",
        };

        assert!(download_artifact(&dir, &artifact, &AtomicBool::new(false), |_| {}).is_err());
        assert!(!dir.join(artifact.filename).exists());
        assert!(!dir.join("offline.gguf.partial").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rejects_a_truncated_or_wrong_hash_download_without_installing_it() {
        let bytes = b"not the expected model";
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0_u8; 1024];
            let _ = stream.read(&mut request).unwrap();
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                bytes.len()
            )
            .unwrap();
            stream.write_all(bytes).unwrap();
        });
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("oyvyo-model-integrity-{unique}"));
        fs::create_dir_all(&dir).unwrap();
        let artifact = Artifact {
            url: Box::leak(format!("http://{address}/fixture").into_boxed_str()),
            filename: "wrong.gguf",
            bytes: bytes.len() as u64,
            sha256: Box::leak("0".repeat(64).into_boxed_str()),
            revision: "fixture",
            license: "test",
        };
        assert!(download_artifact(&dir, &artifact, &AtomicBool::new(false), |_| {}).is_err());
        server.join().unwrap();
        assert!(!dir.join("wrong.gguf").exists());
        assert!(!dir.join("wrong.gguf.partial").exists());
        fs::remove_dir_all(dir).unwrap();
    }
    fn verification_fixture() -> (PathBuf, Artifact, ModelDownloadManager) {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let nonce = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "oyvyo-verify-job-{}-{}-{nonce}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let bytes = b"public bytes";
        let artifact = Artifact {
            url: "https://example.invalid/unused",
            filename: "fixture.gguf",
            bytes: bytes.len() as u64,
            sha256: Box::leak(format!("{:x}", Sha256::digest(bytes)).into_boxed_str()),
            revision: "fixture",
            license: "test",
        };
        fs::write(dir.join(artifact.filename), bytes).unwrap();
        write_manifest(&dir, "fixture", &[artifact]).unwrap();
        let manager = ModelDownloadManager::new(dir.clone(), available_space);
        (dir, artifact, manager)
    }

    #[test]
    fn hashing_checks_cancellation_before_and_after_each_bounded_read() {
        struct CancelReader<'a> {
            flag: &'a AtomicBool,
            reads: usize,
        }
        impl Read for CancelReader<'_> {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                self.reads += 1;
                buffer[..4].copy_from_slice(b"data");
                self.flag.store(true, Ordering::Relaxed);
                Ok(4)
            }
        }
        let flag = AtomicBool::new(true);
        let mut reader = CancelReader {
            flag: &flag,
            reads: 0,
        };
        assert!(hash_reader(&mut reader, &flag, 8, None)
            .unwrap_err()
            .contains("cancelled"));
        assert_eq!(reader.reads, 0);
        flag.store(false, Ordering::Relaxed);
        assert!(hash_reader(&mut reader, &flag, 8, None)
            .unwrap_err()
            .contains("cancelled"));
        assert_eq!(reader.reads, 1);
        let mut oversized = std::io::Cursor::new(b"too much".to_vec());
        assert!(
            hash_reader(&mut oversized, &AtomicBool::new(false), 2, None)
                .unwrap_err()
                .contains("expected size")
        );
    }

    #[test]
    fn background_verification_coalesces_and_cached_readiness_invalidates_on_file_change() {
        let (dir, artifact, manager) = verification_fixture();
        for _ in 0..20 {
            let state = manager.status_for("fixture", vec![artifact]);
            assert!(["verifying", "installed"].contains(&state.status.as_str()));
            assert!(manager.cancel.lock().unwrap().len() <= 1);
        }
        let until = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while manager.status_for("fixture", vec![artifact]).status == "verifying" {
            assert!(std::time::Instant::now() < until);
            thread::sleep(std::time::Duration::from_millis(2));
        }
        assert_eq!(
            manager.status_for("fixture", vec![artifact]).status,
            "installed"
        );
        let manifest = fs::read(dir.join("fixture.verified.json")).unwrap();
        fs::write(dir.join(artifact.filename), b"changed length").unwrap();
        assert_eq!(
            manager.status_for("fixture", vec![artifact]).status,
            "partial"
        );
        assert!(manager.verified.lock().unwrap().is_empty());
        assert_eq!(
            fs::read(dir.join("fixture.verified.json")).unwrap(),
            manifest
        );
        assert!(manager.shutdown(std::time::Duration::from_secs(1)));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn stale_cancelled_and_stopped_jobs_cannot_publish_or_remove_newer_manifest() {
        let (dir, artifact, manager) = verification_fixture();
        let old = Arc::new(AtomicBool::new(false));
        let before = file_versions(&dir, "fixture", &[artifact]).unwrap();
        manager
            .cancel
            .lock()
            .unwrap()
            .insert("fixture".into(), Arc::clone(&old));
        manager.set_status(ModelDownloadStatus::idle("fixture", "verifying"));
        let replacement = b"new manifest must be preserved";
        fs::write(dir.join("fixture.verified.json"), replacement).unwrap();
        manager.finish_job(
            "fixture",
            &old,
            &[artifact],
            Ok(()),
            false,
            Some(before.clone()),
        );
        assert_eq!(manager.states.lock().unwrap()["fixture"].status, "partial");
        let current = Arc::new(AtomicBool::new(false));
        manager
            .cancel
            .lock()
            .unwrap()
            .insert("fixture".into(), Arc::clone(&current));
        manager.set_status(ModelDownloadStatus::idle("fixture", "verifying"));
        manager.finish_job("fixture", &old, &[artifact], Ok(()), true, None);
        assert_eq!(
            manager.states.lock().unwrap()["fixture"].status,
            "verifying"
        );
        assert!(manager.current_job("fixture", &current));
        current.store(true, Ordering::Relaxed);
        manager.finish_job("fixture", &current, &[artifact], Ok(()), true, None);
        assert_eq!(
            fs::read(dir.join("fixture.verified.json")).unwrap(),
            replacement
        );
        let pending = Arc::new(AtomicBool::new(false));
        manager
            .cancel
            .lock()
            .unwrap()
            .insert("fixture".into(), Arc::clone(&pending));
        assert!(!manager.shutdown(std::time::Duration::ZERO));
        assert!(pending.load(Ordering::Relaxed));
        manager.finish_job("fixture", &pending, &[artifact], Ok(()), true, None);
        assert!(manager.shutdown(std::time::Duration::from_millis(10)));
        assert_eq!(
            manager.status_for("fixture", vec![artifact]).status,
            "unavailable"
        );
        assert_eq!(
            fs::read(dir.join("fixture.verified.json")).unwrap(),
            replacement
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn supervisor_drop_stops_workers_and_manifest_metadata_is_bounded() {
        let (dir, artifact, manager) = verification_fixture();
        let worker = manager.clone();
        let flag = Arc::new(AtomicBool::new(false));
        manager
            .cancel
            .lock()
            .unwrap()
            .insert("fixture".into(), Arc::clone(&flag));
        drop(manager);
        assert!(flag.load(Ordering::Relaxed));
        assert_eq!(
            worker.status_for("fixture", vec![artifact]).status,
            "unavailable"
        );
        worker.finish_job("fixture", &flag, &[artifact], Ok(()), true, None);
        assert!(worker.shutdown(std::time::Duration::from_millis(10)));
        fs::write(dir.join("fixture.verified.json"), vec![b' '; 64 * 1024 + 1]).unwrap();
        assert!(!installed(&dir, "fixture", &[artifact]));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn load_lease_requires_completed_hash_and_rejects_observed_replacement() {
        let (dir, artifact, manager) = verification_fixture();
        let lease = manager
            .verified_for("fixture", vec![artifact], &AtomicBool::new(false))
            .unwrap();
        assert!(lease.validate().is_ok());
        assert!(lease.is_for_model("fixture"));
        assert!(!lease.is_for_model("showui-2b"));
        assert!(lease.is_for_directory(&fs::canonicalize(&dir).unwrap()));
        fs::write(
            dir.join(artifact.filename),
            b"replacement with different length",
        )
        .unwrap();
        assert!(lease.validate().is_err());
        assert!(manager
            .verified_for("fixture", vec![artifact], &AtomicBool::new(false))
            .is_err());
        assert!(manager.shutdown(std::time::Duration::from_secs(1)));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn load_gate_does_not_trust_a_matching_manifest_with_tampered_bytes() {
        let (dir, artifact, manager) = verification_fixture();
        fs::write(dir.join(artifact.filename), b"altered data").unwrap();
        assert_eq!(
            fs::metadata(dir.join(artifact.filename)).unwrap().len(),
            artifact.bytes
        );
        assert!(manager
            .verified_for("fixture", vec![artifact], &AtomicBool::new(false))
            .is_err());
        assert_ne!(
            manager.status_for("fixture", vec![artifact]).status,
            "installed"
        );
        assert!(manager
            .verified_for("fixture", vec![artifact], &AtomicBool::new(true))
            .err()
            .unwrap()
            .contains("cancelled"));
        assert!(manager.shutdown(std::time::Duration::from_secs(1)));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn download_publication_cannot_bind_an_old_digest_to_replaced_bytes() {
        let (dir, artifact, manager) = verification_fixture();
        let token = Arc::new(AtomicBool::new(false));
        manager
            .cancel
            .lock()
            .unwrap()
            .insert("fixture".into(), Arc::clone(&token));
        // Simulate replacement after download's digest finished, before its
        // manifest publication. A fresh verifier must reject the new bytes.
        fs::write(dir.join(artifact.filename), b"altered data").unwrap();
        manager.finish_job("fixture", &token, &[artifact], Ok(()), true, None);
        assert!(manager.verified.lock().unwrap().get("fixture").is_none());
        assert!(manager
            .verified_for("fixture", vec![artifact], &AtomicBool::new(false))
            .is_err());
        assert!(manager.shutdown(std::time::Duration::from_secs(1)));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn cancelling_without_a_job_does_not_start_verification_or_trust_unwitnessed_download_state() {
        let (dir, artifact, manager) = verification_fixture();
        manager.set_status(ModelDownloadStatus::idle("fixture", "installed"));
        assert_eq!(
            manager.cancel_for("fixture", &[artifact]).unwrap().status,
            "partial"
        );
        assert!(manager.cancel.lock().unwrap().is_empty());
        assert!(manager.verified.lock().unwrap().is_empty());
        assert!(manager.shutdown(std::time::Duration::from_secs(1)));
        fs::remove_dir_all(dir).unwrap();
    }
}
