//! Model adapters. Provider credentials are read from the sidecar's private
//! process environment and never travel through the JSONL protocol.
use crate::model_runtime::ChatMessage;
use serde_json::{json, Value};
use std::time::Duration;

// Allow a cold local provider model to load and produce a structured response.
// Callers keep their own slightly longer bounded deadline so this timeout can
// be classified by the recovery policy instead of being cut off by IPC first.
const PROVIDER_TIMEOUT: Duration = Duration::from_secs(85);

pub fn macro_plan(
    provider: &str,
    endpoint: Option<&str>,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
) -> Result<String, String> {
    complete(provider, endpoint, model, messages, schema)
}

pub fn complete(
    provider: &str,
    endpoint: Option<&str>,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
) -> Result<String, String> {
    macro_plan_with_timeout(
        provider,
        endpoint,
        model,
        messages,
        schema,
        PROVIDER_TIMEOUT,
    )
}

pub fn complete_with_images(
    provider: &str,
    endpoint: Option<&str>,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
    timeout_ms: u32,
) -> Result<String, String> {
    if !matches!(provider, "ollama" | "anthropic" | "gemini") {
        return Err("unsupported vision provider".into());
    }
    if image_base64.trim().is_empty()
        || before_image_base64.is_some_and(|image| image.trim().is_empty())
        || timeout_ms == 0
    {
        return Err("vision request image or timeout is invalid".into());
    }
    let timeout = Duration::from_millis(timeout_ms as u64);
    let started = std::time::Instant::now();
    let mut last_error = "provider request timed out".to_string();
    for attempt in 0..2 {
        let remaining = timeout.saturating_sub(started.elapsed());
        if remaining.is_zero() {
            break;
        }
        let attempt_timeout = if attempt == 0 {
            remaining / 2
        } else {
            remaining
        };
        let client = reqwest::blocking::Client::builder()
            .timeout(attempt_timeout.max(Duration::from_millis(1)))
            .build()
            .map_err(|_| "provider client initialization failed".to_string())?;
        let result = match provider {
            "ollama" => ollama_with_image(
                &client,
                endpoint.unwrap_or("http://localhost:11434"),
                model,
                messages,
                schema,
                image_base64,
                before_image_base64,
            ),
            "anthropic" => anthropic_with_image(
                &client,
                model,
                messages,
                schema,
                image_base64,
                before_image_base64,
            ),
            "gemini" => gemini_with_image(
                &client,
                model,
                messages,
                schema,
                image_base64,
                before_image_base64,
            ),
            _ => return Err("unsupported vision provider".into()),
        };
        match result {
            Ok(text) => return Ok(text),
            Err(error) => {
                let can_retry = attempt == 0 && is_retryable_vision_failure(&error);
                last_error = error;
                if !can_retry {
                    return Err(last_error);
                }
            }
        }
    }
    Err(last_error)
}

fn is_retryable_vision_failure(error: &str) -> bool {
    if matches!(
        error,
        "provider request timed out" | "provider request failed"
    ) {
        return true;
    }
    let Some(status) = error
        .strip_prefix("provider returned HTTP ")
        .and_then(|value| value.parse::<u16>().ok())
    else {
        return false;
    };
    matches!(status, 408 | 425 | 429 | 500..=599)
}

fn macro_plan_with_timeout(
    provider: &str,
    endpoint: Option<&str>,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    timeout: Duration,
) -> Result<String, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|_| "provider client initialization failed".to_string())?;
    match provider {
        "ollama" => ollama(
            &client,
            endpoint.unwrap_or("http://localhost:11434"),
            model,
            messages,
            schema,
        ),
        "anthropic" => anthropic(&client, model, messages, schema),
        "gemini" => gemini(&client, model, messages, schema),
        _ => Err("unsupported macro-planning provider".into()),
    }
}

