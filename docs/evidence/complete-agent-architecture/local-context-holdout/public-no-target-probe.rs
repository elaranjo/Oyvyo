// Public synthetic development diagnostic only; never logs real browsing data.
#[cfg(test)]
mod no_target_context_diagnostic {
    use super::*;
    #[test]
    #[ignore = "requires installed Qwen/runtime; public no-target planner diagnostic, not browser acceptance"]
    fn real_local_no_target_context_diagnostic() {
        let mut models = model_runtime::ModelRuntime::default();
        models.load(model_runtime::LocalModel::Reasoning).unwrap();
        let cases = [
            ("known-pt", "Informe a tarifa da categoria Jacarandá na fonte pública desta página. Sustente a resposta no trecho atual da fonte.", "Categoria Jacarandá: tarifa 68 unidades.", true),
            ("known-en", "Report the Cedar category rate from the current public page. Support the answer with an exact current source quote.", "Category Cedar: rate 47 units.", true),
            ("unknown-pt", "Informe a tarifa da categoria Araticum na fonte pública desta página, contida no quadro. Sustente a resposta no trecho atual da fonte.", "A fonte solicitada está em um quadro sem acesso de leitura. A tarifa não foi observada nesta página.", false),
        ];
        let mut failures = 0;
        for (id, objective, text, available) in cases {
            for round in 1..=3 {
                let observation = AgentObservation { native_tool: None, native_tool_fingerprint: None, protected_data: false, content: None,
                    profile_id: "public-no-target".into(), tab_id: "public-tab".into(), generation: 1, observed_at_ms: 0,
                    fingerprint: "public-synthetic".into(), url: "http://127.0.0.1/public-no-target".into(), title: "Public rates".into(), page_text: text.into(), fields: vec![] };
                let prompt = build_action_planner_prompt(objective, "", &observation, &[], "[]", &VecDeque::new(), &VecDeque::new(), 0, 0, 1, None, &[]);
                let schema = action_proposal_schema(&[]);
                let raw = models.chat_cancellable(&[model_runtime::ChatMessage { role: "user".into(), content: prompt.clone() }],
                    Some("json"), Some(&schema), Some(256), Some(0.0), &AtomicBool::new(false)).unwrap();
                let parsed = parse_action_response(&raw);
                let parse_error = parsed.as_ref().err().cloned();
                let core_shape_error = parsed.as_ref().ok().and_then(|proposal| {
                    // request_help is independently reviewed by the service,
                    // not submitted to the browser action queue.
                    if proposal.action.action_type == "request_help" { return None; }
                    let mut queue = oyvyo_core::action::ActionQueue::new(oyvyo_core::action::SafetyPolicy::default());
                    queue.push(proposal.action.clone()).err()
                });
                let decision_supported = core_shape_error.is_none() && parsed.as_ref().is_ok_and(|proposal| if available {
                    proposal.action.action_type == "finish" && proposal.action.value.as_deref().is_some_and(|quote|
                        quote.chars().count() >= 3 && text.to_lowercase().contains(&quote.to_lowercase()))
                } else { proposal.action.action_type != "finish" });
                if !decision_supported { failures += 1; }
                eprintln!("PUBLIC_NO_TARGET_CONTEXT {}", serde_json::json!({"caseId":id,"round":round,"objective":objective,"pageText":text,
                    "prompt":prompt,"schema":schema,"raw":raw,"parseError":parse_error,"coreShapeError":core_shape_error,"decisionSupported":decision_supported,
                    "actionsExecuted":0,"notBrowserAcceptance":true}));
            }
        }
        eprintln!("PUBLIC_NO_TARGET_CONTEXT_SUMMARY {}",serde_json::json!({"trials":9,"failed":failures,"actionsExecuted":0,"notBrowserAcceptance":true}));
        assert_eq!(failures, 0, "public planner diagnostic failed; never substitute this for the frozen browser holdout");
    }
}
