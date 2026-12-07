use crate::{
    provider_egress::{classify_destination, ImageTransferAuthorization},
    providers,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn identity(provider: &str, endpoint: Option<&str>, model: &str) -> Result<String, String> {
    let destination = classify_destination(provider, endpoint)?;
    Ok(format!(
        "{:x}",
        Sha256::digest(format!("{provider}\0{}\0{model}", destination.endpoint))
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelCapabilities {
    pub provider: String,
    pub model: String,
    pub endpoint_fingerprint: String,
    pub profile_id: String,
    pub authorization_revision: String,
    pub available: bool,
    pub availability: String,
    pub roles: Vec<String>,
    pub text: bool,
    pub image_input: bool,
    pub grounding: bool,
    pub visual_reasoning: bool,
    pub processing: String,
    pub transport: String,
    pub evidence: String,
    pub checked_at_ms: u64,
    pub expires_at_ms: u64,
    pub proof_id: Option<String>,
}

#[derive(Clone)]
pub struct VerifiedVisualCapability {
    snapshot: ModelCapabilities,
    valid_until: Instant,
}
impl VerifiedVisualCapability {
    pub fn validate(
        &self,
        provider: &str,
        endpoint: Option<&str>,
        model: &str,
        authorization: &ImageTransferAuthorization<'_>,
    ) -> Result<(), String> {
        authorization.validate()?;
        if Instant::now() >= self.valid_until
            || self.snapshot.expires_at_ms <= now_ms()
            || !self.snapshot.visual_reasoning
            || self.snapshot.profile_id != authorization.profile_id
            || self.snapshot.authorization_revision != authorization.exposure.unwrap().revision
            || self.snapshot.endpoint_fingerprint != identity(provider, endpoint, model)?
        {
            return Err("visual reasoning capability is stale or incompatible".into());
        }
        Ok(())
    }
}

#[derive(Default)]
pub struct CapabilityRegistry {
    proofs: HashMap<String, VerifiedVisualCapability>,
}
impl CapabilityRegistry {
    pub fn verified(&self, proof_id: Option<&str>) -> Result<&VerifiedVisualCapability, String> {
        proof_id
            .and_then(|id| self.proofs.get(id))
            .ok_or_else(|| "visual reasoning capability has not been verified".into())
    }

    pub fn resolve(
        &mut self,
        provider: &str,
        endpoint: Option<&str>,
        model: &str,
        authorization: &ImageTransferAuthorization<'_>,
        timeout_ms: u32,
        cancelled: Arc<AtomicBool>,
    ) -> Result<ModelCapabilities, String> {
        let destination = classify_destination(provider, endpoint)?;
        let fingerprint = identity(provider, endpoint, model)?;
        let mut snapshot = ModelCapabilities {
            provider: provider.into(),
            model: model.into(),
            endpoint_fingerprint: fingerprint,
            profile_id: authorization.profile_id.into(),
            authorization_revision: authorization
                .exposure
                .map(|p| p.revision.clone())
                .unwrap_or_default(),
            available: false,
            availability: "unknown".into(),
            roles: vec![],
            text: false,
            image_input: false,
            grounding: false,
            visual_reasoning: false,
            processing: match destination.processing {
                crate::provider_egress::ProcessingPlacement::Remote => "remote",
                _ => "unverified",
            }
            .into(),
            transport: match destination.transport {
                crate::provider_egress::EndpointTransport::Loopback => "loopback",
                _ => "remote",
            }
            .into(),
            evidence: "authorization_required".into(),
            checked_at_ms: now_ms(),
            expires_at_ms: now_ms() + 5_000,
            proof_id: None,
        };
        if authorization.validate().is_err() {
            return Ok(snapshot);
        }
        let began = Instant::now();
        let order_seed = Sha256::digest(format!(
            "{}:{}",
            now_ms(),
            NONCE.fetch_add(1, Ordering::Relaxed)
        ));
        let unchanged_index = u32::from(order_seed[0] % 3);
        for index in 0..3 {
            if cancelled.load(Ordering::Relaxed) {
                return Err("capability probe cancelled".into());
            }
            let remaining = (timeout_ms as u64).saturating_sub(began.elapsed().as_millis() as u64);
            if remaining < 1000 {
                return Err("provider request timed out".into());
            }
            let challenge = VisualProbe::new(index, unchanged_index);
            let response = providers::complete_visual_probe(
                authorization,
                provider,
                endpoint,
                model,
                &challenge,
                (remaining / (3 - index) as u64).max(1000) as u32,
                Arc::clone(&cancelled),
            );
            let raw = match response {
                Ok(raw) => raw,
                Err(message) => {
                    if cancelled.load(Ordering::Relaxed) {
                        return Err("capability probe cancelled".into());
                    }
                    // A failed exchange does not prove missing model capacity.
                    // Keep closed transport/auth/parsing failures distinct and
                    // avoid caching them as a negative capability snapshot.
                    if message == "provider returned HTTP 401"
                        || message == "provider returned HTTP 403"
                        || message == "Anthropic API key is not configured"
                        || message == "Gemini API key is not configured"
                        || message == "OpenAI API key is not configured"
                        || message
                            == "Ollama Cloud requires an API key; configure it in provider settings"
                    {
                        return Err("provider authentication failed".into());
                    }
                    return Err(message);
                }
            };
            if cancelled.load(Ordering::Relaxed) {
                return Err("capability probe cancelled".into());
            }
            if began.elapsed().as_millis() > timeout_ms as u128 {
                return Err("provider request timed out".into());
            }
            snapshot.available = true;
            snapshot.availability = "ready".into();
            snapshot.text = true;
            snapshot.roles = vec!["text_output".into()];
            let probe_result = challenge.classify(&raw);
            if std::env::var_os("OYVYO_BENCHMARK_NETWORK_METRICS").is_some_and(|value| value == "1")
            {
                // Synthetic fixture outcome only: never print model output, nonce or pixels.
                eprintln!("OYVYO_VISUAL_PROBE_METRIC {index} {probe_result}");
            }
            if probe_result != "matched" {
                snapshot.evidence = "probe_output_incompatible".into();
                snapshot.checked_at_ms = now_ms();
                snapshot.expires_at_ms = snapshot.checked_at_ms + 5_000;
                return Ok(snapshot);
            }
        }
        if cancelled.load(Ordering::Relaxed) {
            return Err("capability probe cancelled".into());
        }
        if began.elapsed().as_millis() > timeout_ms as u128 {
            return Err("provider request timed out".into());
        }
        snapshot.image_input = true;
        snapshot.visual_reasoning = true;
        snapshot.roles.push("visual_reasoning".into());
        snapshot.evidence = "three_synthetic_visual_reasoning_probes".into();
        snapshot.checked_at_ms = now_ms();
        snapshot.expires_at_ms = snapshot.checked_at_ms + 120_000;
        let id = format!(
            "{:x}",
            Sha256::digest(format!(
                "{}:{}:{}:{}",
                snapshot.endpoint_fingerprint,
                authorization.profile_id,
                now_ms(),
                NONCE.fetch_add(1, Ordering::Relaxed)
            ))
        );
        snapshot.proof_id = Some(id.clone());
        self.proofs.retain(|_, proof| {
            proof.snapshot.expires_at_ms > now_ms() && proof.valid_until > Instant::now()
        });
        if self.proofs.len() >= 64 {
            if let Some(oldest) = self
                .proofs
                .iter()
                .min_by_key(|(_, proof)| proof.snapshot.checked_at_ms)
                .map(|(id, _)| id.clone())
            {
                self.proofs.remove(&oldest);
            }
        }
        self.proofs.insert(
            id,
            VerifiedVisualCapability {
                snapshot: snapshot.clone(),
                valid_until: Instant::now() + std::time::Duration::from_secs(120),
            },
        );
        Ok(snapshot)
    }
}

static NONCE: AtomicU64 = AtomicU64::new(0);

/// Private images can never be supplied to the probe transport. This type is
/// constructed only from synthetic rectangles generated in this module.
pub struct VisualProbe {
    before: String,
    after: String,
    nonce: String,
    expected: Value,
}
impl VisualProbe {
    pub(crate) fn new(index: u32, unchanged_index: u32) -> Self {
        let seed = Sha256::digest(format!(
            "{}:{}:{index}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NONCE.fetch_add(1, Ordering::Relaxed)
        ));
        let before = [seed[0] % 3, seed[1] % 3, seed[2] % 3, seed[3] % 3];
        // The answer must not be inferable from the position of a challenge
        // within the three-call sequence. Each sequence contains an unchanged
        // control in a variable position; changed cases always change a pixel.
        let after = probe_after_colors(before, &seed, index != unchanged_index);
        let names = ["red", "green", "blue"];
        let nonce = format!("{:x}", Sha256::digest(seed));
        let expected = json!({ "before_left": names[before[0] as usize], "after_left": names[after[0] as usize],
            "after_blue_count": after.iter().filter(|color| **color == 2).count(), "changed": before != after, "nonce": nonce });
        Self {
            before: base64::engine::general_purpose::STANDARD.encode(png_rectangles(&before)),
            after: base64::engine::general_purpose::STANDARD.encode(png_rectangles(&after)),
            nonce,
            expected,
        }
    }
    pub fn before(&self) -> &str {
        &self.before
    }
    pub fn after(&self) -> &str {
        &self.after
    }
    pub fn prompt(&self) -> String {
        format!("This is a synthetic capability test, not user browsing. Inspect both ORIGINAL images: the first is BEFORE and the second is AFTER. Each shows four large, separated solid color blocks on a white background. Return exactly JSON with before_left and after_left (the color of the leftmost block: red, green, or blue), after_blue_count (number of blue blocks AFTER), changed (whether any block changed color or position), and nonce. Echo nonce '{}'. Do not infer colors from this text; the answers are present only in the pixels.", self.nonce)
    }
    pub fn schema(&self) -> Value {
        json!({ "type":"object","additionalProperties":false,"properties":{
        "before_left":{"type":"string","enum":["red","green","blue"]},"after_left":{"type":"string","enum":["red","green","blue"]},
        "after_blue_count":{"type":"integer","minimum":0,"maximum":4},"changed":{"type":"boolean"},"nonce":{"type":"string"}},
        "required":["before_left","after_left","after_blue_count","changed","nonce"] })
    }
    pub(crate) fn classify(&self, raw: &str) -> &'static str {
        // Some providers wrap the entire JSON response in a Markdown fence.
        // Accept only this exact enclosing form; never extract an embedded
        // object from surrounding prose or weaken the exact semantic match.
        let raw = raw.trim();
        let payload = if let Some(inner) = raw.strip_prefix("```json\n") {
            match inner.strip_suffix("\n```") {
                Some(json) => json,
                None => return "invalid_format",
            }
        } else {
            raw
        };
        let Ok(value) = serde_json::from_str::<Value>(payload) else {
            return "invalid_format";
        };
        let Some(fields) = value.as_object() else {
            return "invalid_shape";
        };
        let valid_color = |name: &str| {
            fields
                .get(name)
                .and_then(Value::as_str)
                .is_some_and(|color| ["red", "green", "blue"].contains(&color))
        };
        if fields.len() != 5
            || !valid_color("before_left")
            || !valid_color("after_left")
            || !fields
                .get("after_blue_count")
                .and_then(Value::as_u64)
                .is_some_and(|count| count <= 4)
            || fields.get("changed").and_then(Value::as_bool).is_none()
            || fields.get("nonce").and_then(Value::as_str).is_none()
        {
            return "invalid_shape";
        }
        if fields.get("nonce") != self.expected.get("nonce") {
            return "nonce_mismatch";
        }
        if value != self.expected {
            return "visual_mismatch";
        }
        "matched"
    }
    #[cfg(test)]
    fn accepts(&self, raw: &str) -> bool {
        self.classify(raw) == "matched"
    }
}

fn probe_after_colors(before: [u8; 4], seed: &[u8], changed: bool) -> [u8; 4] {
    if !changed {
        before
    } else {
        [(before[0] + 1) % 3, seed[4] % 3, seed[5] % 3, seed[6] % 3]
    }
}

fn png_rectangles(colors: &[u8; 4]) -> Vec<u8> {
    const WIDTH: usize = 384;
    const HEIGHT: usize = 192;
    let mut pixels = Vec::new();
    let palette = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
    for y in 0..HEIGHT {
        for x in 0..WIDTH {
            let rect = (0..4).find(|index| {
                x >= 12 + index * 92 && x < 76 + index * 92 && (48..144).contains(&y)
            });
            pixels.extend_from_slice(
                &rect
                    .map(|index| palette[colors[index] as usize])
                    .unwrap_or([255, 255, 255]),
            );
        }
    }
    // The same synthetic pixels compress well; no caller image is involved.
    let mut output = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut output, WIDTH as u32, HEIGHT as u32);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Balanced);
        encoder.set_filter(png::Filter::NoFilter);
        let mut writer = encoder
            .write_header()
            .expect("bounded synthetic PNG header");
        writer
            .write_image_data(&pixels)
            .expect("bounded synthetic PNG pixels");
    }
    output
}

