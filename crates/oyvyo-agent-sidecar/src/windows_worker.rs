//! Windows 10+ atomic job assignment. Never launch outside the job, even
//! suspended; a supervisor crash must close the last job handle and kill its tree.
use super::encoding;
use std::{
    cmp::Ordering,
    ffi::OsStr,
    io,
    mem::{size_of, size_of_val},
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::ExitStatusExt,
    },
    path::Path,
    process::{Command, ExitStatus},
    ptr, thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::*,
    Globalization::*,
    Security::SECURITY_ATTRIBUTES,
    Storage::FileSystem::*,
    System::{
        Console::{GetStdHandle, STD_ERROR_HANDLE},
        JobObjects::*,
        Threading::*,
    },
};

fn owned(handle: HANDLE) -> io::Result<OwnedHandle> {
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: caller passes a newly created real handle, never a pseudo/borrowed handle.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
}
fn wide(value: &OsStr) -> Vec<u16> {
    value.encode_wide().collect()
}
fn compare(a: &[u16], b: &[u16]) -> io::Result<Ordering> {
    // SAFETY: both UTF-16 slices are alive and bounded to i32 lengths by encoding::environment.
    match unsafe { CompareStringOrdinal(a.as_ptr(), a.len() as i32, b.as_ptr(), b.len() as i32, 1) }
    {
        CSTR_LESS_THAN => Ok(Ordering::Less),
        CSTR_EQUAL => Ok(Ordering::Equal),
        CSTR_GREATER_THAN => Ok(Ordering::Greater),
        _ => Err(io::Error::last_os_error()),
    }
}
fn null_stdio(access: u32) -> io::Result<OwnedHandle> {
    let name = [78, 85, 76, 0];
    let security = SECURITY_ATTRIBUTES {
        nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: ptr::null_mut(),
        bInheritHandle: 1,
    };
    // SAFETY: terminated NUL name and initialized attributes; returns a new inheritable file handle.
    owned(unsafe {
        CreateFileW(
            name.as_ptr(),
            access,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            &security,
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            ptr::null_mut(),
        )
    })
}
fn stderr() -> io::Result<OwnedHandle> {
    // SAFETY: borrowing the supervisor's standard handle, not transferring ownership.
    let source = unsafe { GetStdHandle(STD_ERROR_HANDLE) };
    if source.is_null() || source == INVALID_HANDLE_VALUE {
        return null_stdio(FILE_GENERIC_WRITE);
    }
    let mut result = ptr::null_mut();
    // SAFETY: duplicates only this real standard handle into this process, inheritable for the explicit list.
    if unsafe {
        DuplicateHandle(
            GetCurrentProcess(),
            source,
            GetCurrentProcess(),
            &mut result,
            0,
            1,
            DUPLICATE_SAME_ACCESS,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    owned(result)
}

#[repr(C, align(16))]
#[derive(Clone, Copy)]
struct Aligned([u8; 16]);
struct Attributes<'a> {
    storage: Vec<Aligned>,
    _values: std::marker::PhantomData<&'a HANDLE>,
}
impl<'a> Attributes<'a> {
    fn pointer(&self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.storage.as_ptr().cast_mut().cast()
    }
    fn new(job: &'a HANDLE, stdio: &'a [HANDLE; 3]) -> io::Result<Self> {
        let mut bytes = 0;
        // SAFETY: documented size probe; no initialized list exists on this call.
        unsafe {
            InitializeProcThreadAttributeList(ptr::null_mut(), 2, 0, &mut bytes);
        }
        if bytes == 0 || bytes > 65536 {
            return Err(io::Error::other("invalid worker attribute size"));
        }
        let storage = vec![Aligned([0; 16]); bytes.div_ceil(16)];
        let pointer = storage.as_ptr().cast_mut().cast();
        // SAFETY: aligned allocation has at least bytes of writable storage.
        if unsafe { InitializeProcThreadAttributeList(pointer, 2, 0, &mut bytes) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let list = Self {
            storage,
            _values: std::marker::PhantomData,
        };
        for (attribute, value, size) in [
            (
                PROC_THREAD_ATTRIBUTE_JOB_LIST,
                (job as *const HANDLE).cast(),
                size_of::<HANDLE>(),
            ),
            (
                PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                stdio.as_ptr().cast(),
                size_of_val(stdio),
            ),
        ] {
            // SAFETY: values are borrowed for the entire initialized list lifetime, including destruction.
            if unsafe {
                UpdateProcThreadAttribute(
                    list.pointer(),
                    0,
                    attribute as usize,
                    value,
                    size,
                    ptr::null_mut(),
                    ptr::null(),
                )
            } == 0
            {
                return Err(io::Error::last_os_error());
            }
        }
        Ok(list)
    }
}
impl Drop for Attributes<'_> {
    fn drop(&mut self) {
        // SAFETY: list initialized once and still owns live aligned backing storage.
        unsafe {
            DeleteProcThreadAttributeList(self.pointer());
        }
    }
}

pub(super) struct Process {
    process: OwnedHandle,
    job: OwnedHandle,
}
impl Process {
    pub(super) fn spawn(command: &Command) -> io::Result<Self> {
        if !Path::new(command.get_program()).is_absolute() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "worker executable must be absolute",
            ));
        }
        let mut application = wide(command.get_program());
        let mut arguments = encoding::command_line(&application, command.get_args().map(wide))?;
        application.push(0);
        let environment = encoding::environment(
            std::env::vars_os().map(|(k, v)| (wide(&k), wide(&v))),
            command.get_envs().map(|(k, v)| (wide(k), v.map(wide))),
            compare,
        )?;
        // SAFETY: unnamed job, NULL security attributes => non-inheritable handle.
        let job = owned(unsafe { CreateJobObjectW(ptr::null(), ptr::null()) })?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // SAFETY: correctly sized initialized structure; no breakaway permission is enabled.
        if unsafe {
            SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                size_of_val(&limits) as u32,
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        let input = null_stdio(FILE_GENERIC_READ)?;
        let output = null_stdio(FILE_GENERIC_WRITE)?;
        let error = stderr()?;
        let handles = [
            input.as_raw_handle(),
            output.as_raw_handle(),
            error.as_raw_handle(),
        ];
        let job_handle = job.as_raw_handle();
        let attributes = Attributes::new(&job_handle, &handles)?;
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = handles[0];
        startup.StartupInfo.hStdOutput = handles[1];
        startup.StartupInfo.hStdError = handles[2];
        startup.lpAttributeList = attributes.pointer();
        let mut info = PROCESS_INFORMATION::default();
        // SAFETY: absolute application and bounded NUL-terminated CRT command line;
        // environment double-NUL UTF-16; attributes/three stdio handles stay alive
        // through CreateProcess. JOB_LIST assigns before the first thread runs.
        if unsafe {
            CreateProcessW(
                application.as_ptr(),
                arguments.as_mut_ptr(),
                ptr::null(),
                ptr::null(),
                1,
                CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW,
                environment.as_ptr().cast(),
                ptr::null(),
                &startup.StartupInfo,
                &mut info,
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        let process = owned(info.hProcess)?;
        // Thread handle does not keep the job alive and is never needed for resume.
        let _thread = owned(info.hThread)?;
        let mut member = 0;
        // SAFETY: live process/job handles owned by this call; no PID lookup.
        if unsafe { IsProcessInJob(process.as_raw_handle(), job_handle, &mut member) } == 0
            || member == 0
        {
            // Atomic assignment should make this impossible; fail closed, using
            // only the owned process handle, never a numeric PID or process name.
            unsafe {
                TerminateProcess(process.as_raw_handle(), 1);
            }
            return Err(io::Error::other("worker job membership unconfirmed"));
        }
        Ok(Self { process, job })
    }
    pub(super) fn try_wait(&self) -> io::Result<Option<ExitStatus>> {
        // SAFETY: owned process handle remains valid for all status operations.
        match unsafe { WaitForSingleObject(self.process.as_raw_handle(), 0) } {
            WAIT_TIMEOUT => Ok(None),
            WAIT_OBJECT_0 => {
                let mut code = 0;
                if unsafe { GetExitCodeProcess(self.process.as_raw_handle(), &mut code) } == 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(Some(ExitStatus::from_raw(code)))
            }
            _ => Err(io::Error::last_os_error()),
        }
    }
    fn active(&self) -> io::Result<u32> {
        let mut accounting = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
        // SAFETY: job-owned handle, correctly sized initialized output buffer.
        if unsafe {
            QueryInformationJobObject(
                self.job.as_raw_handle(),
                JobObjectBasicAccountingInformation,
                (&mut accounting as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(),
                size_of_val(&accounting) as u32,
                ptr::null_mut(),
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(accounting.ActiveProcesses)
    }
    pub(super) fn stop(&self) -> io::Result<ExitStatus> {
        let previous = self.try_wait()?;
        // SAFETY: only this worker's unnamed owned job; no unrelated job/PID signalling.
        if unsafe { TerminateJobObject(self.job.as_raw_handle(), 1) } == 0 {
            return Err(io::Error::last_os_error());
        }
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if self.active()? == 0 {
                if let Some(status) = self.try_wait()? {
                    return Ok(previous.unwrap_or(status));
                }
            }
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "worker job teardown unconfirmed",
                ));
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::worker_process::{WorkerCommand, WorkerProcess};
    use std::{
        path::PathBuf,
        process::Stdio,
        sync::atomic::{AtomicU64, Ordering as AtomicOrdering},
    };
    const ENTRY: &str = "worker_process::windows::tests::fixture_process";
    static NONCE: AtomicU64 = AtomicU64::new(0);
    fn root() -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "oyvyo-win-job-{}-{}",
            std::process::id(),
            NONCE.fetch_add(1, AtomicOrdering::Relaxed)
        ));
        std::fs::create_dir(&p).unwrap();
        p
    }
    fn pid(path: PathBuf) -> u32 {
        let end = Instant::now() + Duration::from_secs(10);
        loop {
            if let Ok(s) = std::fs::read_to_string(&path) {
                if let Ok(pid) = s.trim().parse() {
                    return pid;
                }
            }
            assert!(Instant::now() < end, "owned fixture did not publish a PID");
            thread::sleep(Duration::from_millis(10));
        }
    }
    fn start(root: &Path, mode: &str) -> WorkerProcess {
        let mut command = WorkerCommand::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                ENTRY,
                "--ignored",
                "--nocapture",
                "--test-threads=1",
            ])
            .env("OYVYO_JOB_FIXTURE_ROOT", root)
            .env("OYVYO_JOB_FIXTURE_MODE", mode);
        WorkerProcess::spawn(&mut command).unwrap()
    }
    struct Monitor(OwnedHandle);
    impl Monitor {
        fn open(pid: u32) -> Self {
            // SAFETY: PID only acquires a stable observation/cleanup handle. No signalling by PID.
            Self(
                owned(unsafe {
                    OpenProcess(
                        PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE,
                        0,
                        pid,
                    )
                })
                .unwrap(),
            )
        }
        fn stopped(&self) -> bool {
            (unsafe { WaitForSingleObject(self.0.as_raw_handle(), 0) }) == WAIT_OBJECT_0
        }
        fn assert_stopped(&self) {
            // SAFETY: owned stable handle; bounded wait confirms terminal process, not an observation timeout.
            assert_eq!(
                unsafe { WaitForSingleObject(self.0.as_raw_handle(), 5000) },
                WAIT_OBJECT_0
            );
        }
    }
    impl Drop for Monitor {
        fn drop(&mut self) {
            // Emergency cleanup only after assertions; never used to establish job teardown.
            if !self.stopped() {
                unsafe {
                    TerminateProcess(self.0.as_raw_handle(), 90);
                    WaitForSingleObject(self.0.as_raw_handle(), 5000);
                }
            }
        }
    }
    struct Fixture {
        process: Option<WorkerProcess>,
        root: PathBuf,
        descendant: Monitor,
    }
    impl Fixture {
        fn start(mode: &str) -> Self {
            let root = root();
            let process = start(&root, mode);
            let descendant = Monitor::open(pid(root.join("leaf.pid")));
            let mut member = 0;
            assert_ne!(
                unsafe {
                    IsProcessInJob(
                        descendant.0.as_raw_handle(),
                        process.child.job.as_raw_handle(),
                        &mut member,
                    )
                },
                0
            );
            assert_eq!(member, 1, "descendant must belong to this exact worker job");
            Self {
                process: Some(process),
                root,
                descendant,
            }
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            self.process.take();
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }
    #[test]
    fn native_ordinal_environment_comparison_removes_inherited_case_variants() {
        let w = |s: &str| s.encode_utf16().collect::<Vec<_>>();
        let block = encoding::environment(
            [
                (w("oyvyo_gemini_api_key"), w("public-fixture")),
                (w("ÉTAT"), w("old")),
            ],
            [
                (w("OYVYO_GEMINI_API_KEY"), None),
                (w("état"), Some(w("new"))),
            ],
            compare,
        )
        .unwrap();
        assert_eq!(block, w("état=new\0\0"));
    }
    #[test]
    fn stop_is_idempotent_terminates_descendants_and_preserves_another_worker() {
        let mut a = Fixture::start("leader");
        let mut b = Fixture::start("leader");
        assert!(a.process.as_mut().unwrap().try_wait().unwrap().is_none());
        a.process.as_mut().unwrap().stop().unwrap();
        a.descendant.assert_stopped();
        let status = a.process.as_mut().unwrap().try_wait().unwrap();
        assert!(status.is_some());
        a.process.as_mut().unwrap().stop().unwrap();
        assert_eq!(a.process.as_mut().unwrap().try_wait().unwrap(), status);
        assert!(b.process.as_mut().unwrap().try_wait().unwrap().is_none());
        assert!(!b.descendant.stopped());
    }
    #[test]
    fn polling_exited_leader_stops_job_before_reporting_its_original_exit_code() {
        let mut a = Fixture::start("early");
        let end = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(status) = a.process.as_mut().unwrap().try_wait().unwrap() {
                assert_eq!(status.code(), Some(7));
                break;
            }
            assert!(Instant::now() < end);
            thread::sleep(Duration::from_millis(10));
        }
        a.descendant.assert_stopped();
    }
    #[test]
    fn dropping_worker_terminates_descendant_without_prior_poll() {
        let mut a = Fixture::start("leader");
        drop(a.process.take());
        a.descendant.assert_stopped();
    }
    #[test]
    fn abrupt_supervisor_death_closes_noninherited_job_and_terminates_tree() {
        let root = root();
        let mut supervisor = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                ENTRY,
                "--ignored",
                "--nocapture",
                "--test-threads=1",
            ])
            .env("OYVYO_JOB_FIXTURE_ROOT", &root)
            .env("OYVYO_JOB_FIXTURE_MODE", "supervisor")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let supervisor_guard = Monitor::open(supervisor.id());
        let leader = Monitor::open(pid(root.join("leader.pid")));
        let leaf = Monitor::open(pid(root.join("leaf.pid")));
        assert!(!leader.stopped() && !leaf.stopped());
        supervisor.kill().unwrap();
        supervisor.wait().unwrap(); // TerminateProcess; no Rust Drop in the child.
        leader.assert_stopped();
        leaf.assert_stopped();
        supervisor_guard.assert_stopped();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    #[ignore = "subprocess fixture, invoked only by the native Windows job tests"]
    fn fixture_process() {
        let root = PathBuf::from(std::env::var_os("OYVYO_JOB_FIXTURE_ROOT").expect("fixture root"));
        let mode = std::env::var("OYVYO_JOB_FIXTURE_MODE").expect("fixture mode");
        if mode == "leaf" {
            std::fs::write(root.join("leaf.pid"), std::process::id().to_string()).unwrap();
        } else if mode == "supervisor" {
            let worker = start(&root, "leader");
            let leader = unsafe { GetProcessId(worker.child.process.as_raw_handle()) };
            assert_ne!(leader, 0);
            pid(root.join("leaf.pid"));
            std::fs::write(root.join("leader.pid"), leader.to_string()).unwrap();
            thread::sleep(Duration::from_secs(30));
            drop(worker);
            panic!("supervisor was not terminated by its test");
        } else {
            let _leaf = Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    ENTRY,
                    "--ignored",
                    "--nocapture",
                    "--test-threads=1",
                ])
                .env("OYVYO_JOB_FIXTURE_MODE", "leaf")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .unwrap();
            pid(root.join("leaf.pid"));
            if mode == "early" {
                std::process::exit(7);
            }
        }
        thread::sleep(Duration::from_secs(30));
        panic!("fixture outlived its owned job");
    }
}