pub fn list_models(provider: &str, endpoint: Option<&str>) -> Result<Vec<String>, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(PROVIDER_TIMEOUT)
        .build()
        .map_err(|_| "provider client initialization failed".to_string())?;
    match provider {
        "ollama" => {
            let endpoint = endpoint
                .unwrap_or("http://localhost:11434")
                .trim_end_matches('/');
            if !(endpoint.starts_with("http://") || endpoint.starts_with("https://"))
                || endpoint.len() > 2048
            {
                return Err("invalid Ollama endpoint".into());
            }
            let key = ollama_api_key();
            if is_ollama_cloud_endpoint(endpoint) && key.is_empty() {
                return Err(
                    "Ollama Cloud requires an API key; configure it in provider settings".into(),
                );
            }
            let mut request = client.get(ollama_api_url(endpoint, "tags")?);
            if !key.is_empty() {
                request = request.bearer_auth(key);
            }
            let value = send_json(request)?;
            Ok(value
                .get("models")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|item| {
                    item.get("name")
                        .and_then(Value::as_str)
                        .map(ToOwned::to_owned)
                })
                .collect())
        }
        "anthropic" => {
            let key = std::env::var("OYVYO_ANTHROPIC_API_KEY").unwrap_or_default();
            if key.is_empty() {
                return Err("Anthropic API key is not configured".into());
            }
            let value = send_json(
                client
                    .get("https://api.anthropic.com/v1/models?limit=100")
                    .header("x-api-key", key)
                    .header("anthropic-version", "2023-06-01"),
            )?;
            Ok(value
                .get("data")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|item| {
                    item.get("id")
                        .and_then(Value::as_str)
                        .map(ToOwned::to_owned)
                })
                .collect())
        }
        "gemini" => {
            let key = std::env::var("OYVYO_GEMINI_API_KEY").unwrap_or_default();
            if key.is_empty() {
                return Err("Gemini API key is not configured".into());
            }
            let value = send_json(client.get(format!(
                "https://generativelanguage.googleapis.com/v1beta/models?key={}",
                urlencoding::encode(&key)
            )))?;
            Ok(value
                .get("models")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|item| {
                    item.get("name")
                        .and_then(Value::as_str)
                        .map(|name| name.strip_prefix("models/").unwrap_or(name).to_owned())
                })
                .collect())
        }
        _ => Err("unsupported macro-planning provider".into()),
    }
}

fn send_json(request: reqwest::blocking::RequestBuilder) -> Result<Value, String> {
    let response = request.send().map_err(|error| {
        if error.is_timeout() {
            "provider request timed out"
        } else {
            "provider request failed"
        }
        .to_string()
    })?;
    let status = response.status();
    let value: Value = response
        .json()
        .map_err(|_| "provider returned invalid JSON".to_string())?;
    if !status.is_success() {
        return Err(format!("provider returned HTTP {}", status.as_u16()));
    }
    Ok(value)
}

fn ollama(
    client: &reqwest::blocking::Client,
    endpoint: &str,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
) -> Result<String, String> {
    let endpoint = endpoint.trim_end_matches('/');
    if !(endpoint.starts_with("http://") || endpoint.starts_with("https://"))
        || endpoint.len() > 2048
    {
        return Err("invalid Ollama endpoint".into());
    }
    let api_key = ollama_api_key();
    if is_ollama_cloud_endpoint(endpoint) && api_key.is_empty() {
        return Err("Ollama Cloud requires an API key; configure it in provider settings".into());
    }
    let mut request = client.post(ollama_api_url(endpoint, "chat")?).json(&json!({
        "model": model,
        "messages": messages,
        "stream": false,
        "format": schema.cloned().unwrap_or(Value::Null),
        // Structured text planning and assessment need a concise decision, not
        // a generated reasoning transcript. Bound the response so the provider
        // returns usable JSON promptly. Multimodal assessments use their own
        // path and retain the model's full visual-reasoning behavior.
        "think": false,
        "options": {"num_predict": 256, "temperature": 0.0}
    }));
    if !api_key.is_empty() {
        request = request.bearer_auth(api_key);
    }
    let value = send_json(request)?;
    value
        .pointer("/message/content")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Ollama returned no planning text".into())
}

