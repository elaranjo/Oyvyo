//! Bounded request-local display metadata. The ordered actor is the only writer;
//! the control reader never reads task/model state or grants transition authority.
use serde::Serialize;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    LocalPlanning,
    ExternalPlanning,
    LocalAssistanceReview,
    ExternalAssistanceReview,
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
#[derive(Clone, Default)]
pub struct Reporter(Arc<Mutex<State>>);
#[derive(Clone)]
pub struct Reader(Arc<Mutex<State>>);
pub struct RequestLease {
    reporter: Reporter,
    epoch: Option<u64>,
}
pub struct ActivityLease {
    reporter: Reporter,
    identity: Option<(u64, u64)>,
}
impl Reporter {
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
        let identity = self.0.lock().ok().and_then(|mut s| {
            s.snapshot = None;
            if s.request_id.is_none() || !snapshot.valid() {
                return None;
            }
            s.step = s.step.checked_add(1)?;
            s.snapshot = Some(snapshot);
            Some((s.epoch, s.step))
        });
        ActivityLease {
            reporter: self.clone(),
            identity,
        }
    }
    pub fn read(&self, request_id: &str) -> Option<Snapshot> {
        self.reader().read(request_id)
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
}