pub fn pinned_capabilities(
    model: &str,
    profile: &str,
    revision: &str,
    ready: bool,
) -> ModelCapabilities {
    ModelCapabilities {
        provider: "embedded".into(),
        model: model.into(),
        endpoint_fingerprint: format!("{:x}", Sha256::digest(format!("embedded\0{model}"))),
        profile_id: profile.into(),
        authorization_revision: revision.into(),
        available: ready,
        availability: if ready { "ready" } else { "not_ready" }.into(),
        roles: vec![match model {
            "showui-2b" => "grounding",
            "qwen2.5-0.5b" => "text_reasoning",
            _ => "structured_triage",
        }
        .into()],
        text: model == "qwen2.5-0.5b",
        image_input: model == "showui-2b",
        grounding: model == "showui-2b",
        visual_reasoning: false,
        processing: "local".into(),
        transport: "private_native_worker".into(),
        evidence: "pinned_catalog_and_worker_lifecycle".into(),
        checked_at_ms: now_ms(),
        expires_at_ms: now_ms() + 1000,
        proof_id: None,
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    fn synthetic_probe_pngs_preserve_every_pixel_with_bounded_compressed_size() {
        let palette = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
        for a in 0..3 {
            for b in 0..3 {
                for c in 0..3 {
                    for d in 0..3 {
                        let colors = [a, b, c, d];
                        let png = png_rectangles(&colors);
                        assert!(png.len() < 4096, "synthetic fixture must stay compact");
                        let mut reader = png::Decoder::new(std::io::Cursor::new(png))
                            .read_info()
                            .unwrap();
                        let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
                        let info = reader.next_frame(&mut pixels).unwrap();
                        assert_eq!(
                            (info.width, info.height, info.color_type, info.bit_depth),
                            (384, 192, png::ColorType::Rgb, png::BitDepth::Eight)
                        );
                        for y in 0..192 {
                            for x in 0..384 {
                                let rectangle = (0..4).find(|index| {
                                    x >= 12 + index * 92
                                        && x < 76 + index * 92
                                        && (48..144).contains(&y)
                                });
                                let expected = rectangle
                                    .map(|index| palette[colors[index] as usize])
                                    .unwrap_or([255, 255, 255]);
                                let offset = (y * 384 + x) * 3;
                                assert_eq!(&pixels[offset..offset + 3], &expected);
                            }
                        }
                    }
                }
            }
        }
    }
    use crate::protocol::ImageExposure;
    use std::{
        io::{BufRead, Read, Write},
        net::TcpListener,
    };

    #[test]
    fn visual_probe_accepts_only_exact_json_or_a_complete_json_fence() {
        let probe = VisualProbe::new(0, 1);
        let correct = serde_json::to_string(&probe.expected).unwrap();
        assert!(probe.accepts(&correct));
        assert!(probe.accepts(&format!("```json\n{correct}\n```")));
        assert!(!probe.accepts(&format!("prefix\n```json\n{correct}\n```")));
        assert!(!probe.accepts(&format!("```json\n{correct}\n```\nsuffix")));
        assert!(!probe.accepts(&format!("```json\n{correct}\n```\n```json\n{correct}\n```")));
        let mut wrong = probe.expected.clone();
        wrong["nonce"] = serde_json::json!("wrong");
        assert!(!probe.accepts(&format!("```json\n{wrong}\n```")));
        let mut extra = probe.expected.clone();
        extra["unexpected"] = serde_json::json!(true);
        assert!(!probe.accepts(&format!("```json\n{extra}\n```")));
    }

    #[test]
    fn visual_probe_classifies_failures_without_changing_acceptance() {
        let probe = VisualProbe::new(0, 1);
        assert_eq!(probe.classify("not json"), "invalid_format");
        assert_eq!(probe.classify("{}"), "invalid_shape");
        let mut wrong_nonce = probe.expected.clone();
        wrong_nonce["nonce"] = json!("different");
        assert_eq!(probe.classify(&wrong_nonce.to_string()), "nonce_mismatch");
        let mut wrong_pixels = probe.expected.clone();
        wrong_pixels["changed"] = json!(!probe.expected["changed"].as_bool().unwrap());
        assert_eq!(probe.classify(&wrong_pixels.to_string()), "visual_mismatch");
        assert_eq!(probe.classify(&probe.expected.to_string()), "matched");
        wrong_pixels["extra"] = json!(true);
        assert_eq!(probe.classify(&wrong_pixels.to_string()), "invalid_shape");
    }

    #[test]
    fn visual_probe_diagnostics_preserve_exact_comparison_for_all_declared_values() {
        let probe = VisualProbe::new(0, 1);
        for before in ["red", "green", "blue"] {
            for after in ["red", "green", "blue"] {
                for count in 0..=4 {
                    for changed in [false, true] {
                        for nonce in [probe.nonce.as_str(), "different"] {
                            let value = json!({"before_left": before, "after_left": after, "after_blue_count": count,
                                "changed": changed, "nonce": nonce});
                            assert_eq!(probe.accepts(&value.to_string()), value == probe.expected);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn visual_probe_variable_control_position_matches_pixels() {
        for first_color in 0..3 {
            let before = [first_color, 1, 2, 0];
            let seed = [0; 32];
            assert_eq!(probe_after_colors(before, &seed, false), before);
            let after = probe_after_colors(before, &seed, true);
            assert_ne!(after, before);
            assert_ne!(after[0], before[0]);
        }
        for unchanged_index in 0..3 {
            for index in 0..3 {
                let probe = VisualProbe::new(index, unchanged_index);
                let changed = synthetic_colors(probe.before()) != synthetic_colors(probe.after());
                assert_eq!(changed, index != unchanged_index);
                assert_eq!(probe.expected["changed"], changed);
            }
        }
    }

    pub(crate) fn synthetic_colors(encoded: &str) -> Vec<&'static str> {
        let png = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), 384);
        assert_eq!(u32::from_be_bytes(png[20..24].try_into().unwrap()), 192);
        let mut decoder = png::Decoder::new(std::io::Cursor::new(&png))
            .read_info()
            .unwrap();
        let mut pixels = vec![0; decoder.output_buffer_size().unwrap()];
        let frame = decoder.next_frame(&mut pixels).unwrap();
        assert_eq!(frame.color_type, png::ColorType::Rgb);
        assert_eq!(frame.bit_depth, png::BitDepth::Eight);
        [44, 136, 228, 320]
            .iter()
            .map(|x| {
                let start = 96 * 384 * 3 + x * 3;
                match &pixels[start..start + 3] {
                    [255, 0, 0] => "red",
                    [0, 255, 0] => "green",
                    [0, 0, 255] => "blue",
                    _ => panic!("invalid synthetic palette"),
                }
            })
            .collect()
    }

    fn fixture_server(compatible: bool) -> (String, std::thread::JoinHandle<Vec<Value>>) {
        recovery_fixture_server(compatible, None)
    }

    pub(crate) fn recovery_fixture_server(
        compatible: bool,
        recovery: Option<String>,
    ) -> (String, std::thread::JoinHandle<Vec<Value>>) {
        recovery_sequence_fixture_server(compatible, recovery.into_iter().collect())
    }
    pub(crate) fn recovery_sequence_fixture_server(
        compatible: bool,
        recovery: Vec<String>,
    ) -> (String, std::thread::JoinHandle<Vec<Value>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let worker = std::thread::spawn(move || {
            let count = if compatible { 3 } else { 1 };
            let mut requests = Vec::new();
            for index in 0..count + recovery.len() {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(std::time::Duration::from_secs(3)))
                    .unwrap();
                let mut reader = std::io::BufReader::new(&mut stream);
                let mut len = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line == "\r\n" {
                        break;
                    }
                    if let Some((key, value)) = line.split_once(':') {
                        if key.eq_ignore_ascii_case("content-length") {
                            len = value.trim().parse().unwrap();
                        }
                    }
                }
                let mut bytes = vec![0; len];
                reader.read_exact(&mut bytes).unwrap();
                drop(reader);
                let request: Value = serde_json::from_slice(&bytes).unwrap();
                requests.push(request.clone());
                let message = request["messages"].as_array().unwrap().last().unwrap();
                let prompt = message["content"].as_str().unwrap();
                let text = if index >= count {
                    if recovery[index - count] == "__visual_retry_fixture__" {
                        assert!(prompt.starts_with("VISUAL RETRY JUSTIFICATION ASSESSMENT."));
                        let data: Value = serde_json::from_str(
                            prompt
                                .split_once("\nDATA: ")
                                .unwrap()
                                .1
                                .lines()
                                .next()
                                .unwrap(),
                        )
                        .unwrap();
                        json!({"schema_version":2,"prior_action_id":data["prior_action_id"],"objective_revision":data["objective_revision"],
                            "generation":data["generation"],"observation_fingerprint":data["observation_fingerprint"],"verdict":"justified",
                            "current_image_sha256":data["current_image_sha256"],"previous_image_sha256":data["previous_image_sha256"],
                            "region":[0,0,1,1],"finding":"Synthetic fixture marks the current result region.",
                            "explanation":"Synthetic transport fixture approves the pending inspection; it does not establish real model quality."}).to_string()
                    } else {
                        recovery[index - count].clone()
                    }
                } else {
                    assert!(prompt.contains("synthetic capability test"));
                    assert!(!prompt.contains("PRIVATE_TASK_MARKER"));
                    let images = message["images"].as_array().unwrap();
                    assert_eq!(images.len(), 2);
                    let before = synthetic_colors(images[0].as_str().unwrap());
                    let after = synthetic_colors(images[1].as_str().unwrap());
                    let nonce = prompt
                        .split("Echo nonce '")
                        .nth(1)
                        .unwrap()
                        .split('\'')
                        .next()
                        .unwrap();
                    let text = if compatible {
                        json!({"before_left":before[0],"after_left":after[0],"after_blue_count":after.iter().filter(|color| **color == "blue").count(),"changed":before != after,"nonce":nonce}).to_string()
                    } else {
                        "[0.5, 0.5]".into()
                    };
                    text
                };
                let body = json!({"message":{"content":text}}).to_string();
                if !compatible {
                    std::thread::sleep(std::time::Duration::from_millis(150));
                }
                write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
            }
            requests
        });
        (endpoint, worker)
    }

    #[test]
    fn effective_vision_requires_three_pixel_reasoning_results_and_bound_time_limited_identity() {
        let (endpoint, worker) = fixture_server(true);
        let exposure = ImageExposure {
            profile_id: "profile".into(),
            revision: "revision-one".into(),
            allow_remote_screenshots: true,
        };
        let auth = ImageTransferAuthorization {
            profile_id: "profile",
            exposure: Some(&exposure),
        };
        let mut registry = CapabilityRegistry::default();
        let caps = registry
            .resolve(
                "ollama",
                Some(&endpoint),
                "configured-model",
                &auth,
                10_000,
                Arc::new(AtomicBool::new(false)),
            )
            .unwrap();
        assert_eq!(worker.join().unwrap().len(), 3);
        assert!(caps.available && caps.image_input && caps.visual_reasoning);
        assert_eq!(caps.processing, "unverified");
        let proof = registry.verified(caps.proof_id.as_deref()).unwrap();
        assert!(proof
            .validate("ollama", Some(&endpoint), "configured-model", &auth)
            .is_ok());
        assert!(proof
            .validate("ollama", Some(&endpoint), "different-model", &auth)
            .is_err());
        assert!(proof
            .validate(
                "ollama",
                Some("http://127.0.0.1:1"),
                "configured-model",
                &auth
            )
            .is_err());
        let newer = ImageExposure {
            revision: "revision-two".into(),
            ..exposure.clone()
        };
        assert!(proof
            .validate(
                "ollama",
                Some(&endpoint),
                "configured-model",
                &ImageTransferAuthorization {
                    profile_id: "profile",
                    exposure: Some(&newer)
                }
            )
            .is_err());
        let other = ImageExposure {
            profile_id: "other".into(),
            ..exposure.clone()
        };
        assert!(proof
            .validate(
                "ollama",
                Some(&endpoint),
                "configured-model",
                &ImageTransferAuthorization {
                    profile_id: "other",
                    exposure: Some(&other)
                }
            )
            .is_err());
        registry
            .proofs
            .get_mut(caps.proof_id.as_ref().unwrap())
            .unwrap()
            .snapshot
            .expires_at_ms = 0;
        assert!(registry
            .verified(caps.proof_id.as_deref())
            .unwrap()
            .validate("ollama", Some(&endpoint), "configured-model", &auth)
            .is_err());
    }

    #[test]
    fn a_vision_named_text_or_grounding_only_model_does_not_receive_a_visual_reasoning_proof() {
        let (endpoint, worker) = fixture_server(false);
        let exposure = ImageExposure {
            profile_id: "profile".into(),
            revision: "revision".into(),
            allow_remote_screenshots: true,
        };
        let mut registry = CapabilityRegistry::default();
        let started = now_ms();
        let caps = registry
            .resolve(
                "ollama",
                Some(&endpoint),
                "vision-thinking-grounding-model",
                &ImageTransferAuthorization {
                    profile_id: "profile",
                    exposure: Some(&exposure),
                },
                10_000,
                Arc::new(AtomicBool::new(false)),
            )
            .unwrap();
        assert_eq!(worker.join().unwrap().len(), 1);
        assert!(caps.available && caps.text);
        assert!(!caps.visual_reasoning && !caps.image_input && caps.proof_id.is_none());
        assert_eq!(caps.evidence, "probe_output_incompatible");
        assert!(
            caps.checked_at_ms >= started + 100,
            "negative capability must be dated after the probe completed"
        );
        assert!(
            caps.expires_at_ms >= now_ms() + 4_900,
            "slow discovery must retain its intended cache lifetime"
        );
    }

    #[test]
    fn denied_consent_or_cancelled_probe_transmits_no_image_even_to_loopback() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let mut exposure = ImageExposure {
            profile_id: "profile".into(),
            revision: "revision".into(),
            allow_remote_screenshots: false,
        };
        let mut registry = CapabilityRegistry::default();
        let result = registry
            .resolve(
                "ollama",
                Some(&endpoint),
                "model",
                &ImageTransferAuthorization {
                    profile_id: "profile",
                    exposure: Some(&exposure),
                },
                1000,
                Arc::new(AtomicBool::new(false)),
            )
            .unwrap();
        assert_eq!(result.evidence, "authorization_required");
        exposure.allow_remote_screenshots = true;
        assert!(registry
            .resolve(
                "ollama",
                Some(&endpoint),
                "model",
                &ImageTransferAuthorization {
                    profile_id: "profile",
                    exposure: Some(&exposure)
                },
                1000,
                Arc::new(AtomicBool::new(true))
            )
            .is_err());
        assert_eq!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
    }

    #[test]
    fn cancellation_during_capability_discovery_releases_transport_and_creates_no_proof() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let cancelled = Arc::new(AtomicBool::new(false));
        let worker_cancelled = Arc::clone(&cancelled);
        let (tx, rx) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let exposure = ImageExposure {
                profile_id: "profile".into(),
                revision: "revision".into(),
                allow_remote_screenshots: true,
            };
            let mut registry = CapabilityRegistry::default();
            let result = registry.resolve(
                "ollama",
                Some(&endpoint),
                "model",
                &ImageTransferAuthorization {
                    profile_id: "profile",
                    exposure: Some(&exposure),
                },
                5000,
                worker_cancelled,
            );
            assert!(registry.proofs.is_empty());
            tx.send(result).unwrap();
        });
        let (_connection, _) = listener.accept().unwrap();
        cancelled.store(true, Ordering::Relaxed);
        let result = rx.recv_timeout(std::time::Duration::from_secs(1)).unwrap();
        assert!(
            result.is_err()
                || result
                    .as_ref()
                    .is_ok_and(|caps| !caps.visual_reasoning && caps.proof_id.is_none())
        );
        listener.set_nonblocking(true).unwrap();
        assert_eq!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
        worker.join().unwrap();
    }

    #[test]
    fn pinned_local_roles_never_promote_showui_or_laya_to_pixel_assessment() {
        for ready in [false, true] {
            let qwen = pinned_capabilities("qwen2.5-0.5b", "profile", "", ready);
            let showui = pinned_capabilities("showui-2b", "profile", "", ready);
            let laya = pinned_capabilities("laya", "profile", "", ready);
            assert!(qwen.text && !qwen.image_input && !qwen.visual_reasoning);
            assert!(showui.image_input && showui.grounding && !showui.visual_reasoning);
            assert!(!laya.image_input && !laya.visual_reasoning);
            assert_eq!(showui.available, ready);
            assert_eq!(laya.processing, "local");
        }
    }
}
