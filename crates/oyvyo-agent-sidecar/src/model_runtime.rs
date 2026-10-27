use serde::Serialize;
use serde_json::{json, Value};
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const TEXT_MODEL_FILE: &str = "qwen2.5-0.5b-instruct-q4_k_m.gguf";
const VISION_MODEL_FILE: &str = "showui-2b-q4_k_m.gguf";
const VISION_PROJECTOR_FILE: &str = "mmproj-Qwen2-VL-2B-Instruct-f16.gguf";
const SERVER_START_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_MODEL_RESPONSE_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LocalModel {
    Reasoning,
    Vision,
}

impl LocalModel {
    pub fn parse(value: &str) -> Result<Self, String> {
        match value {
            "qwen2.5-0.5b" => Ok(Self::Reasoning),
            "showui-2b" => Ok(Self::Vision),
            _ => Err("unsupported local model id".into()),
        }
    }

    fn model_file(self) -> &'static str {
        match self {
            Self::Reasoning => TEXT_MODEL_FILE,
            Self::Vision => VISION_MODEL_FILE,
        }
    }

    fn projector_file(self) -> Option<&'static str> {
        match self {
            Self::Reasoning => None,
            Self::Vision => Some(VISION_PROJECTOR_FILE),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Reasoning => "qwen2.5-0.5b",
            Self::Vision => "showui-2b",
        }
    }
}

#[derive(Clone, Debug, serde::Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

struct LlamaWorker {
    child: Child,
    endpoint: String,
    api_key: String,
    model: LocalModel,
}

impl LlamaWorker {
    fn launch(model: LocalModel, models_dir: &Path, executable: &Path) -> Result<Self, String> {
        let executable = std::fs::canonicalize(executable)
            .map_err(|_| "bundled llama.cpp runtime is missing".to_string())?;
        if !executable.is_file() {
            return Err("bundled llama.cpp runtime is missing".into());
        }
        let models_dir = std::fs::canonicalize(models_dir)
            .map_err(|_| "application model directory is missing".to_string())?;
        if !models_dir.is_dir() {
            return Err("application model path is not a directory".into());
        }
        let model_path = model_artifact_path(&models_dir, model.model_file())?;
        let projector_path = model
            .projector_file()
            .map(|name| model_artifact_path(&models_dir, name))
            .transpose()?;
        if let Some(path) = &projector_path {
            if !path.is_file() {
                return Err(format!(
                    "vision projector artifact is missing: {}",
                    VISION_PROJECTOR_FILE
                ));
            }
        }

        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| error.to_string())?;
        let port = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .port();
        drop(listener);

        let api_key = private_token();
        let mut command = Command::new(executable);
        command
            .arg("--model")
            .arg(&model_path)
            .args(["--host", "127.0.0.1", "--port"])
            .arg(port.to_string())
            .args(["--api-key"])
            .arg(&api_key)
            .args(["--ctx-size", "8192", "--parallel", "1", "--jinja"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            // Keep each worker's CPU and inference concurrency bounded. Model
            // loads are also serialized by the sidecar's request loop.
            .env("LLAMA_ARG_THREADS", "2")
            // Provider credentials belong only to the sidecar's HTTPS adapter;
            // never inherit them into the local llama.cpp worker environment.
            .env_remove("OYVYO_OLLAMA_API_KEY")
            .env_remove("OYVYO_ANTHROPIC_API_KEY")
            .env_remove("OYVYO_GEMINI_API_KEY");
        if model == LocalModel::Vision {
            // llama.cpp's Qwen-VL path otherwise assigns too few image tokens
            // for the fine-grained screen grounding this model is used for.
            command.args(["--image-min-tokens", "1024"]);
        }
        if let Some(path) = projector_path {
            command.arg("--mmproj").arg(path);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("could not start bundled llama.cpp runtime: {error}"))?;
        let endpoint = format!("http://127.0.0.1:{port}");
        let deadline = SystemTime::now() + SERVER_START_TIMEOUT;
        while SystemTime::now() < deadline {
            if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
                return Err(format!(
                    "llama.cpp worker exited before readiness ({status})"
                ));
            }
            if health_check(&endpoint, &api_key).unwrap_or(false) {
                return Ok(Self {
                    child,
                    endpoint,
                    api_key,
                    model,
                });
            }
            thread::sleep(Duration::from_millis(250));
        }
        let mut child = child;
        let _ = child.kill();
        let _ = child.wait();
        Err("timed out waiting for bundled llama.cpp worker".into())
    }

