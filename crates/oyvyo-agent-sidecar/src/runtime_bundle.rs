//! Bounded verification of the staged llama bundle. Manifest consistency is not
//! authenticity: the release signature remains the trust boundary for its files.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::SystemTime;

const MANIFEST: &str = "oyvyo-runtime-manifest.json";
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
const MAX_ENTRIES: usize = 1024;
const MAX_FILE_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const LICENSE_SHA: &str = "94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d";

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Manifest {
    runtime: String,
    release: String,
    platform: String,
    arch: String,
    archive: String,
    archive_url: String,
    archive_size_bytes: u64,
    archive_sha256: String,
    license_sha256: String,
    executable: String,
    files: BTreeMap<String, Artifact>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Artifact {
    size_bytes: u64,
    sha256: String,
}

#[derive(PartialEq, Eq)]
struct Version {
    size: u64,
    modified: SystemTime,
    #[cfg(unix)]
    dev: u64,
    #[cfg(unix)]
    inode: u64,
    #[cfg(unix)]
    mode: u32,
}

fn version(path: &Path) -> Result<Version, String> {
    let m = fs::symlink_metadata(path).map_err(|_| "runtime artifact unavailable")?;
    if !m.is_file() || m.file_type().is_symlink() {
        return Err("runtime artifact must be a regular file".into());
    }
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    Ok(Version {
        size: m.len(),
        modified: m
            .modified()
            .map_err(|_| "runtime artifact metadata unavailable")?,
        #[cfg(unix)]
        dev: m.dev(),
        #[cfg(unix)]
        inode: m.ino(),
        #[cfg(unix)]
        mode: m.mode(),
    })
}

fn check_cancel(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Relaxed) {
        Err("model load cancelled".into())
    } else {
        Ok(())
    }
}

fn target() -> Result<(&'static str, &'static str, &'static str, &'static str), String> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Ok((
            "darwin",
            "arm64",
            "llama-b11800-bin-macos-arm64.tar.gz",
            "6dd79d687754c2e6dd93fe3b921d26b05cff23e23283b7bcd6cbb79ba52e0d79",
        )),
        ("windows", "x86_64") => Ok((
            "win32",
            "x64",
            "llama-b11800-bin-win-cpu-x64.zip",
            "99154bbdcec5a62b8d45884b016830699e29cf1464536edcc542a69b42349e7d",
        )),
        ("linux", "x86_64") => Ok((
            "linux",
            "x64",
            "llama-b11800-bin-ubuntu-x64.tar.gz",
            "81b133a0cd266851ebbe3eea21edf87e045d381699026a620cf1387f0cf55fe3",
        )),
        _ => Err("unsupported bundled runtime target".into()),
    }
}

