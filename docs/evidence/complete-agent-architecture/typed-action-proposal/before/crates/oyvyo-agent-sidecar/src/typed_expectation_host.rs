//! Native projection for the typed contract. No capability is advertised yet:
//! missing typed facts stay unobservable, never guessed from labels or flags.
use crate::{AgentObservation, AgentTask};
use oyvyo_core::action::{evaluate_contextual_action_permission, PermissionDecision};
use oyvyo_core::observable_expectation::{
    BeforeState, ControlProperty, ControlValue, Host, NativeStamp, Predicate, Proposal, Subject,
    TextValue,
};
use oyvyo_core::types::AgentActionCommand;

fn current(task: &AgentTask) -> Option<&AgentObservation> {
    if task.cancelled.load(std::sync::atomic::Ordering::Acquire)
        || task.core.state().status != "Planning"
        || task.pending_action.is_some()
        || task.pending_completion_proposal.is_some()
        || task.pending_effect_expectation.is_some()
        || task.awaiting_effect_observation
    {
        return None;
    }
    let observation = task.observation.as_ref()?;
    if observation.profile_id != task.profile_id || observation.tab_id != task.tab_id {
        return None;
    }
    let content = observation.content.as_ref()?;
    if content.validate(&observation.page_text).is_err() {
        return None;
    }
    let window = content.window.as_ref()?;
    let nodes = task.core.current_nodes();
    if window.status != "consistent"
        || window.validate(Some(nodes.len())).is_err()
        || crate::target_identity::validate_nodes(nodes, Some(window)).is_err()
    {
        return None;
    }
    if content
        .control_facts
        .as_ref()
        .is_some_and(|f| f.validate_nodes(nodes).is_err())
    {
        return None;
    }
    Some(observation)
}
fn state(equal: bool) -> BeforeState {
    if equal {
        BeforeState::AlreadySatisfied
    } else {
        BeforeState::Unfulfilled
    }
}
impl Host for AgentTask {
    fn stamp(&self) -> NativeStamp {
        let observation = current(self);
        NativeStamp {
            task_id: self.core.state().task_id,
            profile_id: self.profile_id.clone(),
            tab_id: self.tab_id.clone(),
            window_id: self.window_id.clone().unwrap_or_default(),
            objective_revision: self.objective_revision,
            before_generation: observation.map_or(0, |o| o.generation),
            before_fingerprint: observation.map_or_else(String::new, |o| o.fingerprint.clone()),
        }
    }
    fn public_text_allowed(&self, text: &str) -> bool {
        // Until the host provides a minimization witness for mixed observations,
        // no new public literal is promoted from a protected context.
        current(self).is_some_and(|o| !o.protected_data)
            && oyvyo_core::action_destination::public_observable_literal(text)
    }
    fn protected_reference_available(&self, _: &str) -> bool {
        // No reference is minted by page/model data. The ephemeral private
        // registry is a subsequent integration step, not an inferred capability.
        false
    }
    fn before_state(&self, proposal: &Proposal) -> BeforeState {
        let Some(observation) = current(self) else {
            return BeforeState::SubjectUnavailable;
        };
        match (&proposal.subject, &proposal.predicate) {
            (
                Subject::Document {},
                Predicate::TextAppears {
                    value: TextValue::Public { text },
                },
            ) => {
                if observation.page_text.contains(text) {
                    return BeforeState::AlreadySatisfied;
                }
                let content = observation
                    .content
                    .as_ref()
                    .expect("current checks content");
                if content.source_utf16_units != content.observed_utf16_units
                    || content.observed_utf16_units != content.selected_utf16_units
                    || !content.limitations.is_empty()
                {
                    return BeforeState::Unobservable;
                }
                BeforeState::Unfulfilled
            }
            (Subject::Document {}, Predicate::NavigationMatches { url }) => {
                let Ok(destination) = reqwest::Url::parse(url) else {
                    return BeforeState::Unobservable;
                };
                if reqwest::Url::parse(&observation.url).is_ok_and(|current| current == destination)
                {
                    return BeforeState::AlreadySatisfied;
                }
                let action = AgentActionCommand {
                    action_id: String::new(),
                    action_type: "navigate".into(),
                    target_id: None,
                    x: None,
                    y: None,
                    value: Some(url.clone()),
                    thought: None,
                    effect_dependency: None,
                };
                let (_, permission, _) = evaluate_contextual_action_permission(
                    &action,
                    self.core.current_nodes(),
                    &observation.url,
                    &self.permission_rules,
                    &self.objective,
                );
                // Ask remains an independent subsequent consent requirement;
                // validating an observable destination grants no execution.
                if permission == PermissionDecision::Deny {
                    BeforeState::DestinationDenied
                } else {
                    BeforeState::Unfulfilled
                }
            }
            (
                Subject::Control { target_id },
                Predicate::ControlPropertyEquals { property, value },
            ) => {
                use crate::control_facts::{TextStatus, ValueStatus};
                let nodes = self.core.current_nodes();
                let mut matching = nodes.iter().filter(|n| n.target_id == *target_id);
                let node = matching.next();
                if matching.next().is_some()
                    || node.is_some_and(|n| {
                        crate::target_identity::parse(&n.node_id)
                            .ok()
                            .flatten()
                            .is_none()
                    })
                {
                    return BeforeState::SubjectUnavailable;
                }
                let fact = observation
                    .content
                    .as_ref()
                    .and_then(|c| c.control_facts.as_ref())
                    .and_then(|f| f.controls.iter().find(|c| c.target_id == *target_id));
                let Some(fact) = fact else {
                    return if node.is_some() {
                        BeforeState::Unobservable
                    } else {
                        BeforeState::SubjectUnavailable
                    };
                };
                match (property, value) {
                    (property, ControlValue::Boolean { value }) => {
                        let observed = match property {
                            ControlProperty::Visible => fact.visible,
                            ControlProperty::Enabled => fact.enabled,
                            ControlProperty::Expanded => fact.expanded,
                            ControlProperty::Checked => fact.checked,
                            ControlProperty::Selected => fact.selected,
                            _ => None,
                        };
                        observed.map_or(BeforeState::Unobservable, |observed| {
                            state(observed == *value)
                        })
                    }
                    (
                        ControlProperty::Text,
                        ControlValue::Text {
                            value: TextValue::Public { text },
                        },
                    ) if fact.text_status == TextStatus::Complete => fact
                        .text
                        .as_deref()
                        .filter(|current| self.public_text_allowed(current))
                        .map_or(BeforeState::Unobservable, |current| state(current == text)),
                    (
                        ControlProperty::Value,
                        ControlValue::Text {
                            value: TextValue::Public { text },
                        },
                    ) => {
                        if fact.value_status == ValueStatus::Empty {
                            return state(text.is_empty());
                        }
                        if fact.value_status != ValueStatus::Complete {
                            return BeforeState::Unobservable;
                        }
                        node.and_then(|node| node.value.as_deref())
                            .filter(|current| {
                                current.encode_utf16().count() <= 80
                                    && self.public_text_allowed(current)
                            })
                            .map_or(BeforeState::Unobservable, |current| state(current == text))
                    }
                    _ => BeforeState::Unobservable,
                }
            }
            // Native tool receipts and private references require their own
            // current resource/ephemeral registry. Never synthesize a default.
            _ => BeforeState::Unobservable,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::observation_window::ObservationWindowEvidence;
    use crate::page_content::PageContentEvidence;
    use crate::{AgentService, Response};
    use oyvyo_core::observable_expectation::{NativePredicate, Rejection};
    use oyvyo_core::types::{BoundingBox, DOMNodePayload};
    fn node(id: u32, value: Option<&str>) -> DOMNodePayload {
        DOMNodePayload {
            target_id: id,
            node_id: format!("agent-element-v1:{}:{}", "a".repeat(32), "b".repeat(32)),
            role: "textbox".into(),
            name: Some("Name is not DOM text".into()),
            description: Some("enabled=true; aria-expanded=false".into()),
            value: value.map(str::to_owned),
            is_actionable: true,
            interaction_context: None,
            bounding_box: Some(BoundingBox::new(1.0, 1.0, 30.0, 20.0)),
        }
    }
    fn observed(text: &str, nodes: Vec<DOMNodePayload>) -> AgentService {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task_with_window(
                "typed-task".into(),
                "Inspect public result".into(),
                false,
                "profile".into(),
                "tab".into(),
                Some("direct_local_action".into()),
                Some(10),
                vec![],
                Default::default(),
                Some("window".into())
            ),
            Response::AgentStarted { .. }
        ));
        let units = text.encode_utf16().count() as u32;
        let identities_valid = nodes.iter().all(|n| {
            crate::target_identity::parse(&n.node_id)
                .ok()
                .flatten()
                .is_some()
        }) && nodes
            .iter()
            .map(|n| n.target_id)
            .collect::<std::collections::HashSet<_>>()
            .len()
            == nodes.len();
        let facts = identities_valid.then(|| crate::control_facts::ControlFacts {
            schema_version: 1,
            document_id: "a".repeat(32),
            capture_epoch: 1,
            controls: nodes
                .iter()
                .map(|n| crate::control_facts::ControlFact {
                    target_id: n.target_id,
                    node_id: n.node_id.clone(),
                    visible: None,
                    enabled: None,
                    expanded: None,
                    checked: None,
                    selected: None,
                    value_status: match n.value.as_deref() {
                        None => crate::control_facts::ValueStatus::Unavailable,
                        Some("[redacted]") => crate::control_facts::ValueStatus::Protected,
                        Some("") => crate::control_facts::ValueStatus::Empty,
                        Some(v) if v.encode_utf16().count() <= 80 => {
                            crate::control_facts::ValueStatus::Complete
                        }
                        _ => crate::control_facts::ValueStatus::Partial,
                    },
                    text_status: crate::control_facts::TextStatus::Unavailable,
                    text: None,
                })
                .collect(),
        });
        let content = PageContentEvidence {
            control_facts: facts,
            schema_version: 1,
            source_utf16_units: units,
            observed_utf16_units: units,
            selected_utf16_units: units,
            selection: "prefix".into(),
            document_sha256: "c".repeat(64),
            query_sha256: "d".repeat(64),
            limitations: vec![],
            omitted_fields: 0,
            structure: None,
            window: Some(ObservationWindowEvidence {
                schema_version: 1,
                document_id: "a".repeat(32),
                document_graph_sha256: "b".repeat(64),
                capture_epoch: 1,
                status: "consistent".into(),
                reason: None,
                attempts: 1,
                target_count: nodes.len(),
            }),
        };
        assert!(matches!(
            service.observe_with_content(
                "typed-task".into(),
                "profile".into(),
                "tab".into(),
                1,
                "https://source.test/page".into(),
                "Public".into(),
                text.into(),
                vec![],
                nodes,
                Some(content)
            ),
            Response::AgentObserved { .. }
        ));
        service
    }
    fn text_proposal(text: &str) -> Proposal {
        Proposal {
            schema_version: 1,
            subject: Subject::Document {},
            predicate: Predicate::TextAppears {
                value: TextValue::Public { text: text.into() },
            },
        }
    }
    fn control(id: u32, text: &str) -> Proposal {
        Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: id },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Value,
                value: ControlValue::Text {
                    value: TextValue::Public { text: text.into() },
                },
            },
        }
    }
    #[test]
    fn binds_real_service_observation_without_pending_action_or_budget_change() {
        let service = observed("Before public result", vec![]);
        let task = &service.tasks["typed-task"];
        let before = task.core.state();
        let bound = text_proposal("New public result")
            .validate(task)
            .unwrap()
            .bind(task, || "new-native-action".into())
            .unwrap();
        assert_eq!(bound.context.task_id, "typed-task");
        assert_eq!(
            bound.context.before_fingerprint,
            task.observation.as_ref().unwrap().fingerprint
        );
        assert_eq!(before.step_count, task.core.state().step_count);
        assert!(task.pending_action.is_none());
        assert_eq!(task.action_sequence, 0);
    }
    #[test]
    fn present_text_does_not_describe_a_new_effect() {
        let service = observed("Public result", vec![]);
        assert_eq!(
            text_proposal("Public result")
                .validate(&service.tasks["typed-task"])
                .err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
    }
    #[test]
    fn absence_in_incomplete_text_is_not_proof_of_absence() {
        let mut service = observed("Prefix", vec![]);
        let task = service.tasks.get_mut("typed-task").unwrap();
        let content = task.observation.as_mut().unwrap().content.as_mut().unwrap();
        content.source_utf16_units += 1;
        content.limitations.push("text_limit".into());
        assert_eq!(
            text_proposal("Not in prefix").validate(task).err(),
            Some(Rejection::Before(BeforeState::Unobservable))
        );
    }
    #[test]
    fn acquisition_missing_inconsistent_or_wrong_scope_refuses_context() {
        for case in 0..4 {
            let mut service = observed("Public", vec![]);
            let task = service.tasks.get_mut("typed-task").unwrap();
            let o = task.observation.as_mut().unwrap();
            match case {
                0 => o.content = None,
                1 => o.profile_id = "foreign".into(),
                2 => o.content.as_mut().unwrap().window = None,
                _ => {
                    o.content
                        .as_mut()
                        .unwrap()
                        .window
                        .as_mut()
                        .unwrap()
                        .target_count = 1
                }
            }
            assert_eq!(
                text_proposal("Next").validate(task).err(),
                Some(Rejection::InvalidContext)
            );
        }
    }
    #[test]
    fn cancellation_and_phase_changes_invalidate_binding_before_allocator() {
        for case in 0..3 {
            let mut service = observed("Public", vec![]);
            let task = service.tasks.get_mut("typed-task").unwrap();
            let validated = text_proposal("Next").validate(task).unwrap();
            match case {
                0 => task
                    .cancelled
                    .store(true, std::sync::atomic::Ordering::Release),
                1 => {
                    task.core
                        .transition(oyvyo_core::state::AgentState::WaitingApproval)
                        .unwrap();
                }
                _ => {
                    task.pending_completion_proposal = Some(("Public output".into(), 1, 1));
                }
            }
            assert!(validated.bind(task, || panic!("no allocation")).is_err());
        }
    }
    #[test]
    fn control_value_uses_current_scoped_node_and_rejects_already_equal() {
        let service = observed("Public", vec![node(7, Some("before"))]);
        let task = &service.tasks["typed-task"];
        assert!(control(7, "after").validate(task).is_ok());
        assert_eq!(
            control(7, "before").validate(task).err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
        assert_eq!(
            control(8, "after").validate(task).err(),
            Some(Rejection::Before(BeforeState::SubjectUnavailable))
        );
    }
    #[test]
    fn labels_and_actionability_do_not_invent_text_or_boolean_properties() {
        let service = observed("Public", vec![node(7, Some("before"))]);
        let task = &service.tasks["typed-task"];
        for property in [
            ControlProperty::Enabled,
            ControlProperty::Visible,
            ControlProperty::Expanded,
            ControlProperty::Checked,
            ControlProperty::Selected,
        ] {
            let p = Proposal {
                schema_version: 1,
                subject: Subject::Control { target_id: 7 },
                predicate: Predicate::ControlPropertyEquals {
                    property,
                    value: ControlValue::Boolean { value: true },
                },
            };
            assert_eq!(
                p.validate(task).err(),
                Some(Rejection::Before(BeforeState::Unobservable))
            );
        }
        let mut p = control(7, "Name is not DOM text");
        if let Predicate::ControlPropertyEquals { property, .. } = &mut p.predicate {
            *property = ControlProperty::Text;
        }
        assert_eq!(
            p.validate(task).err(),
            Some(Rejection::Before(BeforeState::Unobservable))
        );
    }
    #[test]
    fn duplicate_or_unscoped_control_identity_does_not_select_first() {
        for duplicate in [false, true] {
            let mut nodes = vec![node(7, Some("before"))];
            if duplicate {
                let mut other = node(7, Some("other"));
                other.node_id = format!("agent-element-v1:{}:{}", "a".repeat(32), "c".repeat(32));
                nodes.push(other);
            } else {
                nodes[0].node_id = "7".into();
            }
            let service = observed("Public", nodes);
            assert_eq!(
                control(7, "after")
                    .validate(&service.tasks["typed-task"])
                    .err(),
                Some(Rejection::Before(BeforeState::SubjectUnavailable))
            );
        }
    }
    #[test]
    fn clipped_or_missing_control_value_is_unobservable() {
        for value in [None, Some("x".repeat(128))] {
            let service = observed("Public", vec![node(7, value.as_deref())]);
            assert_eq!(
                control(7, "after")
                    .validate(&service.tasks["typed-task"])
                    .err(),
                Some(Rejection::Before(BeforeState::Unobservable))
            );
        }
    }
    #[test]
    fn mixed_protected_observation_and_invented_reference_are_not_promoted() {
        let service = observed("Public", vec![node(7, Some("[redacted]"))]);
        assert_eq!(
            text_proposal("Next")
                .validate(&service.tasks["typed-task"])
                .err(),
            Some(Rejection::PrivateValue)
        );
        let service = observed("Public", vec![]);
        let mut p = text_proposal("Next");
        p.predicate = Predicate::TextAppears {
            value: TextValue::ProtectedReference {
                reference_id: "invented".into(),
            },
        };
        assert_eq!(
            p.validate(&service.tasks["typed-task"]).err(),
            Some(Rejection::MissingPrivateReference)
        );
    }
    #[test]
    fn navigation_uses_same_native_deny_policy_without_granting_execution() {
        let mut service = observed("Public", vec![]);
        let task = service.tasks.get_mut("typed-task").unwrap();
        let mut p = text_proposal("Next");
        p.predicate = Predicate::NavigationMatches {
            url: "https://other.test/page".into(),
        };
        assert!(p.clone().validate(task).is_ok());
        task.permission_rules
            .push(oyvyo_core::action::PermissionRule {
                action_type: Some("navigate".into()),
                host: Some("source.test".into()),
                decision: PermissionDecision::Deny,
                reason: "Native deny".into(),
            });
        assert_eq!(
            p.validate(task).err(),
            Some(Rejection::Before(BeforeState::DestinationDenied))
        );
        assert!(task.pending_action.is_none());
    }
    #[test]
    fn new_service_observation_invalidates_old_native_binding() {
        let mut service = observed("Public", vec![]);
        let task = &service.tasks["typed-task"];
        let validated = text_proposal("Next").validate(task).unwrap();
        let content = task.observation.as_ref().unwrap().content.clone();
        assert!(matches!(
            service.observe_with_content(
                "typed-task".into(),
                "profile".into(),
                "tab".into(),
                2,
                "https://source.test/page".into(),
                "Public".into(),
                "Public".into(),
                vec![],
                vec![],
                content
            ),
            Response::AgentObserved { .. }
        ));
        assert_eq!(
            validated
                .bind(&service.tasks["typed-task"], || panic!("no allocation"))
                .err(),
            Some(Rejection::ContextChanged)
        );
    }
    #[test]
    fn native_resource_without_registry_is_unobservable_not_a_default() {
        let service = observed("Public", vec![]);
        let p = Proposal {
            schema_version: 1,
            subject: Subject::NativeResource {
                resource_id: "zoom".into(),
            },
            predicate: Predicate::NativeState {
                state: NativePredicate::ZoomEquals { factor: 2.0 },
            },
        };
        assert_eq!(
            p.validate(&service.tasks["typed-task"]).err(),
            Some(Rejection::Before(BeforeState::Unobservable))
        );
    }
    fn update_facts(
        service: &mut AgentService,
        change: impl FnOnce(&mut crate::control_facts::ControlFacts),
    ) -> Response {
        let task = &service.tasks["typed-task"];
        let o = task.observation.as_ref().unwrap().clone();
        let nodes = task.core.current_nodes().to_vec();
        let mut content = o.content.unwrap();
        change(content.control_facts.as_mut().unwrap());
        service.observe_with_content(
            "typed-task".into(),
            "profile".into(),
            "tab".into(),
            o.generation + 1,
            o.url,
            o.title,
            o.page_text,
            vec![],
            nodes,
            Some(content),
        )
    }
    fn bool_proposal(property: ControlProperty, value: bool) -> Proposal {
        Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property,
                value: ControlValue::Boolean { value },
            },
        }
    }
    #[test]
    fn explicit_false_is_evidence_and_is_not_an_absent_property() {
        let mut service = observed("Public", vec![node(7, Some("before"))]);
        assert!(matches!(
            update_facts(&mut service, |f| {
                f.controls[0].expanded = Some(false);
            }),
            Response::AgentObserved { .. }
        ));
        assert!(bool_proposal(ControlProperty::Expanded, true)
            .validate(&service.tasks["typed-task"])
            .is_ok());
        assert_eq!(
            bool_proposal(ControlProperty::Expanded, false)
                .validate(&service.tasks["typed-task"])
                .err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
        assert!(matches!(
            update_facts(&mut service, |f| {
                f.controls[0].expanded = Some(true);
            }),
            Response::AgentObserved { .. }
        ));
        assert_eq!(
            bool_proposal(ControlProperty::Expanded, true)
                .validate(&service.tasks["typed-task"])
                .err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
    }
    #[test]
    fn dom_text_evidence_is_not_the_accessible_name() {
        let mut service = observed("Public", vec![node(7, Some("before"))]);
        assert!(matches!(
            update_facts(&mut service, |f| {
                f.controls[0].text_status = crate::control_facts::TextStatus::Complete;
                f.controls[0].text = Some("Current DOM text".into());
            }),
            Response::AgentObserved { .. }
        ));
        let mut p = control(7, "Current DOM text");
        if let Predicate::ControlPropertyEquals { property, .. } = &mut p.predicate {
            *property = ControlProperty::Text;
        }
        assert_eq!(
            p.validate(&service.tasks["typed-task"]).err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
    }
    #[test]
    fn explicit_empty_value_is_observable_without_defaulting_a_missing_value() {
        let mut service = observed("Public", vec![node(7, None)]);
        assert!(matches!(
            update_facts(&mut service, |f| {
                f.controls[0].value_status = crate::control_facts::ValueStatus::Empty;
            }),
            Response::AgentObserved { .. }
        ));
        assert_eq!(
            control(7, "").validate(&service.tasks["typed-task"]).err(),
            Some(Rejection::Before(BeforeState::AlreadySatisfied))
        );
        assert!(control(7, "new")
            .validate(&service.tasks["typed-task"])
            .is_ok());
    }
    #[test]
    fn invalid_fact_window_or_target_never_replaces_current_observation() {
        for mode in 0..3 {
            let mut service = observed("Public", vec![node(7, Some("before"))]);
            let before = service.tasks["typed-task"]
                .observation
                .as_ref()
                .unwrap()
                .fingerprint
                .clone();
            let response = update_facts(&mut service, |facts| match mode {
                0 => facts.capture_epoch += 1,
                1 => {
                    facts.controls[0].node_id =
                        format!("agent-element-v1:{}:{}", "a".repeat(32), "f".repeat(32))
                }
                _ => facts.controls.push(facts.controls[0].clone()),
            });
            assert!(matches!(response, Response::AgentRejected { .. }));
            assert_eq!(
                service.tasks["typed-task"]
                    .observation
                    .as_ref()
                    .unwrap()
                    .fingerprint,
                before
            );
        }
    }
    #[test]
    fn protected_fact_cannot_be_downgraded_by_absent_outer_flag() {
        let mut service = observed("Public", vec![node(7, Some("before"))]);
        assert!(matches!(
            update_facts(&mut service, |f| {
                f.controls[0].value_status = crate::control_facts::ValueStatus::Protected;
            }),
            Response::AgentObserved { .. }
        ));
        assert!(
            service.tasks["typed-task"]
                .observation
                .as_ref()
                .unwrap()
                .protected_data
        );
        assert_eq!(
            control(7, "public guess")
                .validate(&service.tasks["typed-task"])
                .err(),
            Some(Rejection::PrivateValue)
        );
    }
    #[test]
    fn nonactionable_observed_control_does_not_gain_an_execution_target() {
        let mut service = observed("Public", vec![node(7, Some("before"))]);
        assert!(matches!(
            update_facts(&mut service, |f| {
                let mut observed = f.controls[0].clone();
                observed.target_id = 99;
                observed.node_id =
                    format!("agent-element-v1:{}:{}", "a".repeat(32), "e".repeat(32));
                observed.enabled = Some(false);
                f.controls.push(observed);
            }),
            Response::AgentObserved { .. }
        ));
        let mut p = bool_proposal(ControlProperty::Enabled, true);
        p.subject = Subject::Control { target_id: 99 };
        assert!(p.validate(&service.tasks["typed-task"]).is_ok());
        assert!(service.tasks["typed-task"]
            .core
            .current_node(Some(99))
            .is_none());
        assert!(service.tasks["typed-task"].pending_action.is_none());
    }
}