    fn complete(
        &mut self,
        messages: &[ChatMessage],
        image: Option<&str>,
        prompt: Option<&str>,
        format: Option<&str>,
        schema: Option<&serde_json::Value>,
        max_tokens: Option<u32>,
        temperature: Option<f32>,
        cancelled: Option<&AtomicBool>,
        vision_mode: Option<&str>,
    ) -> Result<String, String> {
        if self
            .child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_some()
        {
            return Err("local model worker exited".into());
        }
        let messages = if let (Some(image), Some(prompt)) = (image, prompt) {
            let system_prompt = if vision_mode == Some("grounding") {
                "Based on the screenshot of the page, I give a text description and you give its corresponding location. The coordinate represents a clickable location [x, y] for an element, which is a relative coordinate on the screenshot, scaled to a range from 0 to 1."
            } else {
                "You are a visual assistant for a web browser. Use only visible evidence from the screenshot. Follow the user's requested response format exactly, and say when the screenshot does not provide enough evidence."
            };
            json!([{"role":"user","content":[
                {"type":"text","text":system_prompt},
                {"type":"image_url","image_url":{"url":format!("data:image/png;base64,{image}")}},
                {"type":"text","text":prompt}
            ]}])
        } else {
            serde_json::to_value(messages).map_err(|error| error.to_string())?
        };
        let mut body = json!({
            "model": self.model.label(),
            "messages": messages,
            "temperature": temperature.unwrap_or(0.0),
            "max_tokens": max_tokens.unwrap_or(if image.is_some() { 256 } else { 512 }),
            "stream": false
        });
        if let Some(schema) = schema {
            body["response_format"] = json!({
                "type": "json_schema",
                "json_schema": { "name": "oyvyo_response", "strict": true, "schema": schema }
            });
        } else if format == Some("json") {
            body["response_format"] = json!({"type": "json_object"});
        }
        let response = http_json_request(
            &self.endpoint,
            &self.api_key,
            "/v1/chat/completions",
            &body,
            // Multimodal inference can take longer than text generation on
            // CPU-only or virtualized Metal hosts. The sidecar's image request
            // deadline is 240 seconds, so keep the local HTTP read timeout in
            // step with that contract instead of returning an OS timeout at 90s.
            if image.is_some() {
                Duration::from_secs(240)
            } else {
                Duration::from_secs(90)
            },
            cancelled,
        )?;
        response["choices"][0]["message"]["content"]
            .as_str()
            .map(ToOwned::to_owned)
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| "local model returned no text".into())
    }

    fn stop(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

impl Drop for LlamaWorker {
    fn drop(&mut self) {
        self.stop();
    }
}

#[derive(Default)]
pub struct ModelRuntime {
    reasoning: Option<LlamaWorker>,
    vision: Option<LlamaWorker>,
}

impl ModelRuntime {
    pub fn load(&mut self, model: LocalModel) -> Result<(), String> {
        let slot = match model {
            LocalModel::Reasoning => &mut self.reasoning,
            LocalModel::Vision => &mut self.vision,
        };
        let worker_running = match slot.as_mut() {
            Some(worker) => worker
                .child
                .try_wait()
                .map_err(|error| error.to_string())?
                .is_none(),
            None => false,
        };
        if worker_running {
            return Ok(());
        }
        *slot = None;
        let models_dir = std::env::var_os("OYVYO_MODELS_DIR")
            .map(PathBuf::from)
            .ok_or_else(|| "application model directory is not configured".to_string())?;
        let executable = std::env::var_os("OYVYO_LLAMA_SERVER")
            .map(PathBuf::from)
            .ok_or_else(|| "bundled llama.cpp executable is not configured".to_string())?;
        *slot = Some(LlamaWorker::launch(model, &models_dir, &executable)?);
        Ok(())
    }

    pub fn unload(&mut self, model: LocalModel) {
        match model {
            LocalModel::Reasoning => self.reasoning = None,
            LocalModel::Vision => self.vision = None,
        }
    }

    pub fn chat(
        &mut self,
        messages: &[ChatMessage],
        format: Option<&str>,
        schema: Option<&serde_json::Value>,
        max_tokens: Option<u32>,
        temperature: Option<f32>,
    ) -> Result<String, String> {
        self.reasoning
            .as_mut()
            .ok_or_else(|| "reasoning model is not loaded".to_string())?
            .complete(
                messages,
                None,
                None,
                format,
                schema,
                max_tokens,
                temperature,
                None,
                None,
            )
    }

    pub fn chat_cancellable(
        &mut self,
        messages: &[ChatMessage],
        format: Option<&str>,
        schema: Option<&serde_json::Value>,
        max_tokens: Option<u32>,
        temperature: Option<f32>,
        cancelled: &AtomicBool,
    ) -> Result<String, String> {
        if cancelled.load(Ordering::Relaxed) {
            return Err("model inference cancelled".into());
        }
        self.reasoning
            .as_mut()
            .ok_or_else(|| "reasoning model is not loaded".to_string())?
            .complete(
                messages,
                None,
                None,
                format,
                schema,
                max_tokens,
                temperature,
                Some(cancelled),
                None,
            )
    }

    pub fn analyze_image(
        &mut self,
        image: &str,
        prompt: &str,
        mode: &str,
    ) -> Result<String, String> {
        self.vision
            .as_mut()
            .ok_or_else(|| "visual model is not loaded".to_string())?
            .complete(
                &[],
                Some(image),
                Some(prompt),
                None,
                None,
                Some(256),
                Some(0.0),
                None,
                Some(mode),
            )
    }
}

fn private_token() -> String {
    let state = RandomState::new();
    let mut hasher = state.build_hasher();
    hasher.write_u128(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos(),
    );
    hasher.write_u32(std::process::id());
    format!("oyvyo-{:016x}", hasher.finish())
}

fn connect_tcp(
    address: &str,
    timeout: Duration,
    cancelled: Option<&AtomicBool>,
) -> Result<TcpStream, String> {
    let started = std::time::Instant::now();
    loop {
        if cancelled.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            return Err("model inference cancelled".into());
        }
        match TcpStream::connect(address) {
            Ok(stream) => return Ok(stream),
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::Interrupted
                ) && started.elapsed() < timeout =>
            {
                thread::sleep(Duration::from_millis(20));
            }
            Err(error) => return Err(error.to_string()),
        }
    }
}

