//! A caller may retire its interest without pretending an ONNX run stopped.
//! The worker owns the single slot until it actually returns or drops its job.
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc, Mutex,
};
use std::time::{Duration, Instant};

pub const DECISION_TIMEOUT: Duration = Duration::from_secs(30);
const POLL: Duration = Duration::from_millis(20);

pub struct Lease(Arc<AtomicBool>);
impl Lease {
    pub fn acquire(slot: &Arc<AtomicBool>) -> Result<Self, String> {
        slot.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map_err(|_| "Laya worker is busy".to_string())?;
        Ok(Self(Arc::clone(slot)))
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// One operation's native run, never shared with a later request.
type Termination = Arc<dyn Fn() -> Result<(), ()> + Send + Sync>;
#[derive(Default)]
pub struct RunControl {
    retired: AtomicBool,
    active: Mutex<Option<Termination>>,
}
pub struct RunRegistration {
    owner: Arc<RunControl>,
    termination: Termination,
}
impl RunControl {
    pub fn is_retired(&self) -> bool {
        self.retired.load(Ordering::Acquire)
    }
    #[cfg(test)]
    pub fn active_registration_absent(&self) -> bool {
        self.active.lock().unwrap().is_none()
    }
    pub fn register(self: &Arc<Self>, termination: Termination) -> Result<RunRegistration, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "Laya native run control is unavailable")?;
        if self.is_retired() {
            return Err("Laya decision cancelled".into());
        }
        if active.is_some() {
            return Err("Laya native run is already registered".into());
        }
        *active = Some(Arc::clone(&termination));
        Ok(RunRegistration {
            owner: Arc::clone(self),
            termination,
        })
    }
    pub fn retire(&self) -> Result<(), ()> {
        if self.retired.swap(true, Ordering::AcqRel) {
            return Ok(());
        }
        // Clone before entering the native API: no native call holds this mutex.
        let termination = self.active.lock().map_err(|_| ())?.clone();
        if let Some(terminate) = termination {
            terminate()?;
        }
        Ok(())
    }
}
impl Drop for RunRegistration {
    fn drop(&mut self) {
        if let Ok(mut active) = self.owner.active.lock() {
            if active
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(current, &self.termination))
            {
                *active = None;
            }
        }
    }
}

