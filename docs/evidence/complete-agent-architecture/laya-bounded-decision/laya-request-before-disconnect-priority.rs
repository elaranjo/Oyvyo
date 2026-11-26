//! A caller may retire its interest without pretending an ONNX run stopped.
//! The worker owns the single slot until it actually returns or drops its job.
use std::sync::{Arc, mpsc, atomic::{AtomicBool, Ordering}};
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
    fn drop(&mut self) { self.0.store(false, Ordering::Release); }
}

pub fn wait<T>(response: mpsc::Receiver<Result<T, String>>, cancelled: &AtomicBool,
    shutdown: &AtomicBool, abandoned: &AtomicBool, budget: Duration) -> Result<T, String> {
    let started = Instant::now();
    loop {
        if cancelled.load(Ordering::Acquire) || shutdown.load(Ordering::Acquire) {
            abandoned.store(true, Ordering::Release);
            return Err("Laya decision cancelled".into());
        }
        if started.elapsed() >= budget {
            abandoned.store(true, Ordering::Release);
            return Err("Laya decision deadline exceeded".into());
        }
        match response.recv_timeout(POLL.min(budget.saturating_sub(started.elapsed()))) {
            Ok(result) => {
                if cancelled.load(Ordering::Acquire) || shutdown.load(Ordering::Acquire) {
                    abandoned.store(true, Ordering::Release);
                    return Err("Laya decision cancelled".into());
                }
                if started.elapsed() >= budget {
                    abandoned.store(true, Ordering::Release);
                    return Err("Laya decision deadline exceeded".into());
                }
                return result;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return Err("Laya worker dropped its response".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retired_wait_keeps_the_slot_until_the_actual_worker_lease_retires() {
        let slot=Arc::new(AtomicBool::new(false));let lease=Lease::acquire(&slot).unwrap();
        let (tx,rx)=mpsc::channel::<Result<&str,String>>();let abandoned=AtomicBool::new(false);
        assert_eq!(wait(rx,&AtomicBool::new(false),&AtomicBool::new(false),&abandoned,Duration::from_millis(25)).unwrap_err(),"Laya decision deadline exceeded");
        assert!(abandoned.load(Ordering::Acquire));assert!(Lease::acquire(&slot).is_err());
        assert!(tx.send(Ok("late result")).is_err());drop(lease);assert!(Lease::acquire(&slot).is_ok());
    }
    #[test]
    fn cancellation_or_shutdown_rejects_an_already_available_answer() {
        for shutdown in [false,true] {
            let (tx,rx)=mpsc::channel();tx.send(Ok("stale")).unwrap();let abandoned=AtomicBool::new(false);
            assert_eq!(wait(rx,&AtomicBool::new(!shutdown),&AtomicBool::new(shutdown),&abandoned,Duration::from_secs(1)).unwrap_err(),"Laya decision cancelled");
            assert!(abandoned.load(Ordering::Acquire));
        }
    }
    #[test]
    fn live_answer_and_worker_error_preserve_their_result() {
        for result in [Ok("current"),Err("worker failure".to_string())] {
            let (tx,rx)=mpsc::channel();tx.send(result.clone()).unwrap();let abandoned=AtomicBool::new(false);
            assert_eq!(wait(rx,&AtomicBool::new(false),&AtomicBool::new(false),&abandoned,Duration::from_secs(1)),result);
            assert!(!abandoned.load(Ordering::Acquire));
        }
    }
    #[test]
    fn disconnect_has_a_closed_reason_and_does_not_fabricate_an_answer() {
        let (tx,rx)=mpsc::channel::<Result<(),String>>();drop(tx);
        assert_eq!(wait(rx,&AtomicBool::new(false),&AtomicBool::new(false),&AtomicBool::new(false),Duration::from_secs(1)).unwrap_err(),"Laya worker dropped its response");
    }
    #[test]
    fn cancellation_during_a_held_run_returns_without_releasing_the_worker_slot() {
        let cancelled=Arc::new(AtomicBool::new(false));let slot=Arc::new(AtomicBool::new(false));let lease=Lease::acquire(&slot).unwrap();
        let (_tx,rx)=mpsc::channel::<Result<(),String>>();let signal=Arc::clone(&cancelled);
        let canceller=std::thread::spawn(move||{std::thread::sleep(Duration::from_millis(20));signal.store(true,Ordering::Release);});
        let started=Instant::now();let abandoned=AtomicBool::new(false);
        assert_eq!(wait(rx,&cancelled,&AtomicBool::new(false),&abandoned,Duration::from_secs(10)).unwrap_err(),"Laya decision cancelled");
        assert!(started.elapsed()<Duration::from_secs(1));assert!(Lease::acquire(&slot).is_err());drop(lease);canceller.join().unwrap();
    }
}
