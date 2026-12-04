//! Bounded request-local display metadata. The ordered actor is the only writer;
//! the control reader never reads task/model state or grants transition authority.
use serde::Serialize;
use std::cell::RefCell;
use std::marker::PhantomData;
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    LocalPlanning,
    ExternalPlanning,
    LocalAssistanceReview,
    ExternalAssistanceReview,
}
impl Phase {
    pub fn metric_label(self) -> &'static str {
        match self {
            Self::LocalPlanning => "local_planning",
            Self::ExternalPlanning => "external_planning",
            Self::LocalAssistanceReview => "local_assistance_review",
            Self::ExternalAssistanceReview => "external_assistance_review",
        }
    }
}
thread_local! { static CURRENT_METRIC_PHASES: RefCell<Vec<(u64, Phase)>> = const { RefCell::new(Vec::new()) }; }
static NEXT_METRIC_PHASE_TOKEN: AtomicU64 = AtomicU64::new(1);
pub fn current_metric_phase() -> Option<Phase> {
    CURRENT_METRIC_PHASES.with(|phases| phases.borrow().last().map(|(_, phase)| *phase))
}
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Snapshot {
    pub task_id: String,
    pub profile_id: String,
    pub tab_id: String,
    pub objective_revision: u64,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub phase: Phase,
}
impl Snapshot {
    fn valid(&self) -> bool {
        [&self.task_id, &self.profile_id, &self.tab_id]
            .iter()
            .all(|s| !s.is_empty() && s.len() <= 128 && !s.chars().any(char::is_control))
            && self.objective_revision > 0
            && self.generation > 0
            && self.observation_fingerprint.len() == 64
            && self
                .observation_fingerprint
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    }
    pub fn with_phase(&self, phase: Phase) -> Self {
        Self {
            phase,
            ..self.clone()
        }
    }
}
#[derive(Default)]
struct State {
    epoch: u64,
    step: u64,
    request_id: Option<String>,
    snapshot: Option<Snapshot>,
}
#[derive(Clone)]
pub struct Reporter(Arc<Mutex<State>>, bool);
#[derive(Clone)]
pub struct Reader(Arc<Mutex<State>>);
pub struct RequestLease {
    reporter: Reporter,
    epoch: Option<u64>,
}
pub struct ActivityLease {
    reporter: Reporter,
    identity: Option<(u64, u64)>,
    metric_phase_token: Option<u64>,
    _thread_bound: PhantomData<Rc<()>>,
}
impl Reporter {
    pub fn with_metric_tracking(enabled: bool) -> Self {
        Self(Arc::new(Mutex::new(State::default())), enabled)
    }
    pub fn reader(&self) -> Reader {
        Reader(Arc::clone(&self.0))
    }
    pub fn begin(&self, request_id: &str) -> RequestLease {
        let epoch = self.0.lock().ok().and_then(|mut s| {
            s.snapshot = None;
            s.request_id = None;
            if request_id.is_empty() || request_id.len() > 128 {
                return None;
            }
            s.epoch = s.epoch.checked_add(1)?;
            s.step = 0;
            s.request_id = Some(request_id.into());
            Some(s.epoch)
        });
        RequestLease {
            reporter: self.clone(),
            epoch,
        }
    }
    pub fn inference(&self, snapshot: Snapshot) -> ActivityLease {
        let phase = snapshot.phase;
        let identity = self.0.lock().ok().and_then(|mut s| {
            s.snapshot = None;
            if s.request_id.is_none() || !snapshot.valid() {
                return None;
            }
            s.step = s.step.checked_add(1)?;
            s.snapshot = Some(snapshot);
            Some((s.epoch, s.step))
        });
        let metric_phase_token = (self.1 && identity.is_some()).then(|| {
            let token = NEXT_METRIC_PHASE_TOKEN.fetch_add(1, Ordering::Relaxed);
            CURRENT_METRIC_PHASES.with(|phases| phases.borrow_mut().push((token, phase)));
            token
        });
        ActivityLease {
            reporter: self.clone(),
            identity,
            metric_phase_token,
            _thread_bound: PhantomData,
        }
    }
    pub fn read(&self, request_id: &str) -> Option<Snapshot> {
        self.reader().read(request_id)
    }
}
impl Default for Reporter {
    fn default() -> Self {
        Self::with_metric_tracking(false)
    }
}
impl Reader {
    pub fn read(&self, request_id: &str) -> Option<Snapshot> {
        let s = self.0.lock().ok()?;
        if s.request_id.as_deref() != Some(request_id) {
            return None;
        }
        s.snapshot.clone()
    }
}
impl Drop for RequestLease {
    fn drop(&mut self) {
        if let Ok(mut s) = self.reporter.0.lock() {
            if self.epoch == Some(s.epoch) {
                s.request_id = None;
                s.snapshot = None;
            }
        }
    }
}
impl Drop for ActivityLease {
    fn drop(&mut self) {
        if let Some(token) = self.metric_phase_token {
            CURRENT_METRIC_PHASES.with(|phases| phases.borrow_mut().retain(|(id, _)| *id != token));
        }
        if let Ok(mut s) = self.reporter.0.lock() {
            if self.identity == Some((s.epoch, s.step)) {
                s.snapshot = None;
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn snapshot() -> Snapshot {
        Snapshot {
            task_id: "task".into(),
            profile_id: "profile".into(),
            tab_id: "tab".into(),
            objective_revision: 1,
            generation: 2,
            observation_fingerprint: "a".repeat(64),
            phase: Phase::ExternalPlanning,
        }
    }
    #[test]
    fn request_and_inference_lifetimes_and_exact_target() {
        let r = Reporter::default();
        let request = r.begin("request");
        assert!(r.read("request").is_none());
        let activity = r.inference(snapshot());
        assert_eq!(r.read("request"), Some(snapshot()));
        assert!(r.read("foreign").is_none());
        drop(activity);
        assert!(r.read("request").is_none());
        let _activity = r.inference(snapshot());
        drop(request);
        assert!(r.read("request").is_none());
    }
    #[test]
    fn old_leases_cannot_clear_new_request_or_inference_even_with_reused_id() {
        let r = Reporter::default();
        let old = r.begin("same");
        let old_activity = r.inference(snapshot());
        let new = r.begin("same");
        let current = r.inference(snapshot().with_phase(Phase::LocalPlanning));
        drop(old_activity);
        drop(old);
        assert_eq!(r.read("same").unwrap().phase, Phase::LocalPlanning);
        let newer = r.inference(snapshot());
        drop(current);
        assert_eq!(r.read("same").unwrap().phase, Phase::ExternalPlanning);
        drop(newer);
        drop(new);
    }
    #[test]
    fn invalid_or_unowned_metadata_never_becomes_progress() {
        let r = Reporter::default();
        let _a = r.inference(snapshot());
        assert!(r.read("request").is_none());
        let _request = r.begin("request");
        for invalid in [
            Snapshot {
                task_id: "x".repeat(129),
                ..snapshot()
            },
            Snapshot {
                generation: 0,
                ..snapshot()
            },
            Snapshot {
                observation_fingerprint: "Z".repeat(64),
                ..snapshot()
            },
        ] {
            let _a = r.inference(invalid);
            assert!(r.read("request").is_none());
        }
    }
    #[test]
    fn reader_clone_sees_only_closed_bounded_fields() {
        let r = Reporter::default();
        let _request = r.begin("request");
        let _a = r.inference(snapshot());
        let reader = r.reader();
        let bytes = std::thread::spawn(move || {
            serde_json::to_vec(&reader.read("request").unwrap()).unwrap()
        })
        .join()
        .unwrap();
        let value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(value.as_object().unwrap().len(), 7);
        assert!(bytes.len() < 1024);
        for forbidden in ["prompt", "image", "model", "endpoint", "approval", "state"] {
            assert!(value.get(forbidden).is_none());
        }
    }
    #[test]
    fn metric_phase_is_scoped_and_restores_after_out_of_order_lease_drop() {
        let disabled = Reporter::default();
        let disabled_request = disabled.begin("disabled");
        let disabled_activity = disabled.inference(snapshot());
        assert_eq!(current_metric_phase(), None);
        drop(disabled_activity);
        drop(disabled_request);

        let r = Reporter::with_metric_tracking(true);
        let request = r.begin("request");
        assert_eq!(current_metric_phase(), None);
        let old = r.inference(snapshot());
        assert_eq!(current_metric_phase(), Some(Phase::ExternalPlanning));
        let current = r.inference(snapshot().with_phase(Phase::ExternalAssistanceReview));
        assert_eq!(
            current_metric_phase(),
            Some(Phase::ExternalAssistanceReview)
        );
        drop(old);
        assert_eq!(
            current_metric_phase(),
            Some(Phase::ExternalAssistanceReview)
        );
        drop(current);
        assert_eq!(current_metric_phase(), None);
        drop(request);
    }
}
