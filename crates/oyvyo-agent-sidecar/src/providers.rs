//! Model adapters. Provider credentials are read from the sidecar's private
//! process environment and never travel through the JSONL protocol.
use crate::model_runtime::ChatMessage;
use serde_json::{json, Value};
use std::time::Duration;

const PROVIDER_TIMEOUT: Duration = Duration::from_secs(45);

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
        "format": schema.cloned().unwrap_or(Value::Null)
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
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