fn safe_path(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 1024
        && value.split('/').all(|part| {
            !part.is_empty()
                && part != "."
                && part != ".."
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
}

fn inventory(root: &Path, cancelled: &AtomicBool) -> Result<BTreeMap<String, Version>, String> {
    fn visit(
        root: &Path,
        directory: &Path,
        depth: usize,
        count: &mut usize,
        files: &mut BTreeMap<String, Version>,
        cancelled: &AtomicBool,
    ) -> Result<(), String> {
        check_cancel(cancelled)?;
        if depth > 8 {
            return Err("runtime directory depth exceeded".into());
        }
        for entry in fs::read_dir(directory).map_err(|_| "runtime directory unavailable")? {
            check_cancel(cancelled)?;
            *count += 1;
            if *count > MAX_ENTRIES {
                return Err("runtime inventory limit exceeded".into());
            }
            let p = entry.map_err(|_| "runtime entry unavailable")?.path();
            let m = fs::symlink_metadata(&p).map_err(|_| "runtime entry unavailable")?;
            if m.file_type().is_symlink() {
                return Err("runtime symbolic links are not allowed".into());
            }
            if m.is_dir() {
                visit(root, &p, depth + 1, count, files, cancelled)?;
            } else {
                let relative = p
                    .strip_prefix(root)
                    .map_err(|_| "runtime scope mismatch")?
                    .iter()
                    .map(|part| part.to_str().ok_or("runtime path is not portable"))
                    .collect::<Result<Vec<_>, _>>()?
                    .join("/");
                if !safe_path(&relative) {
                    return Err("runtime path is not portable".into());
                }
                files.insert(relative, version(&p)?);
            }
        }
        Ok(())
    }
    let mut files = BTreeMap::new();
    visit(root, root, 0, &mut 0, &mut files, cancelled)?;
    Ok(files)
}

pub struct RuntimeBundle {
    root: PathBuf,
    snapshot: BTreeMap<String, Version>,
}

impl RuntimeBundle {
    pub fn verify(executable: &Path, cancelled: &AtomicBool) -> Result<Self, String> {
        Self::verify_with_license(executable, cancelled, LICENSE_SHA)
    }

    fn verify_with_license(
        executable: &Path,
        cancelled: &AtomicBool,
        license_sha: &str,
    ) -> Result<Self, String> {
        check_cancel(cancelled)?;
        if !executable.is_absolute() {
            return Err("bundled runtime path must be absolute".into());
        }
        let exe_version = version(executable)?;
        #[cfg(unix)]
        if exe_version.mode & 0o111 == 0 {
            return Err("bundled runtime is not executable".into());
        }
        #[cfg(not(unix))]
        let _ = exe_version;
        let root = fs::canonicalize(executable.parent().ok_or("runtime directory missing")?)
            .map_err(|_| "runtime directory unavailable")?;
        let snapshot = inventory(&root, cancelled)?;
        let manifest_path = root.join(MANIFEST);
        let manifest_version = snapshot
            .get(MANIFEST)
            .ok_or("runtime manifest is missing")?;
        if manifest_version.size > MAX_MANIFEST_BYTES {
            return Err("runtime manifest limit exceeded".into());
        }
        let mut bytes = Vec::new();
        File::open(&manifest_path)
            .map_err(|_| "runtime manifest unavailable")?
            .take(MAX_MANIFEST_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "runtime manifest unreadable")?;
        if bytes.len() as u64 != manifest_version.size {
            return Err("runtime manifest changed".into());
        }
        let manifest: Manifest =
            serde_json::from_slice(&bytes).map_err(|_| "invalid runtime manifest")?;
        let (platform, arch, archive, archive_sha) = target()?;
        let expected_exe = if platform == "win32" {
            "llama-server.exe"
        } else {
            "llama-server"
        };
        if manifest.runtime != "llama.cpp"
            || manifest.release != "b11800"
            || manifest.platform != platform
            || manifest.arch != arch
            || manifest.archive != archive
            || manifest.archive_sha256 != archive_sha
            || manifest.license_sha256 != license_sha
            || manifest.archive_url
                != format!(
                    "https://github.com/ggml-org/llama.cpp/releases/download/b11800/{archive}"
                )
            || manifest.archive_size_bytes == 0
            || manifest.executable != expected_exe
            || executable.file_name().and_then(|s| s.to_str()) != Some(expected_exe)
        {
            return Err("runtime manifest does not match the pinned target".into());
        }
        if manifest.files.is_empty()
            || manifest.files.len() + 1 != snapshot.len()
            || !manifest.files.contains_key(expected_exe)
        {
            return Err("runtime inventory mismatch".into());
        }
        if manifest
            .files
            .get("LICENSE")
            .map(|entry| entry.sha256.as_str())
            != Some(license_sha)
        {
            return Err("runtime license mismatch".into());
        }
        let mut total = 0u64;
        for (name, artifact) in &manifest.files {
            check_cancel(cancelled)?;
            if !safe_path(name)
                || name == MANIFEST
                || artifact.size_bytes > MAX_FILE_BYTES
                || artifact.sha256.len() != 64
                || !artifact.sha256.bytes().all(|b| b.is_ascii_hexdigit())
            {
                return Err("invalid runtime inventory entry".into());
            }
            total = total
                .checked_add(artifact.size_bytes)
                .ok_or("runtime size limit exceeded")?;
            if total > MAX_TOTAL_BYTES {
                return Err("runtime size limit exceeded".into());
            }
            let path = root.join(name);
            if snapshot.get(name).map(|v| v.size) != Some(artifact.size_bytes) {
                return Err("runtime inventory mismatch".into());
            }
            let file = File::open(&path).map_err(|_| "runtime artifact unavailable")?;
            if digest_reader(file, artifact.size_bytes, cancelled)? != artifact.sha256 {
                return Err("runtime artifact hash mismatch".into());
            }
        }
        let bundle = Self { root, snapshot };
        bundle.validate_with_cancel(cancelled)?;
        Ok(bundle)
    }

    pub fn validate(&self) -> Result<(), String> {
        self.validate_with_cancel(&AtomicBool::new(false))
    }

    fn validate_with_cancel(&self, cancelled: &AtomicBool) -> Result<(), String> {
        if inventory(&self.root, cancelled)? != self.snapshot {
            return Err("verified runtime artifacts changed".into());
        }
        Ok(())
    }
}

fn digest_reader(
    mut reader: impl Read,
    expected: u64,
    cancelled: &AtomicBool,
) -> Result<String, String> {
    let mut digest = Sha256::new();
    let mut read = 0u64;
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        check_cancel(cancelled)?;
        let n = reader
            .read(&mut buffer)
            .map_err(|_| "runtime artifact unreadable")?;
        check_cancel(cancelled)?;
        if n == 0 {
            break;
        }
        read += n as u64;
        if read > expected {
            return Err("runtime artifact changed".into());
        }
        digest.update(&buffer[..n]);
    }
    if read != expected {
        return Err("runtime artifact changed".into());
    }
    Ok(format!("{:x}", digest.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    use std::time::{SystemTime, UNIX_EPOCH};

    struct Fixture {
        root: PathBuf,
        exe: PathBuf,
        manifest: Value,
        license_sha: String,
    }
    impl Fixture {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!(
                "oyvyo-runtime-bundle-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir_all(&root).unwrap();
            let (platform, arch, archive, archive_sha) = target().unwrap();
            let name = if platform == "win32" {
                "llama-server.exe"
            } else {
                "llama-server"
            };
            let exe = root.join(name);
            fs::write(&exe, b"fixture executable").unwrap();
            fs::write(root.join("library.bin"), b"fixture library").unwrap();
            fs::write(root.join("LICENSE"), b"fixture license").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&exe, fs::Permissions::from_mode(0o700)).unwrap();
            }
            let license_sha = format!("{:x}", Sha256::digest(b"fixture license"));
            let mut files = serde_json::Map::new();
            for file in [name, "library.bin", "LICENSE"] {
                let bytes = fs::read(root.join(file)).unwrap();
                files.insert(
                    file.into(),
                    json!({"sizeBytes":bytes.len(),"sha256":format!("{:x}",Sha256::digest(bytes))}),
                );
            }
            let manifest = json!({"runtime":"llama.cpp","release":"b11800","platform":platform,"arch":arch,"archive":archive,"archiveUrl":format!("https://github.com/ggml-org/llama.cpp/releases/download/b11800/{archive}"),"archiveSizeBytes":1,"archiveSha256":archive_sha,"licenseSha256":license_sha,"executable":name,"files":files});
            let fixture = Self {
                root,
                exe,
                manifest,
                license_sha,
            };
            fixture.save();
            fixture
        }
        fn save(&self) {
            fs::write(
                self.root.join(MANIFEST),
                serde_json::to_vec(&self.manifest).unwrap(),
            )
            .unwrap();
        }
        fn verify(&self) -> Result<RuntimeBundle, String> {
            RuntimeBundle::verify_with_license(
                &self.exe,
                &AtomicBool::new(false),
                &self.license_sha,
            )
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn validates_inventory_and_rejects_observed_changes() {
        let f = Fixture::new();
        let bundle = f.verify().unwrap();
        bundle.validate().unwrap();
        fs::write(f.root.join("library.bin"), b"changed library").unwrap();
        assert!(bundle.validate().is_err());
        assert!(f.verify().is_err());
    }
    #[test]
    fn rejects_missing_extra_and_hash_mismatched_files() {
        let f = Fixture::new();
        fs::write(f.root.join("extra.bin"), b"extra").unwrap();
        assert!(f.verify().is_err());
        fs::remove_file(f.root.join("extra.bin")).unwrap();
        fs::write(f.root.join("library.bin"), b"altered library").unwrap();
        assert!(f.verify().err().unwrap().contains("hash mismatch"));
        fs::remove_file(f.root.join("library.bin")).unwrap();
        assert!(f.verify().is_err());
    }
    #[test]
    fn rejects_unsafe_wrong_target_and_unknown_manifest_fields() {
        for (field, value) in [
            ("release", json!("unknown")),
            ("arch", json!("wrong")),
            ("executable", json!("../llama-server")),
            ("archiveSha256", json!("0".repeat(64))),
            ("unknown", json!(true)),
        ] {
            let mut f = Fixture::new();
            f.manifest[field] = value;
            f.save();
            assert!(f.verify().is_err(), "{field}");
        }
        for path in [
            "../outside",
            "/absolute",
            "sub/../file",
            "sub\\file",
            "sub:stream",
            "./file",
        ] {
            let mut f = Fixture::new();
            let entry = f.manifest["files"]["library.bin"].take();
            f.manifest["files"]
                .as_object_mut()
                .unwrap()
                .remove("library.bin");
            f.manifest["files"][path] = entry;
            f.save();
            assert!(f.verify().is_err(), "{path}");
        }
        let f = Fixture::new();
        assert!(
            RuntimeBundle::verify(&f.exe, &AtomicBool::new(false)).is_err(),
            "test license cannot bypass public pin"
        );
    }
    #[test]
    fn rejects_manifest_and_inventory_limits() {
        let mut f = Fixture::new();
        f.manifest["files"]["library.bin"]["sizeBytes"] = json!(MAX_FILE_BYTES + 1);
        f.save();
        assert!(f.verify().is_err());
        fs::write(
            f.root.join(MANIFEST),
            vec![b' '; MAX_MANIFEST_BYTES as usize + 1],
        )
        .unwrap();
        assert!(f.verify().is_err());
        fs::remove_file(f.root.join(MANIFEST)).unwrap();
        assert!(f.verify().is_err());
    }
    #[cfg(unix)]
    #[test]
    fn rejects_symlink_artifacts_and_executable() {
        use std::os::unix::fs::symlink;
        let f = Fixture::new();
        fs::remove_file(f.root.join("library.bin")).unwrap();
        symlink("LICENSE", f.root.join("library.bin")).unwrap();
        assert!(f.verify().is_err());
        fs::remove_file(f.root.join("library.bin")).unwrap();
        fs::write(f.root.join("library.bin"), b"fixture library").unwrap();
        fs::remove_file(&f.exe).unwrap();
        symlink("LICENSE", &f.exe).unwrap();
        assert!(f.verify().is_err());
    }
    #[test]
    fn bounded_hash_checks_abort_after_read_and_rejects_growth() {
        struct CancelReader<'a>(&'a AtomicBool);
        impl Read for CancelReader<'_> {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                buffer[0] = 1;
                self.0.store(true, Ordering::Relaxed);
                Ok(1)
            }
        }
        let flag = AtomicBool::new(false);
        assert!(digest_reader(CancelReader(&flag), 1, &flag)
            .err()
            .unwrap()
            .contains("cancelled"));
        let flag = AtomicBool::new(false);
        assert!(digest_reader(&b"too long"[..], 1, &flag).is_err());
        assert!(digest_reader(&b"short"[..], 10, &flag).is_err());
        let f = Fixture::new();
        assert!(RuntimeBundle::verify(&f.exe, &AtomicBool::new(true))
            .err()
            .unwrap()
            .contains("cancelled"));
    }
}