fn ollama_with_image(
    client: &reqwest::blocking::Client,
    endpoint: &str,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
) -> Result<String, String> {
    let endpoint = endpoint.trim_end_matches('/');
    if !(endpoint.starts_with("http://") || endpoint.starts_with("https://"))
        || endpoint.len() > 2048
    {
        return Err("invalid Ollama endpoint".into());
    }
    let body =
        build_ollama_vision_body(model, messages, schema, image_base64, before_image_base64)?;
    let api_key = ollama_api_key();
    if is_ollama_cloud_endpoint(endpoint) && api_key.is_empty() {
        return Err("Ollama Cloud requires an API key; configure it in provider settings".into());
    }
    let mut request = client.post(ollama_api_url(endpoint, "chat")?).json(&body);
    if !api_key.is_empty() {
        request = request.bearer_auth(api_key);
    }
    let value = send_json(request)?;
    value
        .pointer("/message/content")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Ollama returned no vision assessment text".into())
}

fn build_ollama_vision_body(
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
) -> Result<Value, String> {
    let image_message = messages
        .iter()
        .rposition(|message| message.role == "user")
        .ok_or_else(|| "vision request requires a user message".to_string())?;
    let api_messages = messages
        .iter()
        .enumerate()
        .map(|(index, message)| {
            if index == image_message {
                let content = if let Some(schema) = schema {
                    format!(
                        "{}\n\nReturn only JSON conforming to this schema: {}",
                        message.content, schema
                    )
                } else {
                    message.content.clone()
                };
                let images = before_image_base64
                    .map(|before| vec![before, image_base64])
                    .unwrap_or_else(|| vec![image_base64]);
                json!({"role":message.role,"content":content,"images":images})
            } else {
                json!({"role":message.role,"content":message.content})
            }
        })
        .collect::<Vec<_>>();
    Ok(json!({
        "model": model,
        "messages": api_messages,
        "stream": false,
        "format": schema.cloned().unwrap_or(Value::Null)
    }))
}

fn is_ollama_cloud_endpoint(endpoint: &str) -> bool {
    reqwest::Url::parse(endpoint)
        .ok()
        .and_then(|url| {
            url.host_str()
                .map(|host| host.eq_ignore_ascii_case("ollama.com"))
        })
        .unwrap_or(false)
}

fn ollama_api_key() -> String {
    std::env::var("OYVYO_OLLAMA_API_KEY")
        .or_else(|_| std::env::var("OLLAMA_API_KEY"))
        .unwrap_or_default()
}

fn ollama_api_url(endpoint: &str, route: &str) -> Result<String, String> {
    let parsed =
        reqwest::Url::parse(endpoint).map_err(|_| "invalid Ollama endpoint".to_string())?;
    let path = parsed.path().trim_end_matches('/');
    let api_suffix = if path.ends_with("/api") { "" } else { "/api" };
    Ok(format!(
        "{}{api_suffix}/{route}",
        endpoint.trim_end_matches('/')
    ))
}

fn anthropic(
    client: &reqwest::blocking::Client,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
) -> Result<String, String> {
    let key = std::env::var("OYVYO_ANTHROPIC_API_KEY").unwrap_or_default();
    if key.is_empty() {
        return Err("Anthropic API key is not configured".into());
    }
    let mut system = messages
        .iter()
        .filter(|message| message.role == "system")
        .map(|message| message.content.as_str())
        .collect::<Vec<_>>()
        .join("\n\n");
    let conversation = messages
        .iter()
        .filter(|message| message.role != "system")
        .map(|message| json!({"role":message.role,"content":message.content}))
        .collect::<Vec<_>>();
    if let Some(schema) = schema {
        let schema_instruction = format!("Return only JSON conforming to this schema: {schema}");
        if !system.is_empty() {
            system.push_str("\n\n");
        }
        system.push_str(&schema_instruction);
    }
    let body = json!({"model":model,"max_tokens":2048,"system":system,"messages":conversation});
    let value = send_json(
        client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .json(&body),
    )?;
    value
        .pointer("/content/0/text")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Anthropic returned no planning text".into())
}

fn anthropic_with_image(
    client: &reqwest::blocking::Client,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
) -> Result<String, String> {
    let key = std::env::var("OYVYO_ANTHROPIC_API_KEY").unwrap_or_default();
    if key.is_empty() {
        return Err("Anthropic API key is not configured".into());
    }
    let body =
        build_anthropic_vision_body(model, messages, schema, image_base64, before_image_base64)?;
    let value = send_json(
        client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .json(&body),
    )?;
    value
        .pointer("/content/0/text")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Anthropic returned no vision assessment text".into())
}

