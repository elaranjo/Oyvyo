use fs2::available_space as fs_available_space;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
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

#[derive(Clone)]
pub struct ModelDownloadManager {
    models_dir: PathBuf,
    states: Arc<Mutex<HashMap<String, ModelDownloadStatus>>>,
    cancel: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    available_space: fn(&Path) -> std::io::Result<u64>,
}

impl ModelDownloadManager {
    pub fn from_env() -> Option<Self> {
        let models_dir = std::env::var_os("OYVYO_MODELS_DIR").map(PathBuf::from)?;
        ensure_private_model_directory(&models_dir).ok()?;
        Some(Self {
            models_dir,
            states: Arc::default(),
            cancel: Arc::default(),
            available_space,
        })
    }

    pub fn status(&self, model_id: &str) -> ModelDownloadStatus {
        if let Ok(states) = self.states.lock() {
            if let Some(state) = states.get(model_id) {
                return state.clone();
            }
        }
        let Ok(artifacts) = artifacts(model_id) else {
            return ModelDownloadStatus::idle(model_id, "missing");
        };
        if installed(&self.models_dir, model_id, &artifacts) {
            let verifying = ModelDownloadStatus::idle(model_id, "verifying");
            self.set_status(verifying.clone());
            let manager = self.clone();
            let id = model_id.to_owned();
            let spawn = thread::Builder::new()
                .name(format!("model-verify-{model_id}"))
                .spawn(move || {
                    let valid = verify_installed_files(&manager.models_dir, &id, &artifacts);
                    if !valid {
                        let _ =
                            fs::remove_file(manager.models_dir.join(format!("{id}.verified.json")));
                    }
                    manager.set_status(ModelDownloadStatus::idle(
                        &id,
                        if valid { "installed" } else { "partial" },
                    ));
                });
            if spawn.is_err() {
                self.set_status(ModelDownloadStatus {
                    model_id: model_id.to_owned(),
                    status: "error".into(),
                    file: None,
                    received: 0,
                    total: 0,
                    error: Some("could not start model integrity verification".into()),
                });
            }
            return self
                .states
                .lock()
                .ok()
                .and_then(|states| states.get(model_id).cloned())
                .unwrap_or(verifying);
        }
        match artifacts.iter().any(|artifact| {
            self.models_dir.join(artifact.filename).exists()
                || self
                    .models_dir
                    .join(format!("{}.partial", artifact.filename))
                    .exists()
                || self
                    .models_dir
                    .join(format!("{}.tmp", artifact.filename))
                    .exists()
        }) {
            true => ModelDownloadStatus::idle(model_id, "partial"),
            false => ModelDownloadStatus::idle(model_id, "missing"),
        }
    }

    pub fn start(&self, model_id: &str) -> Result<ModelDownloadStatus, String> {
        let files = artifacts(model_id)?;
        let current = self.status(model_id);
        if current.status == "installed" || current.status == "verifying" {
            return Ok(current);
        }
        {
            let states = self
                .states
                .lock()
                .map_err(|_| "model state lock poisoned")?;
            if states
                .get(model_id)
                .is_some_and(|state| state.status == "downloading")
            {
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
                let result = files
                    .iter()
                    .try_for_each(|artifact| {
                        let offset = completed_bytes;
                        let result = download_artifact(
                            &manager.models_dir,
                            artifact,
                            &cancellation,
                            |received| {
                                manager.set_status(ModelDownloadStatus {
                                    model_id: id.clone(),
                                    status: "downloading".into(),
                                    file: Some(artifact.filename.into()),
                                    received: offset + received,
                                    total: overall_total,
                                    error: None,
                                });
                            },
                        );
                        if result.is_ok() {
                            completed_bytes += artifact.bytes;
                        }
                        result
                    })
                    .and_then(|_| write_manifest(&manager.models_dir, &id, &files));
                if cancellation.load(Ordering::Relaxed) {
                    manager.set_status(ModelDownloadStatus::idle(&id, "partial"));
                } else if let Err(error) = result {
                    manager.set_status(ModelDownloadStatus {
                        model_id: id.clone(),
                        status: "error".into(),
                        file: None,
                        received: 0,
                        total: 0,
                        error: Some(error),
                    });
                } else {
                    manager.set_status(ModelDownloadStatus::idle(&id, "installed"));
                }
                if let Ok(mut cancel) = manager.cancel.lock() {
                    cancel.remove(&id);
                }
            });
        if let Err(error) = spawn {
            if let Ok(mut cancel) = self.cancel.lock() {
                cancel.remove(model_id);
            }
            self.set_status(ModelDownloadStatus {
                model_id: model_id.to_owned(),
                status: "error".into(),
                file: None,
                received: 0,
                total: 0,
                error: Some(format!("could not start model download: {error}")),
            });
            return Err(error.to_string());
        }
        Ok(self.status(model_id))
    }

    pub fn cancel(&self, model_id: &str) -> Result<ModelDownloadStatus, String> {
        let cancellation = self
            .cancel
            .lock()
            .map_err(|_| "model cancellation lock poisoned")?
            .get(model_id)
            .cloned();
        if let Some(cancellation) = cancellation {
            cancellation.store(true, Ordering::Relaxed);
        }
        Ok(self.status(model_id))
    }

    pub fn cancel_all(&self) {
        if let Ok(cancellations) = self.cancel.lock() {
            for cancellation in cancellations.values() {
                cancellation.store(true, Ordering::Relaxed);
            }
        }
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

fn installed(models_dir: &Path, model_id: &str, files: &[Artifact]) -> bool {
    let manifest = models_dir.join(format!("{model_id}.verified.json"));
    let Ok(contents) = fs::read_to_string(manifest) else {
        return false;
    };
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

fn verify_installed_files(models_dir: &Path, model_id: &str, files: &[Artifact]) -> bool {
    installed(models_dir, model_id, files)
        && files.iter().all(|artifact| {
            hash_file(&models_dir.join(artifact.filename))
                .is_ok_and(|(size, hash)| size == artifact.bytes && hash == artifact.sha256)
        })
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
            let (size, hash) = hash_file(&destination)?;
            if size == artifact.bytes && hash == artifact.sha256 {
                return Ok(());
            }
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

fn hash_file(path: &Path) -> Result<(u64, String), String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut digest = Sha256::new();
    let mut buffer = vec![0_u8; 1024 * 1024];
    let mut size = 0_u64;
    loop {
        let count = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if count == 0 {
            break;
        }
        size += count as u64;
        digest.update(&buffer[..count]);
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
        let manager = ModelDownloadManager {
            models_dir: std::env::temp_dir(),
            states: Arc::default(),
            cancel: Arc::default(),
            available_space,
        };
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
        let manager = ModelDownloadManager {
            models_dir: dir.clone(),
            states: Arc::default(),
            cancel: Arc::default(),
            available_space: no_space,
        };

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
}
