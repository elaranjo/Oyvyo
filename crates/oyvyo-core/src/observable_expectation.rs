//! Closed model proposals and native-only binding. This module grants no
//! execution and is not advertised until actor/SDK/projection integration lands.
use serde::{Deserialize, Serialize};

pub const CAPABILITY: &str = "agent.typed-effect-expectation.v1";
fn object_fields<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<T, D::Error> {
    struct Object<T>(std::marker::PhantomData<T>);
    impl<'de, T: Deserialize<'de>> serde::de::Visitor<'de> for Object<T> {
        type Value = T;
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a closed object")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(self, map: M) -> Result<T, M::Error> {
            T::deserialize(serde::de::value::MapAccessDeserializer::new(map))
        }
    }
    d.deserialize_map(Object(std::marker::PhantomData))
}
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Proposal {
    pub schema_version: u8,
    pub subject: Subject,
    pub predicate: Predicate,
}
// JSON struct sequences are deliberately excluded at the wire boundary.
impl<'de> Deserialize<'de> for Proposal {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Fields {
            schema_version: u8,
            subject: Subject,
            predicate: Predicate,
        }
        let fields: Fields = object_fields(d)?;
        Ok(Self {
            schema_version: fields.schema_version,
            subject: fields.subject,
            predicate: fields.predicate,
        })
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Subject {
    Document {},
    Control { target_id: u32 },
    NativeResource { resource_id: String },
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum TextValue {
    Public { text: String },
    ProtectedReference { reference_id: String },
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ControlProperty {
    Visible,
    Enabled,
    Expanded,
    Checked,
    Selected,
    Value,
    Text,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ControlValue {
    Boolean { value: bool },
    Text { value: TextValue },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum NativePredicate {
    ClipboardMatches { matches: bool },
    FileDelivered { delivered: bool },
    ZoomEquals { factor: f64 },
    FindMatches { minimum: u32 },
    ActiveMatch { ordinal: u32 },
    TabPresent { tab_id: String },
    TabActive { tab_id: String },
    TabAbsent { tab_id: String },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Predicate {
    TextAppears {
        value: TextValue,
    },
    ControlPropertyEquals {
        property: ControlProperty,
        value: ControlValue,
    },
    NavigationMatches {
        url: String,
    },
    NativeState {
        state: NativePredicate,
    },
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NativeStamp {
    pub task_id: String,
    pub profile_id: String,
    pub tab_id: String,
    pub window_id: String,
    pub objective_revision: u64,
    pub before_generation: u64,
    pub before_fingerprint: String,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BeforeState {
    Unfulfilled,
    AlreadySatisfied,
    Unobservable,
    SubjectUnavailable,
    DestinationDenied,
}
/// Implemented only by the native owner from the current observation and its
/// private registry. Model fields are never an implementation of this witness.
pub trait Host {
    fn stamp(&self) -> NativeStamp;
    fn public_text_allowed(&self, text: &str) -> bool;
    fn protected_reference_available(&self, reference_id: &str) -> bool;
    fn before_state(&self, proposal: &Proposal) -> BeforeState;
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rejection {
    Schema,
    Bounds,
    SubjectPredicateMismatch,
    PrivateValue,
    MissingPrivateReference,
    InvalidContext,
    Before(BeforeState),
    ContextChanged,
    InvalidActionId,
}
/// No Clone/Deserialize/public constructor: a validated proposal is consumed
/// by binding and cannot be fabricated from a wire acknowledgement.
pub struct Validated {
    proposal: Proposal,
    stamp: NativeStamp,
}
#[derive(Debug, Serialize)]
pub struct BoundExpectation {
    pub schema_version: u8,
    pub context: NativeStamp,
    pub action_id: String,
    pub proposal: Proposal,
    pub requires_private_reference: bool,
}
/// Cloneable transport projection only. It cannot be deserialized into native
/// validation/binding authority and is never accepted as a model proposal.
#[derive(Debug, Clone, Serialize)]
pub struct BoundExpectationReceipt {
    pub schema_version: u8,
    pub context: NativeStamp,
    pub action_id: String,
    pub proposal: Proposal,
    pub requires_private_reference: bool,
}
impl BoundExpectation {
    pub fn receipt(&self) -> BoundExpectationReceipt {
        BoundExpectationReceipt {
            schema_version: self.schema_version,
            context: self.context.clone(),
            action_id: self.action_id.clone(),
            proposal: self.proposal.clone(),
            requires_private_reference: self.requires_private_reference,
        }
    }
}
fn identifier(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 160
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.:".contains(&b))
}
// Existing Electron-owned private inputs are opaque bracketed handles. Shape
// recognition grants no access: Host must still attest the live reference.
fn private_reference_shape(value: &str) -> bool {
    identifier(value)
        || value
            .strip_prefix("[private-input:v1:")
            .and_then(|suffix| suffix.strip_suffix(']'))
            .is_some_and(|id| {
                id.len() == 32
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            })
}
fn text_shape(v: &TextValue, allow_empty: bool) -> bool {
    match v {
        TextValue::Public { text } => {
            (allow_empty || !text.trim().is_empty())
                && text.chars().count() <= 240
                && !text
                    .chars()
                    .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        }
        TextValue::ProtectedReference { reference_id } => private_reference_shape(reference_id),
    }
}
impl Proposal {
    pub fn parse(bytes: &[u8]) -> Result<Self, Rejection> {
        if bytes.is_empty() || bytes.len() > 4096 {
            return Err(Rejection::Bounds);
        }
        let proposal: Self = serde_json::from_slice(bytes).map_err(|_| Rejection::Schema)?;
        proposal.check_shape()?;
        Ok(proposal)
    }
    fn text_value(&self) -> Option<&TextValue> {
        match &self.predicate {
            Predicate::TextAppears { value }
            | Predicate::ControlPropertyEquals {
                value: ControlValue::Text { value },
                ..
            } => Some(value),
            _ => None,
        }
    }
    fn check_shape(&self) -> Result<(), Rejection> {
        if self.schema_version != 1 {
            return Err(Rejection::Schema);
        }
        if let Subject::NativeResource { resource_id } = &self.subject {
            if !identifier(resource_id) {
                return Err(Rejection::Bounds);
            }
        }
        let compatible = matches!(
            (&self.subject, &self.predicate),
            (
                Subject::Document {},
                Predicate::TextAppears { .. } | Predicate::NavigationMatches { .. }
            ) | (
                Subject::Control { .. },
                Predicate::ControlPropertyEquals { .. }
            ) | (
                Subject::NativeResource { .. },
                Predicate::NativeState { .. }
            )
        );
        if !compatible {
            return Err(Rejection::SubjectPredicateMismatch);
        }
        if let Some(value) = self.text_value() {
            if !text_shape(
                value,
                matches!(self.predicate, Predicate::ControlPropertyEquals { .. }),
            ) {
                return Err(Rejection::Bounds);
            }
        }
        match &self.predicate {
            Predicate::ControlPropertyEquals { property, value } => {
                let textual = matches!(property, ControlProperty::Value | ControlProperty::Text);
                if textual != matches!(value, ControlValue::Text { .. }) {
                    return Err(Rejection::SubjectPredicateMismatch);
                }
            }
            Predicate::NavigationMatches { url } => {
                let parsed = url::Url::parse(url).map_err(|_| Rejection::Schema)?;
                if url.len() > 2048
                    || url.chars().any(char::is_control)
                    || !["http", "https"].contains(&parsed.scheme())
                    || parsed.host_str().is_none()
                    || !parsed.username().is_empty()
                    || parsed.password().is_some()
                {
                    return Err(Rejection::Schema);
                }
            }
            Predicate::NativeState { state } => match state {
                NativePredicate::ZoomEquals { factor }
                    if !factor.is_finite() || !(0.25..=5.0).contains(factor) =>
                {
                    return Err(Rejection::Bounds)
                }
                NativePredicate::FindMatches { minimum } if *minimum > 1_000_000 => {
                    return Err(Rejection::Bounds)
                }
                NativePredicate::ActiveMatch { ordinal } if *ordinal > 1_000_000 => {
                    return Err(Rejection::Bounds)
                }
                NativePredicate::TabPresent { tab_id }
                | NativePredicate::TabActive { tab_id }
                | NativePredicate::TabAbsent { tab_id }
                    if !identifier(tab_id) =>
                {
                    return Err(Rejection::Bounds)
                }
                _ => {}
            },
            _ => {}
        }
        Ok(())
    }
    fn check_host(&self, host: &impl Host) -> Result<NativeStamp, Rejection> {
        self.check_shape()?;
        let stamp = host.stamp();
        if [
            &stamp.task_id,
            &stamp.profile_id,
            &stamp.tab_id,
            &stamp.window_id,
        ]
        .iter()
        .any(|s| !identifier(s))
            || stamp.objective_revision == 0
            || stamp.before_generation == 0
            || stamp.before_fingerprint.len() != 64
            || !stamp
                .before_fingerprint
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err(Rejection::InvalidContext);
        }
        if let Some(value) = self.text_value() {
            match value {
                TextValue::Public { text } if !host.public_text_allowed(text) => {
                    return Err(Rejection::PrivateValue)
                }
                TextValue::ProtectedReference { reference_id }
                    if !host.protected_reference_available(reference_id) =>
                {
                    return Err(Rejection::MissingPrivateReference)
                }
                _ => {}
            }
        }
        if let Predicate::NavigationMatches { url } = &self.predicate {
            if !host.public_text_allowed(url) {
                return Err(Rejection::PrivateValue);
            }
        }
        match host.before_state(self) {
            BeforeState::Unfulfilled => Ok(stamp),
            status => Err(Rejection::Before(status)),
        }
    }
    pub fn validate(self, host: &impl Host) -> Result<Validated, Rejection> {
        let stamp = self.check_host(host)?;
        Ok(Validated {
            proposal: self,
            stamp,
        })
    }
}
impl Validated {
    /// Read-only proposal; this view carries no binding authority.
    pub fn proposal(&self) -> &Proposal {
        &self.proposal
    }
    pub fn bind(
        self,
        host: &impl Host,
        allocate_action_id: impl FnOnce() -> String,
    ) -> Result<BoundExpectation, Rejection> {
        if self.stamp != self.proposal.check_host(host)? {
            return Err(Rejection::ContextChanged);
        }
        // The allocator is never called for an obsolete/unobservable proposal.
        let action_id = allocate_action_id();
        if !identifier(&action_id) {
            return Err(Rejection::InvalidActionId);
        }
        let requires_private_reference = matches!(
            self.proposal.text_value(),
            Some(TextValue::ProtectedReference { .. })
        );
        Ok(BoundExpectation {
            schema_version: 1,
            context: self.stamp,
            action_id,
            proposal: self.proposal,
            requires_private_reference,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    struct Witness {
        stamp: NativeStamp,
        before: BeforeState,
        private: bool,
    }
    impl Witness {
        fn current() -> Self {
            Self {
                stamp: NativeStamp {
                    task_id: "task".into(),
                    profile_id: "profile".into(),
                    tab_id: "tab".into(),
                    window_id: "window".into(),
                    objective_revision: 1,
                    before_generation: 2,
                    before_fingerprint: "a".repeat(64),
                },
                before: BeforeState::Unfulfilled,
                private: true,
            }
        }
    }
    impl Host for Witness {
        fn stamp(&self) -> NativeStamp {
            self.stamp.clone()
        }
        fn public_text_allowed(&self, text: &str) -> bool {
            !text.contains("PRIVATE")
        }
        fn protected_reference_available(&self, id: &str) -> bool {
            self.private && id == "private-ref"
        }
        fn before_state(&self, _: &Proposal) -> BeforeState {
            self.before
        }
    }
    fn raw() -> Value {
        json!({"schema_version":1,"subject":{"kind":"document"},"predicate":{"kind":"text_appears","value":{"kind":"public","text":"Current public result"}}})
    }
    fn proposal() -> Proposal {
        Proposal::parse(&serde_json::to_vec(&raw()).unwrap()).unwrap()
    }
    #[test]
    fn accepts_declarative_proposal_and_native_binding_only() {
        let host = Witness::current();
        let bound = proposal()
            .validate(&host)
            .unwrap()
            .bind(&host, || "native-action".into())
            .unwrap();
        assert_eq!(bound.action_id, "native-action");
        assert_eq!(bound.context.before_generation, 2);
        assert!(!bound.requires_private_reference);
        assert!(!serde_json::to_value(bound)
            .unwrap()
            .as_object()
            .unwrap()
            .contains_key("execution_authorized"));
    }
    #[test]
    fn rejects_model_authority_at_every_level() {
        for field in [
            "task_id",
            "profile_id",
            "tab_id",
            "window_id",
            "objective_revision",
            "action_id",
            "before_generation",
            "before_fingerprint",
            "execution_authorized",
        ] {
            for level in ["root", "subject", "predicate"] {
                let mut v = raw();
                if level == "root" {
                    v[field] = json!("forged");
                } else {
                    v[level][field] = json!("forged");
                }
                assert_eq!(
                    Proposal::parse(&serde_json::to_vec(&v).unwrap()).unwrap_err(),
                    Rejection::Schema
                );
            }
        }
    }
    #[test]
    fn rejects_missing_predicate_command_text_and_open_operators() {
        for value in [
            json!("click next"),
            json!({"kind":"javascript","code":"return true"}),
            json!({"kind":"regex","pattern":".*"}),
            Value::Null,
        ] {
            let mut v = raw();
            v["predicate"] = value;
            assert!(Proposal::parse(&serde_json::to_vec(&v).unwrap()).is_err());
        }
    }
    #[test]
    fn rejects_unknown_version_and_extra_literal_fields() {
        let mut v = raw();
        v["schema_version"] = json!(2);
        assert!(Proposal::parse(&serde_json::to_vec(&v).unwrap()).is_err());
        v = raw();
        v["predicate"]["value"]["private_raw"] = json!("PRIVATE");
        assert!(Proposal::parse(&serde_json::to_vec(&v).unwrap()).is_err());
    }
    #[test]
    fn bounds_wire_and_literal_before_validation() {
        assert_eq!(
            Proposal::parse(&[b' '; 4097]).unwrap_err(),
            Rejection::Bounds
        );
        let mut p = proposal();
        p.predicate = Predicate::TextAppears {
            value: TextValue::Public {
                text: "x".repeat(241),
            },
        };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::Bounds)
        );
    }
    #[test]
    fn rejects_subject_predicate_mismatch() {
        let mut p = proposal();
        p.subject = Subject::Control { target_id: 7 };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::SubjectPredicateMismatch)
        );
    }
    #[test]
    fn rejects_text_for_boolean_control_property() {
        let mut p = proposal();
        p.subject = Subject::Control { target_id: 7 };
        p.predicate = Predicate::ControlPropertyEquals {
            property: ControlProperty::Enabled,
            value: ControlValue::Text {
                value: TextValue::Public {
                    text: "true".into(),
                },
            },
        };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::SubjectPredicateMismatch)
        );
    }
    #[test]
    fn accepts_observable_boolean_control_through_host() {
        let p = Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Expanded,
                value: ControlValue::Boolean { value: true },
            },
        };
        assert!(p.validate(&Witness::current()).is_ok());
    }
    #[test]
    fn public_literal_still_requires_live_privacy_policy() {
        let mut p = proposal();
        p.predicate = Predicate::TextAppears {
            value: TextValue::Public {
                text: "PRIVATE".into(),
            },
        };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::PrivateValue)
        );
    }
    #[test]
    fn private_input_handle_shape_never_proves_host_registration() {
        let token = format!("[private-input:v1:{}]", "a".repeat(32));
        let mut proposal = proposal();
        proposal.predicate = Predicate::TextAppears {
            value: TextValue::ProtectedReference {
                reference_id: token.clone(),
            },
        };
        let bytes = serde_json::to_vec(&proposal).unwrap();
        assert!(Proposal::parse(&bytes).is_ok());
        assert_eq!(
            proposal.clone().validate(&Witness::current()).err(),
            Some(Rejection::MissingPrivateReference)
        );
        for bad in [
            format!("[private-input:v1:{}]", "A".repeat(32)),
            format!("[private-input:v1:{}]", "a".repeat(31)),
            format!("{token}suffix"),
        ] {
            proposal.predicate = Predicate::TextAppears {
                value: TextValue::ProtectedReference { reference_id: bad },
            };
            assert!(Proposal::parse(&serde_json::to_vec(&proposal).unwrap()).is_err());
        }
    }

    #[test]
    fn private_reference_requires_current_host_registration() {
        let mut p = proposal();
        p.predicate = Predicate::TextAppears {
            value: TextValue::ProtectedReference {
                reference_id: "private-ref".into(),
            },
        };
        let mut host = Witness::current();
        host.private = false;
        assert_eq!(
            p.clone().validate(&host).err(),
            Some(Rejection::MissingPrivateReference)
        );
        host.private = true;
        assert!(
            p.validate(&host)
                .unwrap()
                .bind(&host, || "action".into())
                .unwrap()
                .requires_private_reference
        );
    }
    #[test]
    fn refuses_nonobservable_ambiguous_denied_and_already_satisfied_before_states() {
        for state in [
            BeforeState::AlreadySatisfied,
            BeforeState::Unobservable,
            BeforeState::SubjectUnavailable,
            BeforeState::DestinationDenied,
        ] {
            let mut host = Witness::current();
            host.before = state;
            assert_eq!(
                proposal().validate(&host).err(),
                Some(Rejection::Before(state))
            );
        }
    }
    #[test]
    fn changed_scope_prevents_even_action_id_allocation() {
        for field in 0..7 {
            let mut host = Witness::current();
            let validated = proposal().validate(&host).unwrap();
            match field {
                0 => host.stamp.task_id = "other".into(),
                1 => host.stamp.profile_id = "other".into(),
                2 => host.stamp.tab_id = "other".into(),
                3 => host.stamp.window_id = "other".into(),
                4 => host.stamp.objective_revision += 1,
                5 => host.stamp.before_generation += 1,
                _ => host.stamp.before_fingerprint = "b".repeat(64),
            }
            assert_eq!(
                validated
                    .bind(&host, || panic!("allocator must not run"))
                    .err(),
                Some(Rejection::ContextChanged)
            );
        }
    }
    #[test]
    fn predicate_and_privacy_are_rechecked_before_binding() {
        let mut host = Witness::current();
        let validated = proposal().validate(&host).unwrap();
        host.before = BeforeState::AlreadySatisfied;
        assert_eq!(
            validated
                .bind(&host, || panic!("allocator must not run"))
                .err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
    }
    #[test]
    fn rejects_invalid_native_context_and_allocator_output() {
        let mut host = Witness::current();
        host.stamp.before_fingerprint = "g".repeat(64);
        assert_eq!(
            proposal().validate(&host).err(),
            Some(Rejection::InvalidContext)
        );
        host = Witness::current();
        assert_eq!(
            proposal()
                .validate(&host)
                .unwrap()
                .bind(&host, String::new)
                .err(),
            Some(Rejection::InvalidActionId)
        );
    }
    #[test]
    fn navigation_rejects_nonhttp_credentials_and_private_url() {
        for url in [
            "javascript:alert(1)",
            "file:///tmp/page",
            "https://user:pass@example.test/",
        ] {
            let mut p = proposal();
            p.predicate = Predicate::NavigationMatches { url: url.into() };
            assert!(p.validate(&Witness::current()).is_err());
        }
        let mut p = proposal();
        p.predicate = Predicate::NavigationMatches {
            url: "https://example.test/?q=PRIVATE".into(),
        };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::PrivateValue)
        );
    }
    #[test]
    fn native_resource_requires_closed_bounded_state_and_live_host() {
        let mut p = Proposal {
            schema_version: 1,
            subject: Subject::NativeResource {
                resource_id: "resource".into(),
            },
            predicate: Predicate::NativeState {
                state: NativePredicate::ZoomEquals { factor: 1.25 },
            },
        };
        assert!(p.clone().validate(&Witness::current()).is_ok());
        p.predicate = Predicate::NativeState {
            state: NativePredicate::ZoomEquals { factor: f64::NAN },
        };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::Bounds)
        );
    }
    #[test]
    fn empty_control_value_is_a_literal_but_empty_document_appearance_is_not() {
        let control = Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Value,
                value: ControlValue::Text {
                    value: TextValue::Public {
                        text: String::new(),
                    },
                },
            },
        };
        assert!(control.validate(&Witness::current()).is_ok());
        let mut document = proposal();
        document.predicate = Predicate::TextAppears {
            value: TextValue::Public {
                text: String::new(),
            },
        };
        assert_eq!(
            document.validate(&Witness::current()).err(),
            Some(Rejection::Bounds)
        );
    }
    #[test]
    fn bounded_multiline_value_is_data_without_allowing_nul() {
        let mut p = Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Value,
                value: ControlValue::Text {
                    value: TextValue::Public {
                        text: "Line one\nLine two\t".into(),
                    },
                },
            },
        };
        assert!(p.clone().validate(&Witness::current()).is_ok());
        p.predicate = Predicate::ControlPropertyEquals {
            property: ControlProperty::Value,
            value: ControlValue::Text {
                value: TextValue::Public {
                    text: "Bad\0value".into(),
                },
            },
        };
        assert_eq!(
            p.validate(&Witness::current()).err(),
            Some(Rejection::Bounds)
        );
    }
    #[test]
    fn positional_array_is_not_a_closed_proposal_object() {
        let raw = raw();
        let array = serde_json::json!([1, raw["subject"], raw["predicate"]]);
        assert_eq!(
            Proposal::parse(&serde_json::to_vec(&array).unwrap()).unwrap_err(),
            Rejection::Schema
        );
    }
    #[test]
    fn cloneable_wire_receipt_preserves_binding_without_cloning_native_authority() {
        let host = Witness::current();
        let bound = proposal()
            .validate(&host)
            .unwrap()
            .bind(&host, || "native-action".into())
            .unwrap();
        let mut receipt = bound.receipt();
        let expected: Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/typed_effect_receipt.v1.json"
        ))
        .unwrap();
        assert_eq!(serde_json::to_value(receipt.clone()).unwrap(), expected);
        receipt.context.tab_id = "other".into();
        assert_eq!(bound.context.tab_id, "tab");
        assert!(serde_json::from_value::<Proposal>(expected).is_err());
    }
}