fn build_anthropic_vision_body(
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
) -> Result<Value, String> {
    let image_message = messages
        .iter()
        .rposition(|message| message.role == "user")
        .ok_or_else(|| "vision request requires a user message".to_string())?;
    let mut system = messages
        .iter()
        .filter(|message| message.role == "system")
        .map(|message| message.content.as_str())
        .collect::<Vec<_>>()
        .join("\n\n");
    if let Some(schema) = schema {
        if !system.is_empty() {
            system.push_str("\n\n");
        }
        system.push_str(&format!(
            "Return only JSON conforming to this schema: {schema}"
        ));
    }
    let conversation = messages
        .iter()
        .enumerate()
        .filter(|(_, message)| message.role != "system")
        .map(|(index, message)| {
            let content = if index == image_message {
                let mut blocks = Vec::new();
                if let Some(before) = before_image_base64 {
                    blocks.push(json!({"type":"image","source":{"type":"base64","media_type":"image/png","data":before}}));
                }
                blocks.push(json!({"type":"image","source":{"type":"base64","media_type":"image/png","data":image_base64}}));
                blocks.push(json!({"type":"text","text":message.content}));
                json!(blocks)
            } else {
                json!(message.content)
            };
            json!({"role":message.role,"content":content})
        })
        .collect::<Vec<_>>();
    Ok(json!({"model":model,"max_tokens":2048,"system":system,"messages":conversation}))
}

fn gemini(
    client: &reqwest::blocking::Client,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
) -> Result<String, String> {
    let key = std::env::var("OYVYO_GEMINI_API_KEY").unwrap_or_default();
    if key.is_empty() {
        return Err("Gemini API key is not configured".into());
    }
    let system = messages
        .iter()
        .filter(|message| message.role == "system")
        .map(|message| json!({"text":message.content}))
        .collect::<Vec<_>>();
    let contents = messages
        .iter()
        .filter(|message| message.role != "system")
        .map(|message| {
            json!({
                "role": if message.role == "assistant" { "model" } else { "user" },
                "parts": [{"text":message.content}]
            })
        })
        .collect::<Vec<_>>();
    let mut body = json!({"contents":contents});
    if !system.is_empty() {
        body["systemInstruction"] = json!({"parts":system});
    }
    if let Some(schema) = schema {
        body["generationConfig"] =
            json!({"responseMimeType":"application/json","responseSchema":schema});
    }
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
        urlencoding::encode(model),
        urlencoding::encode(&key)
    );
    let value = send_json(client.post(url).json(&body))?;
    value
        .pointer("/candidates/0/content/parts/0/text")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Gemini returned no planning text".into())
}

fn gemini_with_image(
    client: &reqwest::blocking::Client,
    model: &str,
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
) -> Result<String, String> {
    let key = std::env::var("OYVYO_GEMINI_API_KEY").unwrap_or_default();
    if key.is_empty() {
        return Err("Gemini API key is not configured".into());
    }
    let body = build_gemini_vision_body(messages, schema, image_base64, before_image_base64)?;
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
        urlencoding::encode(model),
        urlencoding::encode(&key)
    );
    let value = send_json(client.post(url).json(&body))?;
    value
        .pointer("/candidates/0/content/parts/0/text")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| "Gemini returned no vision assessment text".into())
}

