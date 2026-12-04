//! Owns a model worker and its Unix process group or Windows Job Object.
//! Windows assigns the job atomically before execution. Unix never reaps
//! the group leader before terminating the group: its PID anchors the PGID
//! against reuse. Descendants that deliberately leave the group are out of scope.
use std::ffi::OsStr;
use std::io;
#[cfg(not(windows))]
use std::process::Child;
use std::process::{Command, ExitStatus, Stdio};

#[cfg(any(windows, test))]
#[path = "windows_worker_encoding.rs"]
mod encoding;
#[cfg(windows)]
#[path = "windows_worker.rs"]
mod windows;

/// Fixed stdio and inherited environment with explicit edits. No arbitrary
/// std::Command state that the atomic Windows launcher could silently ignore.
pub(crate) struct WorkerCommand {
    inner: Command,
}
impl WorkerCommand {
    pub(crate) fn new(program: impl AsRef<OsStr>) -> Self {
        let mut inner = Command::new(program);
        inner
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit());
        Self { inner }
    }
    pub(crate) fn arg(&mut self, arg: impl AsRef<OsStr>) -> &mut Self {
        self.inner.arg(arg);
        self
    }
    pub(crate) fn args<I, S>(&mut self, args: I) -> &mut Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<OsStr>,
    {
        self.inner.args(args);
        self
    }
    pub(crate) fn env(&mut self, key: impl AsRef<OsStr>, value: impl AsRef<OsStr>) -> &mut Self {
        self.inner.env(key, value);
        self
    }
    pub(crate) fn env_remove(&mut self, key: impl AsRef<OsStr>) -> &mut Self {
        self.inner.env_remove(key);
        self
    }

    #[cfg(unix)]
    pub(crate) fn command(&self) -> &Command {
        &self.inner
    }
}

pub(crate) struct WorkerProcess {
    #[cfg(not(windows))]
    child: Child,
    #[cfg(windows)]
    child: windows::Process,
    status: Option<ExitStatus>,
}

impl WorkerProcess {
    pub(crate) fn spawn(command: &mut WorkerCommand) -> io::Result<Self> {
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.inner.process_group(0);
        }
        Ok(Self {
            #[cfg(not(windows))]
            child: command.inner.spawn()?,
            #[cfg(windows)]
            child: windows::Process::spawn(&command.inner)?,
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
        #[cfg(windows)]
        {
            if self.child.try_wait()?.is_none() {
                return Ok(None);
            }
            self.stop()?;
            Ok(self.status)
        }
        #[cfg(not(any(unix, windows)))]
        {
            self.status = self.child.try_wait()?;
            Ok(self.status)
        }
    }

    // Darwin skips zombies when signalling a group and can return EPERM for
    // a zombie-only group. Accept that case only with a bounded independent
    // membership check, while the owned leader is still unreaped. Never turn
    // an arbitrary EPERM (or failed/truncated inspection) into success.
    #[cfg(target_os = "macos")]
    fn exited_group_only(&self, pgid: i32) -> bool {
        let mut pids = [0i32; 129];
        let capacity = std::mem::size_of_val(&pids) as i32;
        // SAFETY: libproc writes at most capacity bytes to this typed buffer.
        let count = unsafe {
            *libc::__error() = 0;
            libc::proc_listpgrppids(pgid, pids.as_mut_ptr().cast(), capacity)
        };
        let error = io::Error::last_os_error().raw_os_error().unwrap_or(0);
        // Unlike proc_listpids, this wrapper returns a PID count, not bytes.
        if count < 0 || count as usize >= pids.len() || count == 0 && error != 0 {
            return false;
        }
        for &pid in &pids[..count as usize] {
            if pid == 0 || pid == self.child.id() as i32 {
                continue;
            }
            // SAFETY: proc_bsdinfo is valid zeroed output storage; require the
            // full structure, matching group and zombie state before accepting.
            let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
            let size = std::mem::size_of_val(&info) as i32;
            let received = unsafe {
                libc::proc_pidinfo(
                    pid,
                    libc::PROC_PIDTBSDINFO,
                    0,
                    (&mut info as *mut libc::proc_bsdinfo).cast(),
                    size,
                )
            };
            if received != size || info.pbi_pgid != pgid as u32 || info.pbi_status != libc::SZOMB {
                return false;
            }
        }
        true
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    fn exited_group_only(&self, _pgid: i32) -> bool {
        false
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
            let exited = self.exited_without_reaping()?;
            let pgid = i32::try_from(self.child.id())
                .map_err(|_| io::Error::other("invalid owned worker id"))?;
            // SAFETY: spawn establishes PGID=owned child PID, which is still
            // reserved by that child (possibly a zombie), never our own group.
            let result = unsafe { libc::kill(-pgid, libc::SIGKILL) };
            if result != 0 {
                let error = io::Error::last_os_error();
                if error.raw_os_error() != Some(libc::ESRCH)
                    && !(error.raw_os_error() == Some(libc::EPERM)
                        && exited
                        && self.exited_group_only(pgid))
                {
                    return Err(error);
                }
            }
        }
        #[cfg(windows)]
        {
            self.status = Some(self.child.stop()?);
            return Ok(());
        }
        #[cfg(not(windows))]
        {
            // Direct-child fallback also covers a worker which changed its own
            // group; its PID is still anchored. Descendants that escaped are not
            // claimed contained. Child::kill never reaps it.
            let _ = self.child.kill();
            self.status = Some(self.child.wait()?);
            Ok(())
        }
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
            let mut command = WorkerCommand::new("/bin/sh");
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
            WorkerProcess::spawn(WorkerCommand::new("/bin/sh").args(["-c", "exit 0"])).unwrap();
        let worker = std::mem::replace(&mut a.process, replacement);
        drop(worker);
        a.assert_descendant_stopped();
    }

    #[test]
    fn a_broken_external_reaper_cannot_trigger_signals_after_ownership_is_lost() {
        let mut other = Fixture::start(false);
        let mut worker =
            WorkerProcess::spawn(WorkerCommand::new("/bin/sh").args(["-c", "exit 0"])).unwrap();
        worker.child.wait().unwrap(); // simulate an unexpected external reaper
        assert_eq!(
            worker.stop().unwrap_err().raw_os_error(),
            Some(libc::ECHILD)
        );
        assert!(other.process.try_wait().unwrap().is_none());
        other.process.stop().unwrap();
        other.assert_descendant_stopped();
    }
    #[test]
    fn a_forcibly_killed_leader_without_descendants_is_reaped() {
        let mut worker =
            WorkerProcess::spawn(WorkerCommand::new("/bin/sh").args(["-c", "exec /bin/sleep 30"]))
                .unwrap();
        worker.child.kill().unwrap();
        let end = Instant::now() + Duration::from_secs(3);
        while !worker
            .exited_without_reaping()
            .expect("observe own killed leader")
        {
            assert!(Instant::now() < end);
            thread::sleep(Duration::from_millis(5));
        }
        worker.stop().expect("terminate killed leader group");
        assert!(worker.try_wait().unwrap().unwrap().code().is_none());
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn zombie_group_exception_refuses_a_group_with_a_running_descendant() {
        let a = Fixture::start(false);
        assert!(!a.process.exited_group_only(a.process.child.id() as i32));
    }
}