fn health_check(endpoint: &str, api_key: &str) -> Result<bool, String> {
    let address = endpoint
        .strip_prefix("http://")
        .ok_or("invalid local endpoint")?;
    let mut stream = connect_tcp(address, Duration::from_secs(1), None)?;
    stream
        .set_read_timeout(Some(Duration::from_secs(1)))
        .map_err(|error| error.to_string())?;
    stream.write_all(format!(
        "GET /health HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {api_key}\r\nConnection: close\r\n\r\n"
    ).as_bytes()).map_err(|error| error.to_string())?;
    let mut response = Vec::new();
    stream
        .read_to_end(&mut response)
        .map_err(|error| error.to_string())?;
    Ok(response.starts_with(b"HTTP/1.1 200") || response.starts_with(b"HTTP/1.0 200"))
}

fn http_json_request(
    endpoint: &str,
    api_key: &str,
    route: &str,
    body: &Value,
    timeout: Duration,
    cancelled: Option<&AtomicBool>,
) -> Result<Value, String> {
    let address = endpoint
        .strip_prefix("http://")
        .ok_or("invalid local endpoint")?;
    let encoded = serde_json::to_vec(body).map_err(|error| error.to_string())?;
    let mut stream = connect_tcp(address, timeout, cancelled)?;
    stream
        .set_read_timeout(Some(if cancelled.is_some() {
            Duration::from_millis(200)
        } else {
            timeout
        }))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(timeout))
        .map_err(|error| error.to_string())?;
    write!(stream,
        "POST {route} HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {api_key}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        encoded.len(),
    ).map_err(|error| error.to_string())?;
    stream
        .write_all(&encoded)
        .map_err(|error| error.to_string())?;
    let mut response = Vec::new();
    if let Some(cancelled) = cancelled {
        let mut chunk = [0_u8; 8192];
        loop {
            if cancelled.load(Ordering::Relaxed) {
                return Err("model inference cancelled".into());
            }
            match stream.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => {
                    if response.len().saturating_add(read) > MAX_MODEL_RESPONSE_BYTES {
                        return Err("llama.cpp response exceeded the 16 MiB limit".into());
                    }
                    response.extend_from_slice(&chunk[..read]);
                }
                Err(error)
                    if matches!(
                        error.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) =>
                {
                    continue;
                }
                Err(error) => return Err(error.to_string()),
            }
        }
    } else {
        let mut reader = BufReader::new(stream);
        let mut headers = Vec::new();
        loop {
            let mut line = Vec::new();
            let read = reader
                .read_until(b'\n', &mut line)
                .map_err(|error| error.to_string())?;
            if read == 0 {
                return Err("llama.cpp returned an incomplete HTTP response".into());
            }
            if headers.len().saturating_add(read) > 64 * 1024 {
                return Err("llama.cpp response headers exceeded the 64 KiB limit".into());
            }
            headers.extend_from_slice(&line);
            if line == b"\r\n" {
                break;
            }
        }
        let declared_length = std::str::from_utf8(&headers).ok().and_then(|headers| {
            headers.lines().find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse::<usize>().ok())
                    .flatten()
            })
        });
        if declared_length.is_some_and(|length| length > MAX_MODEL_RESPONSE_BYTES) {
            return Err("llama.cpp response exceeded the 16 MiB limit".into());
        }
        response.extend_from_slice(&headers);
        reader
            .take((MAX_MODEL_RESPONSE_BYTES + 1) as u64 - response.len() as u64)
            .read_to_end(&mut response)
            .map_err(|error| error.to_string())?;
        if response.len() > MAX_MODEL_RESPONSE_BYTES {
            return Err("llama.cpp response exceeded the 16 MiB limit".into());
        }
    }
    let boundary = response
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .ok_or_else(|| "llama.cpp returned an invalid HTTP response".to_string())?;
    let headers = std::str::from_utf8(&response[..boundary]).map_err(|error| error.to_string())?;
    let status = headers.lines().next().unwrap_or_default();
    let payload = &response[boundary + 4..];
    if !status.contains(" 200 ") {
        let message = String::from_utf8_lossy(payload);
        return Err(format!(
            "llama.cpp request failed ({status}): {}",
            message.chars().take(400).collect::<String>()
        ));
    }
    serde_json::from_slice(payload)
        .map_err(|error| format!("invalid llama.cpp JSON response: {error}"))
}

