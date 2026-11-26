//! Supervises Unix model workers across an unexpected sidecar exit.
//!
//! The supervisor is the same executable in a private pipe-driven mode. It is
//! the worker's parent and keeps its PID anchored until group teardown. EOF on
//! the pipe means the sidecar is gone or has requested release. No PID supplied
//! by the renderer, model, or a recovered checkpoint is ever signalled.
use crate::worker_process::{WorkerCommand, WorkerProcess};
use std::io;
use std::process::ExitStatus;

#[cfg(any(not(unix), test))]
pub(crate) type ModelWorker = WorkerProcess;

#[cfg(all(unix, not(test)))]
pub(crate) struct ModelWorker {
    child: std::process::Child,
    status: Option<ExitStatus>,
}

#[cfg(all(unix, not(test)))]
impl ModelWorker {
    pub(crate) fn spawn(command: &mut WorkerCommand) -> io::Result<Self> {
        use std::io::Write;
        use std::process::{Command, Stdio};
        let config = unix::Config::from_command(command.command());
        let serialized = serde_json::to_vec(&config).map_err(io::Error::other)?;
        if serialized.len() > unix::MAX_CONFIG_BYTES {
            return Err(io::Error::other(
                "model supervisor configuration exceeds bound",
            ));
        }
        let mut child = Command::new(std::env::current_exe()?)
            .arg(unix::MODE)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()?;
        let result = child
            .stdin
            .as_mut()
            .ok_or_else(|| io::Error::other("model supervisor pipe unavailable"))
            .and_then(|input| {
                input.write_all(&serialized)?;
                input.write_all(b"\n")?;
                input.flush()
            });
        if let Err(error) = result {
            drop(child.stdin.take());
            // EOF tells the supervisor to retire any worker it started. Reap
            // it when possible without signalling an unverified process tree.
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
            while std::time::Instant::now() < deadline {
                match child.try_wait() {
                    Ok(Some(_)) | Err(_) => break,
                    Ok(None) => std::thread::sleep(std::time::Duration::from_millis(10)),
                }
            }
            return Err(error);
        }
        Ok(Self {
            child,
            status: None,
        })
    }
    pub(crate) fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        if self.status.is_none() {
            self.status = self.child.try_wait()?;
        }
        Ok(self.status)
    }
    pub(crate) fn stop(&mut self) -> io::Result<()> {
        drop(self.child.stdin.take());
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
        loop {
            if let Some(status) = self.try_wait()? {
                return if status.success() {
                    Ok(())
                } else {
                    Err(io::Error::other("model supervisor release unconfirmed"))
                };
            }
            if std::time::Instant::now() >= deadline {
                return Err(io::Error::other("model supervisor release timed out"));
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }
}

#[cfg(all(unix, not(test)))]
impl Drop for ModelWorker {
    fn drop(&mut self) {
        if self.stop().is_err() {
            eprintln!("model supervisor teardown unconfirmed");
        }
    }
}

#[cfg(unix)]
mod unix {
    use super::*;
    use serde::{Deserialize, Serialize};
    use std::ffi::OsString;
    use std::io::{BufRead, Read};
    use std::os::unix::ffi::{OsStrExt, OsStringExt};
    use std::sync::mpsc;
    use std::time::Duration;

    pub(super) const MODE: &str = "--model-worker-supervisor-v1";
    pub(super) const MAX_CONFIG_BYTES: usize = 128 * 1024;
    #[derive(Serialize, Deserialize)]
    #[serde(deny_unknown_fields)]
    pub(super) struct Config {
        program: Vec<u8>,
        args: Vec<Vec<u8>>,
        env: Vec<(Vec<u8>, Option<Vec<u8>>)>,
    }
    impl Config {
        pub(super) fn from_command(command: &std::process::Command) -> Self {
            Self {
                program: command.get_program().as_bytes().to_vec(),
                args: command.get_args().map(|a| a.as_bytes().to_vec()).collect(),
                env: command
                    .get_envs()
                    .map(|(k, v)| (k.as_bytes().to_vec(), v.map(|x| x.as_bytes().to_vec())))
                    .collect(),
            }
        }
        fn command(self) -> io::Result<WorkerCommand> {
            if self.program.is_empty() || self.args.len() > 128 || self.env.len() > 128 {
                return Err(io::Error::other("invalid model supervisor configuration"));
            }
            let mut command = WorkerCommand::new(OsString::from_vec(self.program));
            for arg in self.args {
                command.arg(OsString::from_vec(arg));
            }
            for (key, value) in self.env {
                let key = OsString::from_vec(key);
                if let Some(value) = value {
                    command.env(key, OsString::from_vec(value));
                } else {
                    command.env_remove(key);
                }
            }
            Ok(command)
        }
    }
    pub(super) fn run() -> io::Result<()> {
        let input = io::stdin();
        let mut input = io::BufReader::new(input);
        let mut line = Vec::new();
        let length = input
            .by_ref()
            .take((MAX_CONFIG_BYTES + 1) as u64)
            .read_until(b'\n', &mut line)?;
        if length == 0 || length > MAX_CONFIG_BYTES || line.last() != Some(&b'\n') {
            return Err(io::Error::other(
                "invalid model supervisor configuration frame",
            ));
        }
        let config: Config = serde_json::from_slice(&line).map_err(io::Error::other)?;
        drop(line);
        let mut command = config.command()?;
        let mut worker = WorkerProcess::spawn(&mut command)?;
        let (sender, receiver) = mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut byte = [0u8; 1];
            let result = input.read(&mut byte);
            let _ = sender.send(result);
        });
        loop {
            match receiver.recv_timeout(Duration::from_millis(100)) {
                // Any byte or I/O error is a closed control channel, never a command.
                Ok(_) | Err(mpsc::RecvTimeoutError::Disconnected) => return worker.stop(),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if worker.try_wait()?.is_some() {
                        // WorkerProcess::try_wait has already terminated the
                        // anchored process group and reaped the worker. The
                        // sidecar separately observes that the model exited;
                        // the supervisor's status reports cleanup, not inference.
                        return Ok(());
                    }
                }
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn configuration_preserves_raw_unix_arguments_and_environment_removals() {
            let mut command = WorkerCommand::new(OsString::from_vec(vec![b'/', b'x', 0xff]));
            command
                .arg(OsString::from_vec(vec![b'a', 0xfe]))
                .env("VISIBLE", "value")
                .env_remove("PRIVATE");
            let encoded = serde_json::to_vec(&Config::from_command(command.command())).unwrap();
            let decoded: Config = serde_json::from_slice(&encoded).unwrap();
            let reconstructed = decoded.command().unwrap();
            let inner = reconstructed.command();
            assert_eq!(inner.get_program().as_bytes(), &[b'/', b'x', 0xff]);
            assert_eq!(inner.get_args().next().unwrap().as_bytes(), &[b'a', 0xfe]);
            let edits: Vec<_> = inner
                .get_envs()
                .map(|(k, v)| (k.as_bytes().to_vec(), v.map(|s| s.as_bytes().to_vec())))
                .collect();
            assert!(edits.contains(&(b"VISIBLE".to_vec(), Some(b"value".to_vec()))));
            assert!(edits.contains(&(b"PRIVATE".to_vec(), None)));
        }
        #[test]
        fn configuration_rejects_empty_program_and_excessive_arguments() {
            assert!(Config {
                program: vec![],
                args: vec![],
                env: vec![]
            }
            .command()
            .is_err());
            assert!(Config {
                program: b"/x".to_vec(),
                args: vec![vec![]; 129],
                env: vec![]
            }
            .command()
            .is_err());
        }
    }
}

#[cfg(unix)]
pub(crate) fn is_supervisor_mode() -> bool {
    std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == unix::MODE)
}
#[cfg(unix)]
pub(crate) fn run_supervisor() -> io::Result<()> {
    unix::run()
}