fn build_gemini_vision_body(
    messages: &[ChatMessage],
    schema: Option<&Value>,
    image_base64: &str,
    before_image_base64: Option<&str>,
) -> Result<Value, String> {
    let image_message = messages
        .iter()
        .rposition(|message| message.role == "user")
        .ok_or_else(|| "vision request requires a user message".to_string())?;
    let system = messages
        .iter()
        .filter(|message| message.role == "system")
        .map(|message| json!({"text":message.content}))
        .collect::<Vec<_>>();
    let contents = messages
        .iter()
        .enumerate()
        .filter(|(_, message)| message.role != "system")
        .map(|(index, message)| {
            let mut parts = Vec::new();
            if index == image_message {
                if let Some(before) = before_image_base64 {
                    parts.push(json!({"inlineData":{"mimeType":"image/png","data":before}}));
                }
                parts.push(json!({"inlineData":{"mimeType":"image/png","data":image_base64}}));
            }
            parts.push(json!({"text":message.content}));
            json!({
                "role": if message.role == "assistant" { "model" } else { "user" },
                "parts": parts
            })
        })
        .collect::<Vec<_>>();
    let mut body = json!({"contents":contents});
    if !system.is_empty() {
        body["systemInstruction"] = json!({"parts":system});
    }
    if let Some(schema) = schema {
        body["generationConfig"] =
            json!({"responseMimeType":"application/json","responseSchema":schema});
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::thread;

    #[test]
    fn rejects_unknown_provider_without_network_access() {
        let messages = [ChatMessage {
            role: "user".into(),
            content: "plan".into(),
        }];
        assert_eq!(
            macro_plan("unknown", None, "m", &messages, None).unwrap_err(),
            "unsupported macro-planning provider"
        );
    }

    #[test]
    fn validates_ollama_endpoint_before_network_access() {
        let messages = [ChatMessage {
            role: "user".into(),
            content: "plan".into(),
        }];
        assert_eq!(
            macro_plan("ollama", Some("file:///tmp"), "m", &messages, None).unwrap_err(),
            "invalid Ollama endpoint"
        );
    }

    #[test]
    fn identifies_direct_ollama_cloud_endpoint_for_authentication() {
        assert!(is_ollama_cloud_endpoint("https://ollama.com"));
        assert!(is_ollama_cloud_endpoint("https://ollama.com/api"));
        assert!(!is_ollama_cloud_endpoint("http://localhost:11434"));
        assert!(!is_ollama_cloud_endpoint(
            "https://ollama.com.attacker.test"
        ));
    }

    #[test]
    fn builds_ollama_routes_from_host_or_api_base_url() {
        assert_eq!(
            ollama_api_url("https://ollama.com", "chat").unwrap(),
            "https://ollama.com/api/chat"
        );
        assert_eq!(
            ollama_api_url("https://ollama.com/api/", "chat").unwrap(),
            "https://ollama.com/api/chat"
        );
        assert_eq!(
            ollama_api_url("http://localhost:11434", "tags").unwrap(),
            "http://localhost:11434/api/tags"
        );
    }

    #[test]
    fn builds_native_image_payloads_for_all_supported_reasoning_providers() {
        let messages = [
            ChatMessage {
                role: "system".into(),
                content: "Assess the expected effect; do not assume success.".into(),
            },
            ChatMessage {
                role: "user".into(),
                content: "Expected effect: the requested result is visible.".into(),
            },
        ];
        let schema = json!({"type":"object","properties":{"effect":{"type":"string"}}});
        let image = "aGVsbG8=";

        let ollama =
            build_ollama_vision_body("vision-model", &messages, Some(&schema), image, None)
                .unwrap();
        assert_eq!(ollama["messages"][1]["images"][0], image);
        assert!(ollama["messages"][1]["content"]
            .as_str()
            .unwrap()
            .contains(&format!(
                "Return only JSON conforming to this schema: {schema}"
            )));
        assert_eq!(ollama["format"], schema);

        let anthropic =
            build_anthropic_vision_body("vision-model", &messages, Some(&schema), image, None)
                .unwrap();
        assert_eq!(
            anthropic["messages"][0]["content"][0]["source"]["data"],
            image
        );
        assert_eq!(
            anthropic["messages"][0]["content"][1]["text"],
            messages[1].content
        );
        assert!(anthropic["system"].as_str().unwrap().contains("schema"));

        let gemini = build_gemini_vision_body(&messages, Some(&schema), image, None).unwrap();
        assert_eq!(
            gemini["contents"][0]["parts"][0]["inlineData"]["data"],
            image
        );
        assert_eq!(
            gemini["contents"][0]["parts"][1]["text"],
            messages[1].content
        );
        assert_eq!(
            gemini["generationConfig"]["responseMimeType"],
            "application/json"
        );
    }

    #[test]
    fn preserves_before_and_after_frame_order_for_all_vision_providers() {
        let messages = [ChatMessage {
            role: "user".into(),
            content: "Compare the original frames against the expected effect.".into(),
        }];
        let before = "YmVmb3Jl";
        let after = "YWZ0ZXI=";
        let schema = json!({"type":"object"});

        let ollama =
            build_ollama_vision_body("m", &messages, Some(&schema), after, Some(before)).unwrap();
        assert_eq!(ollama["messages"][0]["images"], json!([before, after]));
        let anthropic =
            build_anthropic_vision_body("m", &messages, Some(&schema), after, Some(before))
                .unwrap();
        assert_eq!(
            anthropic["messages"][0]["content"][0]["source"]["data"],
            before
        );
        assert_eq!(
            anthropic["messages"][0]["content"][1]["source"]["data"],
            after
        );
        let gemini =
            build_gemini_vision_body(&messages, Some(&schema), after, Some(before)).unwrap();
        assert_eq!(
            gemini["contents"][0]["parts"][0]["inlineData"]["data"],
            before
        );
        assert_eq!(
            gemini["contents"][0]["parts"][1]["inlineData"]["data"],
            after
        );
    }

    #[test]
    fn sends_both_frames_and_expected_effect_to_configured_ollama_endpoint() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut chunk = [0_u8; 4096];
            let header_end;
            loop {
                let read = stream.read(&mut chunk).unwrap();
                if read == 0 {
                    panic!("request ended before headers");
                }
                request.extend_from_slice(&chunk[..read]);
                if let Some(index) = request.windows(4).position(|window| window == b"\r\n\r\n") {
                    header_end = index + 4;
                    break;
                }
            }
            let headers = String::from_utf8_lossy(&request[..header_end]).to_lowercase();
            let content_length = headers
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
                .unwrap()
                .parse::<usize>()
                .unwrap();
            while request.len() < header_end + content_length {
                let read = stream.read(&mut chunk).unwrap();
                if read == 0 {
                    panic!("request ended before body");
                }
                request.extend_from_slice(&chunk[..read]);
            }
            let body: Value =
                serde_json::from_slice(&request[header_end..header_end + content_length]).unwrap();
            assert_eq!(
                body["messages"][0]["images"],
                json!(["YmVmb3Jl", "YWZ0ZXI="])
            );
            assert!(body["messages"][0]["content"]
                .as_str()
                .unwrap()
                .contains("expected effect"));
            let response = r#"{"message":{"content":"{\"effect\":\"confirmed\"}"}}"#;
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", response.len(), response).unwrap();
        });
        let messages = [ChatMessage {
            role: "user".into(),
            content: "Compare before and after; expected effect is visible.".into(),
        }];
        let result = complete_with_images(
            "ollama",
            Some(&endpoint),
            "fixture-vision-model",
            &messages,
            None,
            "YWZ0ZXI=",
            Some("YmVmb3Jl"),
            2_000,
        )
        .unwrap();
        assert!(result.contains("confirmed"));
        server.join().unwrap();
    }

    #[test]
    fn retries_one_transient_vision_failure_but_classifies_auth_and_capability_errors_as_final() {
        fn read_json_request(stream: &mut TcpStream) -> Value {
            let mut request = Vec::new();
            let mut chunk = [0_u8; 4096];
            let header_end = loop {
                let read = stream.read(&mut chunk).unwrap();
                assert_ne!(read, 0, "request ended before headers");
                request.extend_from_slice(&chunk[..read]);
                if let Some(index) = request.windows(4).position(|window| window == b"\r\n\r\n") {
                    break index + 4;
                }
            };
            let headers = String::from_utf8_lossy(&request[..header_end]).to_lowercase();
            let content_length = headers
                .lines()
                .find_map(|line| line.strip_prefix("content-length: "))
                .unwrap()
                .parse::<usize>()
                .unwrap();
            while request.len() < header_end + content_length {
                let read = stream.read(&mut chunk).unwrap();
                assert_ne!(read, 0, "request ended before body");
                request.extend_from_slice(&chunk[..read]);
            }
            serde_json::from_slice(&request[header_end..header_end + content_length]).unwrap()
        }

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut first, _) = listener.accept().unwrap();
            let first_body = read_json_request(&mut first);
            assert_eq!(first_body["messages"][0]["images"][0], "YWZ0ZXI=");
            let transient = r#"{"error":"temporary overload"}"#;
            write!(first, "HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", transient.len(), transient).unwrap();
            drop(first);

            let (mut second, _) = listener.accept().unwrap();
            let second_body = read_json_request(&mut second);
            assert_eq!(second_body["model"], "fixture-vision-model");
            let success = r#"{"message":{"content":"{\"effect\":\"confirmed\"}"}}"#;
            write!(second, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", success.len(), success).unwrap();
        });
        let messages = [ChatMessage {
            role: "user".into(),
            content: "Assess the expected visual effect.".into(),
        }];
        let result = complete_with_images(
            "ollama",
            Some(&endpoint),
            "fixture-vision-model",
            &messages,
            None,
            "YWZ0ZXI=",
            None,
            2_000,
        )
        .unwrap();
        assert!(result.contains("confirmed"));
        server.join().unwrap();

        assert!(is_retryable_vision_failure("provider request timed out"));
        assert!(is_retryable_vision_failure("provider returned HTTP 429"));
        assert!(is_retryable_vision_failure("provider returned HTTP 503"));
        assert!(!is_retryable_vision_failure("provider returned HTTP 401"));
        assert!(!is_retryable_vision_failure("provider returned HTTP 404"));
        assert!(!is_retryable_vision_failure(
            "provider returned invalid JSON"
        ));
    }

    #[test]
    fn maps_a_slow_provider_to_a_bounded_timeout_error() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                thread::sleep(Duration::from_millis(100));
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                );
            }
        });
        let messages = [ChatMessage {
            role: "user".into(),
            content: "plan".into(),
        }];

        assert_eq!(
            macro_plan_with_timeout(
                "ollama",
                Some(&endpoint),
                "fixture-model",
                &messages,
                None,
                Duration::from_millis(20),
            )
            .unwrap_err(),
            "provider request timed out"
        );
        server.join().unwrap();
    }

    #[test]
    fn sends_selected_ollama_model_and_schema_to_configured_endpoint() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut chunk = [0_u8; 4096];
            loop {
                let read = stream.read(&mut chunk).unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..read]);
                if request.windows(4).any(|window| window == b"\r\n\r\n") {
                    let header_end = request
                        .windows(4)
                        .position(|window| window == b"\r\n\r\n")
                        .unwrap()
                        + 4;
                    let headers = String::from_utf8_lossy(&request[..header_end]).to_lowercase();
                    let content_length = headers
                        .lines()
                        .find_map(|line| line.strip_prefix("content-length: "))
                        .unwrap()
                        .parse::<usize>()
                        .unwrap();
                    while request.len() < header_end + content_length {
                        let read = stream.read(&mut chunk).unwrap();
                        if read == 0 {
                            break;
                        }
                        request.extend_from_slice(&chunk[..read]);
                    }
                    break;
                }
            }
            let raw = String::from_utf8_lossy(&request);
            assert!(raw.starts_with("POST /api/chat "));
            assert!(raw
                .to_lowercase()
                .contains("authorization: bearer local-token"));
            assert!(raw.contains("gemma4:31b-cloud"));
            assert!(raw.contains("\"format\""));
            assert!(raw.contains("\"think\":false"));
            assert!(raw.contains("\"num_predict\":256"));
            assert!(raw.contains("\"temperature\":0.0"));
            let body = r#"{"message":{"content":"{\"steps\":[\"Inspect\"]}"}}"#;
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
        });
        let old_key = std::env::var("OYVYO_OLLAMA_API_KEY").ok();
        std::env::set_var("OYVYO_OLLAMA_API_KEY", "local-token");
        let messages = [ChatMessage {
            role: "user".into(),
            content: "Plan this task".into(),
        }];
        let schema = json!({"type":"object","properties":{"steps":{"type":"array"}}});
        let result = macro_plan(
            "ollama",
            Some(&endpoint),
            "gemma4:31b-cloud",
            &messages,
            Some(&schema),
        );
        if let Some(key) = old_key {
            std::env::set_var("OYVYO_OLLAMA_API_KEY", key);
        } else {
            std::env::remove_var("OYVYO_OLLAMA_API_KEY");
        }
        assert!(result.unwrap().contains("steps"));
        server.join().unwrap();
    }
}
