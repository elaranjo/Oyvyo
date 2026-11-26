//! Reader-side cancellation intent only. Storage deletion/admission authority
//! remains in the serial AgentService/broker. Contains no task/page payloads.
use super::*;
use operational_persistence::StorageScope;

struct Entry {
    profile_id: String,
    storage: Option<StorageScope>,
    cancelled: Arc<AtomicBool>,
}
#[derive(Default)]
pub(super) struct ScopeCancellationRegistry {
    entries: HashMap<String, Entry>,
    releases: std::collections::HashSet<StorageScope>,
}
pub(super) type SharedScopeCancellation = Arc<Mutex<ScopeCancellationRegistry>>;

fn matches_release(profile: &str, storage: Option<&StorageScope>, release: &StorageScope) -> bool {
    match release {
        StorageScope::Normal { profile_id } => profile == profile_id,
        StorageScope::Private { .. } => storage == Some(release),
    }
}
impl ScopeCancellationRegistry {
    pub fn validate_admission(
        &self,
        id: &str,
        profile: &str,
        storage: &StorageScope,
    ) -> Result<(), &'static str> {
        if self.entries.contains_key(id)
            || self.entries.len() >= 32
            || self
                .releases
                .iter()
                .any(|release| matches_release(profile, Some(storage), release))
        {
            return Err("recovery cancellation ownership unavailable");
        }
        Ok(())
    }
    pub fn validate_owner(
        &self,
        id: &str,
        profile: &str,
        storage: &StorageScope,
    ) -> Result<(), &'static str> {
        let entry = self.entries.get(id).ok_or("recovery scope owner missing")?;
        if entry.profile_id != profile
            || entry.storage.as_ref() != Some(storage)
            || entry.cancelled.load(Ordering::Relaxed)
            || self
                .releases
                .iter()
                .any(|r| matches_release(profile, Some(storage), r))
        {
            return Err("recovery scope owner released");
        }
        Ok(())
    }
    pub fn register(
        &mut self,
        id: &str,
        profile: &str,
        storage: Option<StorageScope>,
        cancelled: Arc<AtomicBool>,
    ) -> Result<(), &'static str> {
        if !self.entries.contains_key(id) && self.entries.len() >= 32 {
            return Err("scope cancellation capacity reached");
        }
        if self
            .releases
            .iter()
            .any(|release| matches_release(profile, storage.as_ref(), release))
        {
            cancelled.store(true, Ordering::Relaxed);
        }
        self.entries.insert(
            id.into(),
            Entry {
                profile_id: profile.into(),
                storage,
                cancelled,
            },
        );
        Ok(())
    }
    pub fn bind(&mut self, id: &str, storage: &StorageScope) -> Result<(), &'static str> {
        let entry = self
            .entries
            .get_mut(id)
            .ok_or("scope cancellation task unavailable")?;
        if entry.profile_id != storage.profile_id()
            || entry.storage.as_ref().is_some_and(|prior| prior != storage)
        {
            return Err("scope cancellation binding mismatch");
        }
        entry.storage = Some(storage.clone());
        if self
            .releases
            .iter()
            .any(|release| matches_release(&entry.profile_id, entry.storage.as_ref(), release))
        {
            entry.cancelled.store(true, Ordering::Relaxed);
        }
        Ok(())
    }
    pub fn remove(&mut self, id: &str) {
        self.entries.remove(id);
    }
    pub fn request_release(&mut self, storage: &StorageScope) -> Result<Vec<String>, &'static str> {
        storage.validate()?;
        if !self.releases.contains(storage) && self.releases.len() >= 4096 {
            return Err("scope cancellation release capacity reached");
        }
        // Remember intent before inspecting tasks. Admission/binding racing the
        // reader will also observe it; no process-global blanket cancellation.
        self.releases.insert(storage.clone());
        let mut ids = Vec::new();
        for (id, entry) in &self.entries {
            if matches_release(&entry.profile_id, entry.storage.as_ref(), storage) {
                entry.cancelled.store(true, Ordering::Relaxed);
                ids.push(id.clone());
            }
        }
        Ok(ids)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn private(partition: &str) -> StorageScope {
        StorageScope::Private {
            profile_id: "profile".into(),
            partition: format!("private:{partition}"),
        }
    }
    #[test]
    fn release_cancels_only_exact_private_partition_and_then_all_profile_modes() {
        let mut registry = ScopeCancellationRegistry::default();
        let a = Arc::new(AtomicBool::new(false));
        let b = Arc::new(AtomicBool::new(false));
        let legacy = Arc::new(AtomicBool::new(false));
        let foreign = Arc::new(AtomicBool::new(false));
        registry
            .register("a", "profile", Some(private("one")), a.clone())
            .unwrap();
        registry
            .register("b", "profile", Some(private("two")), b.clone())
            .unwrap();
        registry
            .register("legacy", "profile", None, legacy.clone())
            .unwrap();
        registry
            .register("foreign", "foreign", None, foreign.clone())
            .unwrap();
        assert_eq!(
            registry.request_release(&private("one")).unwrap(),
            vec!["a"]
        );
        assert!(a.load(Ordering::Relaxed));
        assert!(!b.load(Ordering::Relaxed));
        assert!(!legacy.load(Ordering::Relaxed));
        assert!(!foreign.load(Ordering::Relaxed));
        assert_eq!(
            registry
                .request_release(&StorageScope::Normal {
                    profile_id: "profile".into()
                })
                .unwrap()
                .len(),
            3
        );
        assert!(b.load(Ordering::Relaxed));
        assert!(legacy.load(Ordering::Relaxed));
        assert!(!foreign.load(Ordering::Relaxed));
    }
    #[test]
    fn release_intent_covers_admission_and_legacy_binding_races_without_inference_from_names() {
        let mut registry = ScopeCancellationRegistry::default();
        registry.request_release(&private("one")).unwrap();
        let admitted = Arc::new(AtomicBool::new(false));
        registry
            .register("new", "profile", Some(private("one")), admitted.clone())
            .unwrap();
        assert!(admitted.load(Ordering::Relaxed));
        let legacy = Arc::new(AtomicBool::new(false));
        registry
            .register("private-looking-task", "profile", None, legacy.clone())
            .unwrap();
        assert!(!legacy.load(Ordering::Relaxed));
        registry
            .bind("private-looking-task", &private("one"))
            .unwrap();
        assert!(legacy.load(Ordering::Relaxed));
        assert!(registry.bind("new", &private("two")).is_err());
        registry.remove("new");
        let fresh = Arc::new(AtomicBool::new(false));
        registry
            .register(
                "replacement",
                "profile",
                Some(private("one")),
                fresh.clone(),
            )
            .unwrap();
        assert!(fresh.load(Ordering::Relaxed));
    }
    #[test]
    fn bounds_never_evict_live_entries_or_prior_release_intent() {
        let mut registry = ScopeCancellationRegistry::default();
        for n in 0..32 {
            registry
                .register(
                    &format!("task-{n}"),
                    "profile",
                    None,
                    Arc::new(AtomicBool::new(false)),
                )
                .unwrap();
        }
        assert!(registry
            .register(
                "overflow",
                "profile",
                None,
                Arc::new(AtomicBool::new(false))
            )
            .is_err());
        registry.remove("task-0");
        registry
            .register(
                "replacement",
                "profile",
                None,
                Arc::new(AtomicBool::new(false)),
            )
            .unwrap();
        for n in 0..4096 {
            registry
                .request_release(&private(&format!("s{n}")))
                .unwrap();
        }
        assert!(registry.request_release(&private("overflow")).is_err());
        assert!(registry.request_release(&private("s0")).is_ok());
    }
}