pub fn wait<T>(
    response: mpsc::Receiver<Result<T, String>>,
    cancelled: &AtomicBool,
    shutdown: &AtomicBool,
    control: &RunControl,
    budget: Duration,
) -> Result<T, String> {
    let started = Instant::now();
    let retired = || {
        if cancelled.load(Ordering::Acquire) || shutdown.load(Ordering::Acquire) {
            Some("Laya decision cancelled")
        } else if started.elapsed() >= budget {
            Some("Laya decision deadline exceeded")
        } else {
            None
        }
    };
    loop {
        if let Some(reason) = retired() {
            if control.retire().is_err() {
                eprintln!("Laya native termination remains unconfirmed");
            }
            return Err(reason.into());
        }
        let received = response.recv_timeout(POLL.min(budget.saturating_sub(started.elapsed())));
        // Retirement also wins when the worker drops the response channel.
        if let Some(reason) = retired() {
            if control.retire().is_err() {
                eprintln!("Laya native termination remains unconfirmed");
            }
            return Err(reason.into());
        }
        match received {
            Ok(result) => return result,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err("Laya worker dropped its response".into())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_termination_is_registered_per_run_and_requested_only_once() {
        let control = Arc::new(RunControl::default());
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let observed = Arc::clone(&calls);
        let _registered = control
            .register(Arc::new(move || {
                observed.fetch_add(1, Ordering::Relaxed);
                Ok(())
            }))
            .unwrap();
        control.retire().unwrap();
        control.retire().unwrap();
        assert_eq!(calls.load(Ordering::Relaxed), 1);
    }
    #[test]
    fn retirement_before_registration_prevents_a_native_run() {
        let control = Arc::new(RunControl::default());
        control.retire().unwrap();
        assert!(control
            .register(Arc::new(|| panic!("Native run must not be entered")))
            .is_err());
    }
    #[test]
    fn completed_registration_cannot_cancel_a_later_or_unrelated_run() {
        let control = Arc::new(RunControl::default());
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let observed = Arc::clone(&calls);
        let registered = control
            .register(Arc::new(move || {
                observed.fetch_add(1, Ordering::Relaxed);
                Ok(())
            }))
            .unwrap();
        assert!(control
            .register(Arc::new(|| panic!("Second run cannot register")))
            .is_err());
        drop(registered);
        control.retire().unwrap();
        assert_eq!(calls.load(Ordering::Relaxed), 0);
        let unrelated = Arc::new(RunControl::default());
        assert!(!unrelated.is_retired());
        assert!(unrelated.register(Arc::new(|| Ok(()))).is_ok());
    }
    #[test]
    fn termination_failure_does_not_retire_the_worker_lease() {
        let slot = Arc::new(AtomicBool::new(false));
        let lease = Lease::acquire(&slot).unwrap();
        let control = Arc::new(RunControl::default());
        let _registered = control.register(Arc::new(|| Err(()))).unwrap();
        assert!(control.retire().is_err());
        assert!(control.is_retired());
        assert!(Lease::acquire(&slot).is_err());
        drop(lease);
        assert!(Lease::acquire(&slot).is_ok());
    }
    #[test]
    fn retired_wait_keeps_the_slot_until_the_actual_worker_lease_retires() {
        let slot = Arc::new(AtomicBool::new(false));
        let lease = Lease::acquire(&slot).unwrap();
        let (tx, rx) = mpsc::channel::<Result<&str, String>>();
        let abandoned = RunControl::default();
        assert_eq!(
            wait(
                rx,
                &AtomicBool::new(false),
                &AtomicBool::new(false),
                &abandoned,
                Duration::from_millis(25)
            )
            .unwrap_err(),
            "Laya decision deadline exceeded"
        );
        assert!(abandoned.is_retired());
        assert!(Lease::acquire(&slot).is_err());
        assert!(tx.send(Ok("late result")).is_err());
        drop(lease);
        assert!(Lease::acquire(&slot).is_ok());
    }
    #[test]
    fn cancellation_or_shutdown_rejects_an_already_available_answer() {
        for shutdown in [false, true] {
            let (tx, rx) = mpsc::channel();
            tx.send(Ok("stale")).unwrap();
            let abandoned = RunControl::default();
            assert_eq!(
                wait(
                    rx,
                    &AtomicBool::new(!shutdown),
                    &AtomicBool::new(shutdown),
                    &abandoned,
                    Duration::from_secs(1)
                )
                .unwrap_err(),
                "Laya decision cancelled"
            );
            assert!(abandoned.is_retired());
        }
    }
    #[test]
    fn live_answer_and_worker_error_preserve_their_result() {
        for result in [Ok("current"), Err("worker failure".to_string())] {
            let (tx, rx) = mpsc::channel();
            tx.send(result.clone()).unwrap();
            let abandoned = RunControl::default();
            assert_eq!(
                wait(
                    rx,
                    &AtomicBool::new(false),
                    &AtomicBool::new(false),
                    &abandoned,
                    Duration::from_secs(1)
                ),
                result
            );
            assert!(!abandoned.is_retired());
        }
    }
    #[test]
    fn disconnect_has_a_closed_reason_and_does_not_fabricate_an_answer() {
        let (tx, rx) = mpsc::channel::<Result<(), String>>();
        drop(tx);
        assert_eq!(
            wait(
                rx,
                &AtomicBool::new(false),
                &AtomicBool::new(false),
                &RunControl::default(),
                Duration::from_secs(1)
            )
            .unwrap_err(),
            "Laya worker dropped its response"
        );
    }
    #[test]
    fn cancellation_during_a_held_run_returns_without_releasing_the_worker_slot() {
        let cancelled = Arc::new(AtomicBool::new(false));
        let slot = Arc::new(AtomicBool::new(false));
        let lease = Lease::acquire(&slot).unwrap();
        let (_tx, rx) = mpsc::channel::<Result<(), String>>();
        let signal = Arc::clone(&cancelled);
        let canceller = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(20));
            signal.store(true, Ordering::Release);
        });
        let started = Instant::now();
        let abandoned = RunControl::default();
        assert_eq!(
            wait(
                rx,
                &cancelled,
                &AtomicBool::new(false),
                &abandoned,
                Duration::from_secs(10)
            )
            .unwrap_err(),
            "Laya decision cancelled"
        );
        assert!(started.elapsed() < Duration::from_secs(1));
        assert!(Lease::acquire(&slot).is_err());
        drop(lease);
        canceller.join().unwrap();
    }
}