fn model_artifact_path(models_dir: &Path, filename: &str) -> Result<PathBuf, String> {
    let mut components = Path::new(filename).components();
    if !matches!(components.next(), Some(std::path::Component::Normal(_)))
        || components.next().is_some()
    {
        return Err("model artifact name is not a single safe path component".into());
    }
    let artifact = std::fs::canonicalize(models_dir.join(filename))
        .map_err(|_| format!("model artifact is missing: {filename}"))?;
    if !artifact.starts_with(models_dir) || !artifact.is_file() {
        return Err(format!(
            "model artifact escapes the managed model directory: {filename}"
        ));
    }
    Ok(artifact)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_fixed_catalog_models_can_be_loaded() {
        assert_eq!(
            LocalModel::parse("qwen2.5-0.5b").unwrap(),
            LocalModel::Reasoning
        );
        assert_eq!(LocalModel::parse("showui-2b").unwrap(), LocalModel::Vision);
        assert!(LocalModel::parse("../../secrets").is_err());
    }

    #[test]
    fn model_artifacts_must_resolve_inside_the_managed_directory() {
        let root = std::env::temp_dir().join(format!(
            "oyvyo-model-path-test-{}-{}",
            std::process::id(),
            now_millis_for_test()
        ));
        let managed = root.join("models");
        let outside = root.join("outside.gguf");
        std::fs::create_dir_all(&managed).unwrap();
        std::fs::write(&managed.join(TEXT_MODEL_FILE), b"model").unwrap();
        std::fs::write(&outside, b"secret").unwrap();

        let canonical_managed = std::fs::canonicalize(&managed).unwrap();
        assert!(model_artifact_path(&canonical_managed, TEXT_MODEL_FILE).is_ok());
        assert!(model_artifact_path(&canonical_managed, "../outside.gguf").is_err());

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, managed.join("escaped.gguf")).unwrap();
            assert!(model_artifact_path(&canonical_managed, "escaped.gguf").is_err());
        }
        let _ = std::fs::remove_dir_all(root);
    }

    fn now_millis_for_test() -> u128 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    }

    #[test]
    fn completion_posts_bounded_json_to_a_local_worker() {
        use std::io::{BufRead, BufReader};
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let worker = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut request_line = String::new();
            reader.read_line(&mut request_line).unwrap();
            assert!(request_line.starts_with("POST /v1/chat/completions"));
            let mut content_length = 0;
            loop {
                let mut header = String::new();
                reader.read_line(&mut header).unwrap();
                if header == "\r\n" {
                    break;
                }
                if let Some(value) = header.to_ascii_lowercase().strip_prefix("content-length: ") {
                    content_length = value.trim().parse::<usize>().unwrap();
                }
            }
            let mut body = vec![0; content_length];
            reader.read_exact(&mut body).unwrap();
            let request: Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(request["model"], "qwen2.5-0.5b");
            assert_eq!(request["messages"][0]["content"], "hello");
            let response = br#"{"choices":[{"message":{"content":"hi"}}]}"#;
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                response.len()
            )
            .unwrap();
            stream.write_all(response).unwrap();
        });
        let body = json!({
            "model": "qwen2.5-0.5b",
            "messages": [{"role":"user","content":"hello"}],
            "stream": false
        });
        let result = http_json_request(
            &format!("http://{address}"),
            "test-key",
            "/v1/chat/completions",
            &body,
            Duration::from_secs(2),
            None,
        )
        .unwrap();
        worker.join().unwrap();
        assert_eq!(result["choices"][0]["message"]["content"], "hi");
    }

    #[test]
    fn rejects_worker_responses_above_the_memory_budget() {
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let worker = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0_u8; 1024];
            let _ = stream.read(&mut request);
            let body_length = MAX_MODEL_RESPONSE_BYTES + 1;
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {body_length}\r\nConnection: close\r\n\r\n"
            )
            .unwrap();
            let chunk = [b'x'; 8192];
            let mut remaining = body_length;
            while remaining > 0 {
                let length = remaining.min(chunk.len());
                if stream.write_all(&chunk[..length]).is_err() {
                    break;
                }
                remaining -= length;
            }
        });

        let error = http_json_request(
            &endpoint,
            "test-token",
            "/v1/chat/completions",
            &json!({"model":"test"}),
            Duration::from_secs(5),
            None,
        )
        .unwrap_err();
        assert!(
            error.contains("16 MiB limit"),
            "unexpected oversized response error: {error}"
        );
        worker.join().unwrap();
    }

    #[test]
    fn cancellable_completion_closes_a_stalled_local_response_promptly() {
        use std::io::{BufRead, BufReader};
        use std::net::TcpListener;
        use std::sync::atomic::AtomicBool;
        use std::sync::Arc;

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted_tx, accepted_rx) = std::sync::mpsc::channel();
        let worker = thread::spawn(move || {
            let deadline = std::time::Instant::now() + Duration::from_secs(2);
            let (mut stream, _) = loop {
                match listener.accept() {
                    Ok(connection) => break connection,
                    Err(error)
                        if error.kind() == std::io::ErrorKind::WouldBlock
                            && std::time::Instant::now() < deadline =>
                    {
                        thread::sleep(Duration::from_millis(10));
                    }
                    Err(error) => panic!("test client did not connect: {error}"),
                }
            };
            accepted_tx.send(()).unwrap();
            let mut request = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut request)
                .unwrap();
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 1000\r\nConnection: close\r\n\r\n")
                .unwrap();
            thread::sleep(Duration::from_millis(350));
        });
        let cancelled = Arc::new(AtomicBool::new(false));
        let signal = Arc::clone(&cancelled);
        let canceller = thread::spawn(move || {
            accepted_rx
                .recv_timeout(Duration::from_secs(2))
                .expect("test server did not accept the client before cancellation");
            thread::sleep(Duration::from_millis(40));
            signal.store(true, Ordering::Relaxed);
        });
        let started = std::time::Instant::now();
        let result = http_json_request(
            &format!("http://{address}"),
            "test-key",
            "/v1/chat/completions",
            &json!({"model":"qwen2.5-0.5b","messages":[]}),
            Duration::from_secs(2),
            Some(&cancelled),
        );
        assert_eq!(result.unwrap_err(), "model inference cancelled");
        assert!(started.elapsed() < Duration::from_millis(300));
        canceller.join().unwrap();
        worker.join().unwrap();
    }
}
