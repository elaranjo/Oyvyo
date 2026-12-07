//! In-process native JSON protocol proof. Only credentials and the final
//! fixed-provider network destination are replaced by thread-scoped fixtures.
use super::*;
use base64::Engine;
use std::{
    io::Read,
    net::{TcpListener, TcpStream},
    thread,
    time::{Duration, Instant},
};

#[derive(Default)]
struct State {
    mode: &'static str,
    attempts: usize,
    probes: usize,
    frames: usize,
    captured: Vec<serde_json::Value>,
    cancel: Option<Arc<dyn Fn() + Send + Sync>>,
}
struct Server {
    endpoint: String,
    state: Arc<Mutex<State>>,
    stop: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Server {
    fn new(provider: &'static str) -> Self {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let state = Arc::new(Mutex::new(State {
            mode: "success",
            ..State::default()
        }));
        let stop = Arc::new(AtomicBool::new(false));
        let (data, stopped) = (Arc::clone(&state), Arc::clone(&stop));
        let worker = thread::spawn(move || {
            let end = Instant::now() + Duration::from_secs(15);
            while !stopped.load(Ordering::Relaxed) && Instant::now() < end {
                let mut stream = match listener.accept() {
                    Ok((s, _)) => s,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(2));
                        continue;
                    }
                    Err(e) => panic!("fixture accept failed: {e}"),
                };
                let (headers, body) = read(&mut stream);
                let (prompt, images) = payload(provider, &headers, &body);
                let probe = prompt.contains("This is a synthetic capability test");
                let (mode, attempt, cancel) = {
                    let mut s = data.lock().unwrap();
                    assert!(s.captured.len() < 32);
                    s.captured.push(body);
                    if probe {
                        s.probes += 1;
                    } else {
                        s.frames += 1;
                        s.attempts += 1;
                    }
                    (s.mode, s.attempts, s.cancel.clone())
                };
                let text = if probe {
                    assert_eq!(images.len(), 2);
                    assert!(!prompt.contains("PUBLIC_FIXED_ASSESSMENT"));
                    let before = model_capabilities::tests::synthetic_colors(&images[0]);
                    let after = model_capabilities::tests::synthetic_colors(&images[1]);
                    let nonce = prompt
                        .split("Echo nonce '")
                        .nth(1)
                        .unwrap()
                        .split('\'')
                        .next()
                        .unwrap();
                    if mode == "incompatible" {
                        "[0.5,0.5]".into()
                    } else {
                        serde_json::json!({"before_left":before[0],"after_left":after[0],"after_blue_count":after.iter().filter(|c|**c=="blue").count(),"changed":before!=after,"nonce":nonce}).to_string()
                    }
                } else {
                    assert!(prompt.contains("PUBLIC_FIXED_ASSESSMENT"));
                    assert!(prompt.contains("objective=check public report; expectation=report visible; history=prior uncertain; generation=2; revision=1"));
                    assert_eq!(images.len(), 2);
                    assert_ne!(images[0], images[1]);
                    if mode == "cancel" {
                        cancel.expect("registered request cancellation")();
                        thread::sleep(Duration::from_millis(40));
                        continue;
                    }
                    if mode == "partial" {
                        "{\"effect\":".into()
                    } else {
                        "{\"effect\":\"uncertain\",\"impact\":\"uncertain\",\"evidence\":[\"visual_after\"],\"uncertainty\":\"Fixture only\"}".into()
                    }
                };
                if probe && mode == "short-budget" {
                    thread::sleep(Duration::from_millis(20));
                }
                let response = match provider {
                    "anthropic" => serde_json::json!({"content":[{"type":"text","text":text}]}),
                    "gemini" => {
                        serde_json::json!({"candidates":[{"content":{"parts":[{"text":text}]}}]})
                    }
                    _ => unreachable!(),
                };
                let status = if probe && mode == "cold-auth" {
                    401
                } else if !probe && mode == "retry" && attempt == 1 {
                    503
                } else if !probe && mode == "auth" {
                    401
                } else if !probe && mode == "capacity" {
                    404
                } else {
                    200
                };
                let bytes = if !probe && mode == "invalid-json" {
                    b"not JSON".to_vec()
                } else {
                    response.to_string().into_bytes()
                };
                write!(stream,"HTTP/1.1 {status} Fixture\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",bytes.len()).unwrap();
                let _ = stream.write_all(&bytes);
            }
        });
        Self {
            endpoint,
            state,
            stop,
            worker: Some(worker),
        }
    }
    fn mode(&self, mode: &'static str) {
        let mut s = self.state.lock().unwrap();
        s.mode = mode;
        s.attempts = 0;
        s.cancel = None;
    }
    fn count(&self) -> usize {
        self.state.lock().unwrap().captured.len()
    }
    fn finish(mut self) -> Arc<Mutex<State>> {
        self.stop.store(true, Ordering::Relaxed);
        self.worker.take().unwrap().join().unwrap();
        Arc::clone(&self.state)
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

pub(super) fn read(stream: &mut TcpStream) -> (String, serde_json::Value) {
    stream.set_nonblocking(false).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(2)))
        .unwrap();
    stream
        .set_write_timeout(Some(Duration::from_secs(2)))
        .unwrap();
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 4096];
    let boundary = loop {
        let n = stream.read(&mut chunk).unwrap();
        assert!(n > 0);
        bytes.extend_from_slice(&chunk[..n]);
        assert!(bytes.len() < 256 * 1024);
        if let Some(i) = bytes.windows(4).position(|v| v == b"\r\n\r\n") {
            break i + 4;
        }
    };
    let headers = String::from_utf8(bytes[..boundary].to_vec()).unwrap();
    let size = headers
        .lines()
        .find_map(|line| {
            line.to_ascii_lowercase()
                .strip_prefix("content-length: ")
                .map(str::to_string)
        })
        .unwrap()
        .parse::<usize>()
        .unwrap();
    assert!(size < 256 * 1024);
    while bytes.len() < boundary + size {
        let n = stream.read(&mut chunk).unwrap();
        assert!(n > 0);
        bytes.extend_from_slice(&chunk[..n]);
    }
    (
        headers,
        serde_json::from_slice(&bytes[boundary..boundary + size]).unwrap(),
    )
}
fn header(headers: &str, key: &str) -> String {
    headers
        .lines()
        .find_map(|line| {
            line.split_once(':')
                .filter(|(name, _)| name.eq_ignore_ascii_case(key))
                .map(|(_, value)| value.trim().to_string())
        })
        .unwrap()
}
fn payload(provider: &str, headers: &str, body: &serde_json::Value) -> (String, Vec<String>) {
    if provider == "anthropic" {
        assert!(headers.starts_with("POST /v1/messages "));
        assert_eq!(header(headers, "x-api-key"), visual_wire_fixture::KEY);
        assert_eq!(header(headers, "anthropic-version"), "2023-06-01");
        assert!(body["system"]
            .as_str()
            .unwrap()
            .contains(reasoning_authority::AUTHORITY_POLICY));
        let blocks = body["messages"].as_array().unwrap().last().unwrap()["content"]
            .as_array()
            .unwrap();
        (
            blocks
                .iter()
                .filter_map(|v| v["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n"),
            blocks
                .iter()
                .filter_map(|v| v["source"]["data"].as_str().map(str::to_string))
                .collect(),
        )
    } else {
        assert!(headers.starts_with("POST /v1beta/models/"));
        assert!(!headers.lines().next().unwrap().contains("key="));
        assert_eq!(header(headers, "x-goog-api-key"), visual_wire_fixture::KEY);
        assert_eq!(
            body["systemInstruction"]["parts"][0]["text"],
            reasoning_authority::AUTHORITY_POLICY
        );
        let blocks = body["contents"].as_array().unwrap().last().unwrap()["parts"]
            .as_array()
            .unwrap();
        (
            blocks
                .iter()
                .filter_map(|v| v["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n"),
            blocks
                .iter()
                .filter_map(|v| v["inlineData"]["data"].as_str().map(str::to_string))
                .collect(),
        )
    }
}
fn rpc(
    service: &mut AgentService,
    seq: &mut u64,
    id: &str,
    kind: &str,
    payload: serde_json::Value,
) -> Response {
    let request: RequestEnvelope = serde_json::from_value(
        serde_json::json!({"protocol_version":2,"request_id":id,"type":kind,"payload":payload}),
    )
    .unwrap();
    validate_request(&request).expect("valid public native protocol fixture");
    track_request_cancellation(
        &request,
        &service.task_cancellations,
        &service.request_cancellations,
    );
    let (envelope, exit) = response_for_with_agent(request, seq, service);
    assert!(!exit);
    assert_eq!(envelope.request_id, id);
    assert_eq!(envelope.protocol_version, 2);
    let json = serde_json::to_value(&envelope).unwrap();
    assert_eq!(json["request_id"], id);
    service.request_cancellations.lock().unwrap().remove(id);
    envelope.response
}
fn capabilities(
    service: &mut AgentService,
    seq: &mut u64,
    provider: &str,
    id: &str,
    model: &str,
    allowed: bool,
) -> model_capabilities::ModelCapabilities {
    let response = rpc(
        service,
        seq,
        id,
        "provider_model_capabilities",
        serde_json::json!({"provider":provider,"model":model,"profile_id":"rpc-profile","image_exposure":{"profile_id":"rpc-profile","revision":"rpc-policy","allow_remote_screenshots":allowed},"timeout_ms":5000}),
    );
    let Response::ProviderModelCapabilitiesOutput { capabilities } = response else {
        panic!("{response:?}")
    };
    capabilities
}
fn png(color: [u8; 3]) -> String {
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, 1, 1);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder
            .write_header()
            .unwrap()
            .write_image_data(&color)
            .unwrap();
    }
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

#[test]
fn fixed_visual_native_protocol_discovers_authorizes_correlates_and_limits_attempts() {
    for provider in ["anthropic", "gemini"] {
        let server = Server::new(provider);
        let mut service = AgentService::default();
        let mut seq = 0;
        assert!(matches!(
            service.start_task(
                "rpc-task".into(),
                "Check public report".into(),
                false,
                "rpc-profile".into(),
                "rpc-tab".into(),
                Some("direct_local_action".into()),
                Some(10),
                vec![]
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "rpc-task".into(),
            "rpc-profile".into(),
            "rpc-tab".into(),
            2,
            "https://public.invalid".into(),
            "Reports".into(),
            "Public report status".into(),
            vec![],
            vec![],
        );
        {
            let _missing = visual_wire_fixture::install(provider, &server.endpoint, false);
            let denied = capabilities(
                &mut service,
                &mut seq,
                provider,
                "consent-denied",
                "wire-model",
                false,
            );
            assert!(!denied.visual_reasoning);
            assert_eq!(server.count(), 0);
            let missing = rpc(
                &mut service,
                &mut seq,
                "credential-missing",
                "provider_model_capabilities",
                serde_json::json!({"provider":provider,"model":"wire-model","profile_id":"rpc-profile","image_exposure":{"profile_id":"rpc-profile","revision":"rpc-policy","allow_remote_screenshots":true},"timeout_ms":5000}),
            );
            assert!(
                matches!(missing,Response::ModelFailed{message} if message=="provider authentication failed")
            );
            assert_eq!(server.count(), 0);
        }
        assert!(!visual_wire_fixture::active());
        let _fixture = visual_wire_fixture::install(provider, &server.endpoint, true);
        server.mode("cold-auth");
        let cold = rpc(
            &mut service,
            &mut seq,
            "cold-auth",
            "provider_model_capabilities",
            serde_json::json!({"provider":provider,"model":"auth-model","profile_id":"rpc-profile","image_exposure":{"profile_id":"rpc-profile","revision":"rpc-policy","allow_remote_screenshots":true},"timeout_ms":5000}),
        );
        assert!(
            matches!(cold,Response::ModelFailed{message} if message=="provider authentication failed")
        );
        assert_eq!(server.count(), 1);
        server.mode("short-budget");
        let short = rpc(
            &mut service,
            &mut seq,
            "short-budget",
            "provider_model_capabilities",
            serde_json::json!({"provider":provider,"model":"short-budget-model","profile_id":"rpc-profile","image_exposure":{"profile_id":"rpc-profile","revision":"rpc-policy","allow_remote_screenshots":true},"timeout_ms":1000}),
        );
        assert!(
            matches!(short,Response::ModelFailed{message} if message=="provider request timed out")
        );
        assert_eq!(server.count(), 2);
        server.mode("incompatible");
        let incapable = capabilities(
            &mut service,
            &mut seq,
            provider,
            "incapable",
            "grounding-only",
            true,
        );
        assert!(!incapable.visual_reasoning && incapable.proof_id.is_none());
        assert_eq!(server.count(), 3);
        server.mode("success");
        let caps = capabilities(
            &mut service,
            &mut seq,
            provider,
            "capable",
            "wire-model",
            true,
        );
        assert!(caps.visual_reasoning && caps.image_input && caps.available);
        assert_eq!(server.count(), 6);
        let before = png([0, 0, 0]);
        let after = png([255, 255, 255]);
        let before_sha = format!(
            "{:x}",
            Sha256::digest(
                base64::engine::general_purpose::STANDARD
                    .decode(&before)
                    .unwrap()
            )
        );
        let payload = serde_json::json!({"provider":provider,"model":"wire-model","capability_proof_id":caps.proof_id,"task_id":"rpc-task","profile_id":"rpc-profile","tab_id":"rpc-tab","objective_revision":1,"action_id":"rpc-action","generation":2,"before_generation":1,"before_fingerprint":before_sha,"prompt":"PUBLIC_FIXED_ASSESSMENT objective=check public report; expectation=report visible; history=prior uncertain; generation=2; revision=1","image_base64":after,"before_image_base64":before,"schema":{"type":"object","properties":{"effect":{"type":"string"}},"required":["effect"]},"timeout_ms":3000,"image_exposure":{"profile_id":"rpc-profile","revision":"rpc-policy","allow_remote_screenshots":true}});
        for field in ["model", "proof", "policy", "consent", "profile"] {
            let mut invalid = payload.clone();
            match field {
                "model" => invalid["model"] = serde_json::json!("other-model"),
                "proof" => invalid["capability_proof_id"] = serde_json::json!("0".repeat(64)),
                "policy" => invalid["image_exposure"]["revision"] = serde_json::json!("changed"),
                "consent" => {
                    invalid["image_exposure"]["allow_remote_screenshots"] = serde_json::json!(false)
                }
                _ => {
                    invalid["profile_id"] = serde_json::json!("foreign-profile");
                    invalid["image_exposure"]["profile_id"] = serde_json::json!("foreign-profile");
                }
            };
            let count = server.count();
            assert!(matches!(
                rpc(
                    &mut service,
                    &mut seq,
                    field,
                    "provider_vision_assessment",
                    invalid
                ),
                Response::ModelFailed { .. }
            ));
            assert_eq!(server.count(), count);
        }
        for (mode, expected_attempts) in [
            ("success", 1),
            ("retry", 2),
            ("auth", 1),
            ("capacity", 1),
            ("invalid-json", 1),
            ("partial", 1),
        ] {
            server.mode(mode);
            let response = rpc(
                &mut service,
                &mut seq,
                mode,
                "provider_vision_assessment",
                payload.clone(),
            );
            match response {
                Response::ProviderVisionAssessmentOutput {
                    provider: actual,
                    model,
                    task_id,
                    profile_id,
                    tab_id,
                    objective_revision,
                    action_id,
                    generation,
                    before_generation,
                    before_fingerprint,
                    text,
                    ..
                } => {
                    assert!(matches!(mode, "success" | "retry" | "partial"));
                    assert_eq!(actual, provider);
                    assert_eq!(model, "wire-model");
                    assert_eq!(task_id, "rpc-task");
                    assert_eq!(profile_id.as_deref(), Some("rpc-profile"));
                    assert_eq!(tab_id.as_deref(), Some("rpc-tab"));
                    assert_eq!(objective_revision, 1);
                    assert_eq!(action_id, "rpc-action");
                    assert_eq!(generation, 2);
                    assert_eq!(before_generation, Some(1));
                    assert_eq!(before_fingerprint, Some(before_sha.clone()));
                    if mode == "partial" {
                        assert!(serde_json::from_str::<serde_json::Value>(&text).is_err());
                    } else {
                        assert_eq!(
                            serde_json::from_str::<serde_json::Value>(&text).unwrap()["effect"],
                            "uncertain"
                        );
                    }
                }
                Response::ModelFailed { message } => assert!(
                    mode == "auth" && message == "provider returned HTTP 401"
                        || mode == "capacity" && message == "provider returned HTTP 404"
                        || mode == "invalid-json" && message == "provider returned invalid JSON"
                ),
                other => panic!("unexpected {mode}: {other:?}"),
            }
            assert_eq!(server.state.lock().unwrap().attempts, expected_attempts);
            assert_eq!(service.tasks["rpc-task"].core.state().status, "Planning");
            assert_eq!(service.tasks["rpc-task"].core.state().step_count, 0);
        }
        server.mode("cancel");
        let flags = Arc::clone(&service.request_cancellations);
        let tasks = Arc::clone(&service.task_cancellations);
        server.state.lock().unwrap().cancel = Some(Arc::new(move || {
            let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"control-cancel","type":"cancel","payload":{"target_request_id":"cancel-active"}})).unwrap();
            track_request_cancellation(&cancel, &tasks, &flags);
        }));
        assert!(
            matches!(rpc(&mut service,&mut seq,"cancel-active","provider_vision_assessment",payload),Response::ModelFailed{message} if message.contains("cancelled"))
        );
        assert_eq!(server.state.lock().unwrap().attempts, 1);
        assert!(!service.tasks["rpc-task"].cancelled.load(Ordering::Relaxed));
        assert_eq!(service.tasks["rpc-task"].core.state().status, "Planning");
        let state = server.finish();
        let state = state.lock().unwrap();
        assert_eq!(state.probes, 6);
        assert_eq!(state.frames, 8);
    }
}

/// Opt-in subprocess for the real TypeScript SDK. Native JSONL reader,
/// cancellation registration, handler and writer are unchanged. Only this
/// test executable can install the scoped fixed-provider transport fixture.
#[test]
#[ignore = "test-only JSONL fixture bridge; run through verify_fixed_visual_sdk.cjs"]
fn fixed_provider_protocol_bridge() {
    let provider = std::env::var("OYVYO_TEST_FIXED_PROVIDER").expect("test provider");
    let provider = match provider.as_str() {
        "anthropic" => "anthropic",
        "gemini" => "gemini",
        _ => panic!("unsupported test provider"),
    };
    let endpoint = std::env::var("OYVYO_TEST_FIXED_ENDPOINT").expect("test loopback endpoint");
    let _guard = visual_wire_fixture::install(provider, &endpoint, true);
    let input = std::io::BufReader::new(std::io::stdin());
    let stdout = std::io::stdout();
    let mut output = stdout.lock();
    serve_stream(input, &mut output).unwrap();
}
