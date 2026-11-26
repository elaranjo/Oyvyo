//! Owns a model worker and, on Unix, its dedicated process group. Never reaps
//! the group leader before terminating the group: its PID anchors the PGID
//! against reuse. Descendants that deliberately leave the group are out of scope.
use std::io;
use std::process::{Child, Command, ExitStatus};

pub(crate) struct WorkerProcess {
    child: Child,
    status: Option<ExitStatus>,
}

impl WorkerProcess {
    pub(crate) fn spawn(command: &mut Command) -> io::Result<Self> {
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        Ok(Self {
            child: command.spawn()?,
            status: None,
        })
    }

    #[cfg(unix)]
    fn exited_without_reaping(&self) -> io::Result<bool> {
        // SAFETY: zeroed siginfo is valid output storage; waitid is limited to
        // this owned, unreaped direct child. WNOWAIT retains its PID identity.
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        let result = unsafe {
            libc::waitid(
                libc::P_PID,
                self.child.id() as libc::id_t,
                &mut info,
                libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
            )
        };
        if result != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(unsafe { info.si_pid() } != 0)
    }

    pub(crate) fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        if let Some(status) = self.status {
            return Ok(Some(status));
        }
        #[cfg(unix)]
        {
            // Do NOT call Child::try_wait after observing a still-live child:
            // it could exit in between and be reaped before group teardown.
            if !self.exited_without_reaping()? {
                return Ok(None);
            }
            self.stop()?;
            Ok(self.status)
        }
        #[cfg(not(unix))]
        {
            self.status = self.child.try_wait()?;
            Ok(self.status)
        }
    }

    pub(crate) fn stop(&mut self) -> io::Result<()> {
        if self.status.is_some() {
            return Ok(());
        }
        #[cfg(unix)]
        {
            // Also validate that the leader is still ours before any signal.
            // If an external reaper broke ownership, fail without signalling a
            // possibly reused numeric PID/PGID.
            let _ = self.exited_without_reaping()?;
            let pgid = i32::try_from(self.child.id())
                .map_err(|_| io::Error::other("invalid owned worker id"))?;
            // SAFETY: spawn establishes PGID=owned child PID, which is still
            // reserved by that child (possibly a zombie), never our own group.
            let result = unsafe { libc::kill(-pgid, libc::SIGKILL) };
            if result != 0 && io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH) {
                return Err(io::Error::last_os_error());
            }
        }
        // Direct-child fallback also covers a worker which changed its own
        // group; its PID is still anchored. Descendants that escaped are not
        // claimed contained. Child::kill never reaps it.
        let _ = self.child.kill();
        self.status = Some(self.child.wait()?);
        Ok(())
    }
}

impl Drop for WorkerProcess {
    fn drop(&mut self) {
        if self.stop().is_err() {
            eprintln!("model worker teardown unconfirmed");
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        path::PathBuf,
        thread,
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    };
    struct Fixture {
        process: WorkerProcess,
        root: PathBuf,
        descendant: u32,
    }
    impl Fixture {
        fn start(exit_early: bool) -> Self {
            let root = std::env::temp_dir().join(format!(
                "oyvyo-worker-group-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            std::fs::create_dir(&root).unwrap();
            let mut command = Command::new("/bin/sh");
            command.args([
                "-c",
                if exit_early {
                    "/bin/sleep 30 & echo $! > \"$OYVYO_TEST_CHILD_PID\"; exit 7"
                } else {
                    "/bin/sleep 30 & echo $! > \"$OYVYO_TEST_CHILD_PID\"; wait"
                },
            ]);
            command.env("OYVYO_TEST_CHILD_PID", root.join("child.pid"));
            let process = WorkerProcess::spawn(&mut command).unwrap();
            let end = Instant::now() + Duration::from_secs(3);
            let descendant = loop {
                if let Ok(text) = std::fs::read_to_string(root.join("child.pid")) {
                    if let Ok(pid) = text.trim().parse() {
                        break pid;
                    }
                }
                assert!(Instant::now() < end, "descendant did not start");
                thread::sleep(Duration::from_millis(5));
            };
            Self {
                process,
                root,
                descendant,
            }
        }
        fn assert_descendant_stopped(&self) {
            let end = Instant::now() + Duration::from_secs(3);
            loop {
                let status = Command::new("/bin/ps")
                    .args(["-o", "stat=", "-p", &self.descendant.to_string()])
                    .output()
                    .unwrap();
                let state = String::from_utf8_lossy(&status.stdout);
                // An orphan zombie awaits the OS reaper but cannot execute or
                // retain model memory. Do not claim that we reaped a grandchild.
                if state.trim().is_empty() || state.trim_start().starts_with('Z') {
                    break;
                }
                assert!(Instant::now() < end, "descendant remains running");
                thread::sleep(Duration::from_millis(10));
            }
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = self.process.stop();
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn stop_terminates_descendants_and_is_idempotent_without_touching_another_worker() {
        let mut a = Fixture::start(false);
        let mut b = Fixture::start(false);
        assert!(a.process.try_wait().unwrap().is_none());
        a.process.stop().unwrap();
        a.assert_descendant_stopped();
        let status = a.process.try_wait().unwrap().unwrap();
        a.process.stop().unwrap();
        assert_eq!(a.process.try_wait().unwrap(), Some(status));
        assert!(b.process.try_wait().unwrap().is_none());
        b.process.stop().unwrap();
        b.assert_descendant_stopped();
    }

    #[test]
    fn polling_an_exited_leader_terminates_descendants_before_reaping_and_preserves_exit_code() {
        let mut a = Fixture::start(true);
        let end = Instant::now() + Duration::from_secs(3);
        loop {
            if let Some(status) = a.process.try_wait().unwrap() {
                assert_eq!(status.code(), Some(7));
                break;
            }
            assert!(Instant::now() < end);
            thread::sleep(Duration::from_millis(5));
        }
        a.assert_descendant_stopped();
        a.process.stop().unwrap();
    }

    #[test]
    fn drop_terminates_the_owned_group_without_a_prior_status_poll() {
        let mut a = Fixture::start(false);
        // Move the real owner into Drop; Fixture's own explicit cleanup must
        // not be what terminates this worker or its descendant.
        let replacement =
            WorkerProcess::spawn(Command::new("/bin/sh").args(["-c", "exit 0"])).unwrap();
        let worker = std::mem::replace(&mut a.process, replacement);
        drop(worker);
        a.assert_descendant_stopped();
    }

    #[test]
    fn a_broken_external_reaper_cannot_trigger_signals_after_ownership_is_lost() {
        let mut other = Fixture::start(false);
        let mut worker =
            WorkerProcess::spawn(Command::new("/bin/sh").args(["-c", "exit 0"])).unwrap();
        worker.child.wait().unwrap(); // simulate an unexpected external reaper
        assert_eq!(
            worker.stop().unwrap_err().raw_os_error(),
            Some(libc::ECHILD)
        );
        assert!(other.process.try_wait().unwrap().is_none());
        other.process.stop().unwrap();
        other.assert_descendant_stopped();
    }
}
