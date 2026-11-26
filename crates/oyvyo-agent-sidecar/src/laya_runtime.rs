//! Rust implementation of the pinned Laya `systemOne` ONNX contract.
//!
//! The preprocessing and probability calibration intentionally mirror
//! `@receptron/laya` 0.1.2 so we can compare both runtimes against the same
//! verified bundle before moving lifecycle and downloads into this process.

use ort::{
    environment::Environment,
    session::{RunOptions, Session},
    value::Tensor,
};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{BufReader, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    sync::{Arc, OnceLock},
    time::Instant,
};
use tokenizers::Tokenizer;

const MODEL_ID: &str = "laya-english";
const REVISION: &str = "68f27dfe5a27a54fb2b1fefc432f43f972e90868";
const MAX_LEN: usize = 512;
const HEAD_MAX_LEN: usize = 192;
const MASK_TOKEN: &str = "[MASK]";

const ARTIFACTS: &[(&str, u64, &str)] = &[
    (
        "laya.onnx",
        3_807_291,
        "a874eb254b58b0fcb1e7ad56fbb188c29d64e08c9a46b689433e1f52c66dba1e",
    ),
    (
        "laya.onnx.data",
        1_685_258_240,
        "487746363a8da57bcadb4345352997d22a0fb90d70aa22c6856668d023242aba",
    ),
    (
        "laya_config.json",
        369,
        "5049005dc6ae3ca5e82cc7d85c421357d5c543817300c8e8c5281ddbc69bb561",
    ),
    (
        "tokenizer/tokenizer.json",
        3_583_228,
        "6c8aaa9a542084f2457eab775d4eeb51f92a70c0fd9de28d5edb0ddec3c08d30",
    ),
    (
        "tokenizer/tokenizer_config.json",
        308,
        "50044de60daaa73df97d262e15a40d4faf0160e7d742df64b377877a1320dd12",
    ),
];

/// Download and atomically install the pinned model bundle if any artifact is
/// absent or corrupt. This runs only on the sidecar's background Laya worker.
pub fn ensure_bundle_download(
    model_dir: &Path,
    cancelled: &AtomicBool,
    mut progress: impl FnMut(&str, u64, u64),
) -> Result<(), String> {
    if verify_bundle(model_dir).is_ok() {
        return Ok(());
    }
    for (relative, expected_size, expected_hash) in ARTIFACTS {
        if cancelled.load(Ordering::Relaxed) {
            return Err("Laya preparation canceled".into());
        }
        let destination = model_dir.join(relative);
        if verify_artifact(&destination, *expected_size, expected_hash).is_ok() {
            continue;
        }
        let parent = destination
            .parent()
            .ok_or_else(|| "Invalid Laya artifact path".to_string())?;
        fs::create_dir_all(parent)
            .map_err(|error| format!("Unable to create Laya cache directory: {error}"))?;
        let url =
            format!("https://huggingface.co/receptron/laya-onnx/resolve/{REVISION}/{relative}");
        let mut response = reqwest::blocking::Client::builder()
            .user_agent("OyvyoBrowser/0.1 LayaModelManager")
            .build()
            .map_err(|error| format!("Unable to create model downloader: {error}"))?
            .get(url)
            .send()
            .and_then(reqwest::blocking::Response::error_for_status)
            .map_err(|error| format!("Unable to download Laya artifact {relative}: {error}"))?;
        if response
            .content_length()
            .is_some_and(|length| length != *expected_size)
        {
            return Err(format!(
                "Unexpected Laya artifact size from server: {relative}"
            ));
        }
        let temp = destination.with_extension(format!("part-{}", std::process::id()));
        remove_stale_parts(&destination)?;
        let mut pending = PendingArtifact::new(temp.clone());
        let mut file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&temp)
            .map_err(|error| format!("Unable to create temporary Laya artifact: {error}"))?;
        let mut hasher = Sha256::new();
        let mut total = 0_u64;
        progress(relative, 0, *expected_size);
        let mut buffer = [0_u8; 1024 * 1024];
        loop {
            if cancelled.load(Ordering::Relaxed) {
                return Err("Laya preparation canceled".into());
            }
            let count = response
                .read(&mut buffer)
                .map_err(|error| format!("Laya download interrupted ({relative}): {error}"))?;
            if count == 0 {
                break;
            }
            total = total.saturating_add(count as u64);
            if total > *expected_size {
                return Err(format!("Laya artifact exceeds pinned size: {relative}"));
            }
            hasher.update(&buffer[..count]);
            file.write_all(&buffer[..count])
                .map_err(|error| format!("Unable to save Laya artifact: {error}"))?;
            progress(relative, total, *expected_size);
        }
        file.sync_all()
            .map_err(|error| format!("Unable to flush Laya artifact: {error}"))?;
        let digest = format!("{:x}", hasher.finalize());
        if total != *expected_size || digest != *expected_hash {
            return Err(format!("Laya artifact size/hash mismatch: {relative}"));
        }
        fs::rename(&temp, &destination)
            .map_err(|error| format!("Unable to activate verified Laya artifact: {error}"))?;
        pending.commit();
    }
    verify_bundle(model_dir)
}

struct PendingArtifact {
    path: PathBuf,
    committed: bool,
}

impl PendingArtifact {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            committed: false,
        }
    }
    fn commit(&mut self) {
        self.committed = true;
    }
}

impl Drop for PendingArtifact {
    fn drop(&mut self) {
        if !self.committed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn remove_stale_parts(destination: &Path) -> Result<(), String> {
    let parent = destination
        .parent()
        .ok_or_else(|| "Invalid Laya artifact path".to_string())?;
    let prefix = format!(
        "{}.part-",
        destination
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("")
    );
    let entries = match fs::read_dir(parent) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
    };
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        if entry.file_name().to_string_lossy().starts_with(&prefix) {
            let _ = fs::remove_file(entry.path());
        }
    }
    Ok(())
}

#[cfg(test)]
thread_local! { static RUN_ENTERED: std::cell::RefCell<Option<std::sync::mpsc::Sender<()>>> = const { std::cell::RefCell::new(None) }; }

static ORT_INIT: OnceLock<Result<(PathBuf, Environment), String>> = OnceLock::new();

#[derive(Debug, Clone, Copy)]
struct SpecialIds {
    cls: i64,
    sep: i64,
    mask: i64,
    pad: i64,
}

#[derive(Debug, Clone)]
struct QuestionItem {
    key: String,
    kind: QuestionKind,
    instructions: String,
    options: Vec<(String, Option<String>)>,
    state: Value,
    qtype: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum QuestionKind {
    Choice,
    Score,
    Noul,
}

#[derive(Debug)]
pub struct LayaModel {
    session: Session,
    tokenizer: Tokenizer,
    ids: SpecialIds,
    revision: &'static str,
    config: Value,
}

impl LayaModel {
    pub fn load(
        model_dir: impl AsRef<Path>,
        runtime_library: impl AsRef<Path>,
    ) -> Result<Self, String> {
        let model_dir = model_dir.as_ref();
        verify_laya_dir_path(model_dir)?;
        verify_bundle(model_dir)?;
        initialize_onnx_runtime(runtime_library.as_ref())?;

        let tokenizer_path = model_dir.join("tokenizer/tokenizer.json");
        let tokenizer = Tokenizer::from_file(&tokenizer_path)
            .map_err(|error| format!("Unable to load Laya tokenizer: {error}"))?;
        let special_id = |token: &str| {
            tokenizer
                .token_to_id(token)
                .map(i64::from)
                .ok_or_else(|| format!("Laya tokenizer is missing special token {token}"))
        };
        let ids = SpecialIds {
            cls: special_id("[CLS]")?,
            sep: special_id("[SEP]")?,
            mask: special_id(MASK_TOKEN)?,
            pad: special_id("[PAD]")?,
        };
        let config_path = model_dir.join("laya_config.json");
        let config: Value = serde_json::from_slice(
            &std::fs::read(&config_path)
                .map_err(|error| format!("Unable to read Laya config: {error}"))?,
        )
        .map_err(|error| format!("Invalid Laya config JSON: {error}"))?;
        if config.get("max_len").and_then(Value::as_u64) != Some(MAX_LEN as u64)
            || config.get("head_max_len").and_then(Value::as_u64) != Some(HEAD_MAX_LEN as u64)
        {
            return Err("Pinned Laya model has unsupported sequence limits".into());
        }

        let model_path = model_dir.join("laya.onnx");
        let environment = initialize_onnx_runtime(runtime_library.as_ref())?;
        let mut builder = Session::builder(environment)
            .map_err(|error| format!("Unable to create ONNX session: {error}"))?;
        builder = builder
            .with_intra_threads(2)
            .map_err(|error| format!("Unable to bound ONNX intra-op threads: {error}"))?;
        builder = builder
            .with_inter_threads(1)
            .map_err(|error| format!("Unable to bound ONNX inter-op threads: {error}"))?;
        let session = builder
            .commit_from_file(model_path)
            .map_err(|error| format!("Unable to load pinned Laya ONNX model: {error}"))?;

        Ok(Self {
            session,
            tokenizer,
            ids,
            revision: REVISION,
            config,
        })
    }

    /// Runs multiple typed questions in a single ONNX inference, as Laya does.
    #[cfg(test)]
    pub fn system_one(&mut self, state: &Value, questions: &Value) -> Result<Value, String> {
        self.system_one_controlled(
            state,
            questions,
            &Arc::new(crate::laya_request::RunControl::default()),
        )
    }

    pub fn system_one_controlled(
        &mut self,
        state: &Value,
        questions: &Value,
        control: &Arc<crate::laya_request::RunControl>,
    ) -> Result<Value, String> {
        if control.is_retired() {
            return Err("Laya decision cancelled".into());
        }
        let question_map = questions
            .as_object()
            .ok_or_else(|| "Laya questions must be a JSON object".to_string())?;
        if question_map.is_empty() || question_map.len() > 8 {
            return Err("Laya requires between 1 and 8 typed questions per call".into());
        }

        let mut items = Vec::with_capacity(question_map.len());
        for (key, question) in question_map {
            let (kind, instructions, options) = parse_question(question)?;
            items.push(QuestionItem {
                key: key.clone(),
                kind,
                instructions,
                options,
                state: state.clone(),
                qtype: match kind {
                    QuestionKind::Choice => 0,
                    QuestionKind::Score => 1,
                    QuestionKind::Noul => 2,
                },
            });
        }

        let encoded = items
            .iter()
            .map(|item| self.build_sequence(item))
            .collect::<Result<Vec<_>, _>>()?;
        let sequence_len = encoded.iter().map(|item| item.ids.len()).max().unwrap_or(0);
        let option_count = encoded
            .iter()
            .map(|item| item.markers.len())
            .max()
            .unwrap_or(0);
        if sequence_len == 0 || option_count == 0 {
            return Err("Laya produced an empty model input".into());
        }
        let temperatures = items
            .iter()
            .zip(encoded.iter())
            .map(|(item, encoded_item)| self.temperature(item.qtype, encoded_item.markers.len()))
            .collect::<Result<Vec<_>, _>>()?;

        let batch = encoded.len();
        let mut input_ids = vec![self.ids.pad; batch * sequence_len];
        let mut attention = vec![0_i64; batch * sequence_len];
        let mut marker_pos = vec![0_i64; batch * option_count];
        let mut marker_mask = vec![false; batch * option_count];
        let mut qtypes = Vec::with_capacity(batch);
        let mut input_tokens = 0_usize;
        for (row, encoded_item) in encoded.iter().enumerate() {
            input_tokens += encoded_item.ids.len();
            for (column, token) in encoded_item.ids.iter().enumerate() {
                input_ids[row * sequence_len + column] = *token;
                attention[row * sequence_len + column] = 1;
            }
            for (column, marker) in encoded_item.markers.iter().enumerate() {
                marker_pos[row * option_count + column] = *marker as i64;
                marker_mask[row * option_count + column] = true;
            }
            qtypes.push(items[row].qtype);
        }

        let input_ids = Tensor::from_array(([batch, sequence_len], input_ids))
            .map_err(|error| format!("Unable to build Laya input_ids tensor: {error}"))?;
        let attention = Tensor::from_array(([batch, sequence_len], attention))
            .map_err(|error| format!("Unable to build Laya attention tensor: {error}"))?;
        let marker_pos = Tensor::from_array(([batch, option_count], marker_pos))
            .map_err(|error| format!("Unable to build Laya marker_pos tensor: {error}"))?;
        let marker_mask = Tensor::from_array(([batch, option_count], marker_mask))
            .map_err(|error| format!("Unable to build Laya marker_mask tensor: {error}"))?;
        let qtypes = Tensor::from_array(([batch], qtypes))
            .map_err(|error| format!("Unable to build Laya qtype tensor: {error}"))?;

        let run_options =
            Arc::new(RunOptions::new().map_err(|_| "Laya native run options are unavailable")?);
        let terminate = Arc::clone(&run_options);
        let _registration =
            control.register(Arc::new(move || terminate.terminate().map_err(|_| ())))?;
        #[cfg(test)]
        RUN_ENTERED.with(|hook| {
            if let Some(notify) = hook.borrow_mut().take() {
                let _ = notify.send(());
            }
        });
        let started = Instant::now();
        let outputs = self
            .session
            .run_with_options(
                ort::inputs! {
                    "input_ids" => input_ids,
                    "attention_mask" => attention,
                    "marker_pos" => marker_pos,
                    "marker_mask" => marker_mask,
                    "qtype" => qtypes,
                },
                &*run_options,
            )
            .map_err(|error| format!("Laya ONNX inference failed: {error}"))?;
        let (logit_shape, logits) = outputs
            .get("logits")
            .ok_or_else(|| "Laya ONNX output is missing logits".to_string())?
            .try_extract_tensor::<f32>()
            .map_err(|error| format!("Laya logits output has the wrong type: {error}"))?;
        let (act_shape, act_probs) = outputs
            .get("act_probs")
            .ok_or_else(|| "Laya ONNX output is missing act_probs".to_string())?
            .try_extract_tensor::<f32>()
            .map_err(|error| format!("Laya act_probs output has the wrong type: {error}"))?;
        if logit_shape.len() != 2
            || logit_shape[0] != batch as i64
            || logit_shape[1] != option_count as i64
            || act_shape.is_empty()
            || act_shape[0] != batch as i64
        {
            return Err("Laya ONNX returned unexpected output dimensions".into());
        }
        let act_width = if act_shape.len() > 1 {
            act_shape[1] as usize
        } else {
            1
        };
        let mut answers = Map::new();
        for (row, (item, encoded_item)) in items.iter().zip(encoded.iter()).enumerate() {
            let count = encoded_item.markers.len();
            let start = row * option_count;
            let probabilities = softmax(&logits[start..start + count], temperatures[row]);
            let confidence = round4(confidence_from_probs(&probabilities));
            let action_probability = act_probs[row * act_width];
            let answer = match item.kind {
                QuestionKind::Choice => {
                    let best = probabilities
                        .iter()
                        .enumerate()
                        .max_by(|(_, a), (_, b)| a.total_cmp(b))
                        .map(|(index, _)| index)
                        .unwrap_or(0);
                    let choice = &item.options[best].0;
                    let distribution: Map<String, Value> = item
                        .options
                        .iter()
                        .zip(probabilities.iter())
                        .map(|((key, _), probability)| (key.clone(), json!(round4(*probability))))
                        .collect();
                    json!({
                        "type": "choice",
                        "choice": choice,
                        "probabilities": distribution,
                        "confidence": confidence,
                        "rl_agent": { "act_probability": action_probability },
                    })
                }
                QuestionKind::Score => {
                    let score = probabilities
                        .iter()
                        .enumerate()
                        .map(|(index, probability)| index as f32 * probability)
                        .sum::<f32>();
                    let distribution: Map<String, Value> = probabilities
                        .iter()
                        .enumerate()
                        .map(|(index, probability)| {
                            (index.to_string(), json!(round4(*probability)))
                        })
                        .collect();
                    json!({
                        "type": "score",
                        "score": round4(score),
                        "distribution": distribution.values().cloned().collect::<Vec<_>>(),
                        "confidence": confidence,
                        "rl_agent": { "act_probability": action_probability },
                    })
                }
                QuestionKind::Noul => json!({
                    "type": "noul",
                    "noul": round4(*probabilities.get(1).unwrap_or(&0.0)),
                    "confidence": confidence,
                    "rl_agent": { "act_probability": action_probability },
                }),
            };
            answers.insert(item.key.clone(), answer);
        }
        Ok(json!({
            "model": "laya",
            "version": self.revision,
            "answers": answers,
            "usage": { "input_tokens": input_tokens, "output_tokens": 0 },
            "latency_ms": started.elapsed().as_secs_f64() * 1000.0,
        }))
    }

    fn build_sequence(&self, item: &QuestionItem) -> Result<EncodedQuestion, String> {
        let question_type = match item.kind {
            QuestionKind::Choice => "choice",
            QuestionKind::Score => "score",
            QuestionKind::Noul => "noul",
        };
        let scrub = |text: &str| text.replace(MASK_TOKEN, " ");
        let mut head = self.encode(&format!(
            "{question_type} question: {}",
            scrub(&item.instructions)
        ))?;
        let rendered = item
            .options
            .iter()
            .enumerate()
            .map(|(index, (key, description))| match item.kind {
                QuestionKind::Score => format!("level {index}: {key}"),
                _ => match description {
                    Some(description) if !description.is_empty() => format!("{key}: {description}"),
                    _ => key.clone(),
                },
            })
            .collect::<Vec<_>>();
        let mut options = rendered
            .iter()
            .map(|option| {
                let mut ids = vec![self.ids.mask];
                ids.extend(
                    self.encode(&format!(" {}", scrub(option)))?
                        .into_iter()
                        .take(48),
                );
                Ok(ids)
            })
            .collect::<Result<Vec<_>, String>>()?;
        let mut option_budget =
            HEAD_MAX_LEN as isize - options.iter().map(Vec::len).sum::<usize>() as isize;
        if option_budget < 16 {
            let per = ((HEAD_MAX_LEN - 16) / options.len().max(1)).max(4);
            options.iter_mut().for_each(|option| option.truncate(per));
            option_budget =
                HEAD_MAX_LEN as isize - options.iter().map(Vec::len).sum::<usize>() as isize;
        }
        head.truncate(head.len().min((option_budget.max(8)) as usize));

        let mut ids = vec![self.ids.cls];
        ids.extend(head);
        ids.push(self.ids.sep);
        let mut markers = Vec::with_capacity(options.len());
        for option in options {
            markers.push(ids.len());
            ids.extend(option);
        }
        ids.push(self.ids.sep);
        let room = MAX_LEN.saturating_sub(ids.len() + 1);
        ids.extend(
            self.encode(&serialize_state(&item.state)?)?
                .into_iter()
                .take(room),
        );
        ids.push(self.ids.sep);
        ids.truncate(MAX_LEN);
        markers.retain(|marker| *marker < MAX_LEN);
        if markers.len() != rendered.len() {
            return Err(format!(
                "Laya options do not fit in its token budget for question {}",
                item.key
            ));
        }
        Ok(EncodedQuestion { ids, markers })
    }

    fn encode(&self, text: &str) -> Result<Vec<i64>, String> {
        self.tokenizer
            .encode(text, false)
            .map(|encoding| encoding.get_ids().iter().map(|id| i64::from(*id)).collect())
            .map_err(|error| format!("Laya tokenization failed: {error}"))
    }

    fn temperature(&self, qtype: i64, option_count: usize) -> Result<f32, String> {
        let kind = match qtype {
            0 => "choice",
            1 => "score",
            2 => "noul",
            _ => return Err("Unsupported Laya question type".into()),
        };
        let bucket = format!("{kind}:{}", size_bucket(option_count));
        if let Some(value) = self
            .config
            .get("temperature_by_options")
            .and_then(|temperatures| temperatures.get(&bucket))
            .and_then(Value::as_f64)
        {
            return Ok(value as f32);
        }
        self.config
            .get("temperature")
            .and_then(Value::as_array)
            .and_then(|temperatures| temperatures.get(qtype as usize))
            .and_then(Value::as_f64)
            .map(|value| value as f32)
            .ok_or_else(|| format!("Pinned Laya temperature is missing for {bucket}"))
    }
}

#[derive(Debug)]
struct EncodedQuestion {
    ids: Vec<i64>,
    markers: Vec<usize>,
}

fn initialize_onnx_runtime(runtime_library: &Path) -> Result<&'static Environment, String> {
    let resolved = std::fs::canonicalize(runtime_library)
        .map_err(|error| format!("ONNX Runtime library not found: {error}"))?;
    let loaded = ORT_INIT.get_or_init(|| {
        let builder = ort::init_from(&resolved)
            .map_err(|error| format!("Unable to load ONNX Runtime library: {error}"))?;
        let environment = builder
            .build()
            .map_err(|error| format!("Unable to initialize ONNX Runtime environment: {error}"))?;
        Ok((resolved.clone(), environment))
    });
    match loaded {
        Ok((loaded_path, environment)) if loaded_path == &resolved => Ok(environment),
        Ok(_) => Err("Sidecar cannot switch ONNX Runtime libraries after initialization".into()),
        Err(error) => Err(error.clone()),
    }
}

fn verify_bundle(model_dir: &Path) -> Result<(), String> {
    for (relative, expected_size, expected_hash) in ARTIFACTS {
        verify_artifact(&model_dir.join(relative), *expected_size, expected_hash)
            .map_err(|error| format!("{error}: {relative}"))?;
    }
    Ok(())
}

fn verify_artifact(path: &Path, expected_size: u64, expected_hash: &str) -> Result<(), String> {
    let metadata = std::fs::metadata(path)
        .map_err(|error| format!("Laya artifact is unavailable: {error}"))?;
    if metadata.len() != expected_size {
        return Err("Laya artifact size mismatch".into());
    }
    if hash_file(path)? != expected_hash {
        return Err("Laya artifact SHA-256 mismatch".into());
    }
    Ok(())
}

fn hash_file(path: &Path) -> Result<String, String> {
    let file =
        File::open(path).map_err(|error| format!("Unable to read Laya artifact: {error}"))?;
    let mut reader = BufReader::new(file);
    let mut hash = Sha256::new();
    let mut buffer = [0_u8; 1024 * 1024];
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|error| format!("Unable to hash Laya artifact: {error}"))?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hash.finalize()))
}

fn parse_question(
    question: &Value,
) -> Result<(QuestionKind, String, Vec<(String, Option<String>)>), String> {
    let question = question
        .as_object()
        .ok_or_else(|| "Laya question must be an object".to_string())?;
    let kind = match question.get("type").and_then(Value::as_str) {
        Some("choice") => QuestionKind::Choice,
        Some("score") => QuestionKind::Score,
        Some("noul") => QuestionKind::Noul,
        _ => return Err("Laya question type must be choice, score, or noul".into()),
    };
    let instructions = match question.get("instructions") {
        Some(Value::String(instructions)) if !instructions.trim().is_empty() => {
            instructions.clone()
        }
        Some(value) if value.is_object() || value.is_array() => serde_json::to_string(value)
            .map_err(|error| format!("Unable to serialize Laya instructions: {error}"))?,
        _ => return Err("Laya question instructions are required".into()),
    };
    if instructions.len() > 8 * 1024 {
        return Err("Laya question instructions exceed the size limit".into());
    }
    let mut options = Vec::new();
    match kind {
        QuestionKind::Choice => {
            match question.get("options").or_else(|| question.get("criteria")) {
                Some(Value::Object(values)) => {
                    for (key, value) in values {
                        let description = match value {
                            Value::Null => None,
                            Value::String(text) => Some(text.clone()),
                            _ => {
                                return Err(
                                    "Choice option descriptions must be strings or null".into()
                                )
                            }
                        };
                        options.push((key.clone(), description));
                    }
                }
                Some(Value::Array(values)) => {
                    for value in values {
                        let label = value
                            .as_str()
                            .ok_or_else(|| "Choice option labels must be strings".to_string())?;
                        options.push((label.to_string(), None));
                    }
                }
                _ => return Err("Choice question requires an options object or array".into()),
            }
        }
        QuestionKind::Score => {
            let values = question
                .get("criteria")
                .and_then(Value::as_array)
                .ok_or_else(|| "Score question requires a criteria array".to_string())?;
            for value in values {
                options.push((
                    value
                        .as_str()
                        .ok_or_else(|| "Score criteria must be strings".to_string())?
                        .to_string(),
                    None,
                ));
            }
        }
        QuestionKind::Noul => {
            let criteria = question.get("criteria").and_then(Value::as_object);
            let false_description = criteria
                .and_then(|criteria| criteria.get("false"))
                .and_then(Value::as_str)
                .unwrap_or("no, the statement does not hold");
            let true_description = criteria
                .and_then(|criteria| criteria.get("true"))
                .and_then(Value::as_str)
                .unwrap_or("yes, the statement holds");
            options.push(("false".into(), Some(false_description.into())));
            options.push(("true".into(), Some(true_description.into())));
        }
    }
    if options.len() < 2 || options.len() > 20 {
        return Err("Laya question requires between 2 and 20 options".into());
    }
    Ok((kind, instructions, options))
}

fn serialize_state(value: &Value) -> Result<String, String> {
    match value {
        Value::String(text) => Ok(text.clone()),
        value => py_json_dumps(value),
    }
}

fn py_json_dumps(value: &Value) -> Result<String, String> {
    match value {
        Value::Null => Ok("null".into()),
        Value::Bool(value) => Ok(value.to_string()),
        Value::Number(value) => Ok(value.to_string()),
        Value::String(value) => serde_json::to_string(value)
            .map_err(|error| format!("Unable to serialize Laya state string: {error}")),
        Value::Array(values) => values
            .iter()
            .map(py_json_dumps)
            .collect::<Result<Vec<_>, _>>()
            .map(|values| format!("[{}]", values.join(", "))),
        Value::Object(values) => values
            .iter()
            .map(|(key, value)| {
                let key = serde_json::to_string(key)
                    .map_err(|error| format!("Unable to serialize Laya state key: {error}"))?;
                Ok(format!("{key}: {}", py_json_dumps(value)?))
            })
            .collect::<Result<Vec<_>, String>>()
            .map(|values| format!("{{{}}}", values.join(", "))),
    }
}

fn size_bucket(count: usize) -> &'static str {
    if count <= 2 {
        "2"
    } else if count <= 5 {
        "3-5"
    } else if count <= 10 {
        "6-10"
    } else {
        "11+"
    }
}

fn softmax(logits: &[f32], temperature: f32) -> Vec<f32> {
    let maximum = logits
        .iter()
        .map(|logit| *logit / temperature)
        .fold(f32::NEG_INFINITY, f32::max);
    let exponentials = logits
        .iter()
        .map(|logit| ((*logit / temperature) - maximum).exp())
        .collect::<Vec<_>>();
    let sum = exponentials.iter().sum::<f32>();
    exponentials.into_iter().map(|value| value / sum).collect()
}

fn confidence_from_probs(probabilities: &[f32]) -> f32 {
    if probabilities.len() < 2 {
        return 1.0;
    }
    let entropy = probabilities
        .iter()
        .map(|probability| -probability * probability.max(1e-12).ln())
        .sum::<f32>();
    1.0 - entropy / (probabilities.len() as f32).ln()
}

fn round4(value: f32) -> f32 {
    (value * 10_000.0).round() / 10_000.0
}

fn verify_laya_dir_path(path: &Path) -> Result<(), String> {
    let canonical = std::fs::canonicalize(path)
        .map_err(|error| format!("Invalid Laya model directory: {error}"))?;
    let tail = canonical.to_string_lossy();
    if !tail.contains(MODEL_ID) || !tail.contains(REVISION) {
        return Err("Laya model directory does not match the pinned model identity".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn python_json_serialization_preserves_object_order_and_spacing() {
        let value: Value = serde_json::from_str(r#"{"first":"ação","second":[1,true]}"#).unwrap();
        assert_eq!(
            py_json_dumps(&value).unwrap(),
            r#"{"first": "ação", "second": [1, true]}"#
        );
    }

    #[test]
    fn option_cardinality_uses_the_checkpoint_temperature_bucket() {
        assert_eq!(size_bucket(2), "2");
        assert_eq!(size_bucket(4), "3-5");
        assert_eq!(size_bucket(9), "6-10");
        assert_eq!(size_bucket(11), "11+");
    }

    #[test]
    fn parses_the_gate_question_contract_without_changing_option_order() {
        let question = json!({
            "type": "choice",
            "instructions": "Pick one",
            "options": {"ready": "Can be used", "blocked": "Cannot be used"}
        });
        let (kind, instructions, options) = parse_question(&question).unwrap();
        assert_eq!(kind, QuestionKind::Choice);
        assert_eq!(instructions, "Pick one");
        assert_eq!(
            options,
            vec![
                ("ready".to_string(), Some("Can be used".to_string())),
                ("blocked".to_string(), Some("Cannot be used".to_string())),
            ]
        );
    }

    #[test]
    #[ignore = "requires the pinned installed Laya bundle and staged native ONNX Runtime"]
    fn native_run_termination_releases_the_call_and_reuses_the_same_session() {
        let model_dir = std::env::var("OYVYO_LAYA_TEST_MODEL_DIR").unwrap();
        let runtime = std::env::var("OYVYO_ONNXRUNTIME").unwrap();
        let mut model = LayaModel::load(model_dir, runtime).unwrap();
        let control = Arc::new(crate::laya_request::RunControl::default());
        let (entered, received) = std::sync::mpsc::channel();
        RUN_ENTERED.with(|hook| *hook.borrow_mut() = Some(entered));
        let question = json!({"type":"choice","instructions":"Is this public observed control ready?","options":{"ready":"Visible and enabled public control","blocked":"Unavailable public control"}});
        let questions = Value::Object(
            (0..8)
                .map(|i| (format!("public-{i}"), question.clone()))
                .collect(),
        );
        let state = json!({"stage":"pre-execution","public_context":"Public interface observation. ".repeat(500),"targetRole":"button","visible":true});
        let terminate = Arc::clone(&control);
        let outcome = std::thread::scope(|scope| {
            let requester = scope.spawn(move || {
                received
                    .recv_timeout(std::time::Duration::from_secs(10))
                    .expect("Native run was not admitted");
                std::thread::sleep(std::time::Duration::from_millis(25));
                terminate
                    .retire()
                    .expect("Native termination request failed");
            });
            let outcome = model.system_one_controlled(&state, &questions, &control);
            requester.join().unwrap();
            outcome
        });
        let error = outcome.expect_err("An interrupted native graph cannot return a decision");
        assert!(
            error.starts_with("Laya ONNX inference failed:"),
            "Expected a native ONNX error, got {error}"
        );
        assert!(
            error.to_ascii_lowercase().contains("terminate"),
            "Expected the native termination flag error, got {error}"
        );
        assert!(control.is_retired());
        assert!(control.active_registration_absent());
        // A fresh operation uses fresh RunOptions; no unterminate or session reload.
        let fresh = Arc::new(crate::laya_request::RunControl::default());
        let result=model.system_one_controlled(&json!({"stage":"pre-execution","targetName":"Continue","targetRole":"button"}),
            &json!({"status":{"type":"choice","instructions":"Is the target element ready and unblocked for immediate interaction?","options":{"ready":"Target element exists, is visible, and ready for action.","blocked":"Target element is obscured, disabled, loading, or not ready."}}}),&fresh).unwrap();
        assert_eq!(result["answers"]["status"]["choice"], "ready");
        assert!(fresh.active_registration_absent());
        eprintln!("Native ORT termination error observed; same-session fresh-run reuse passed");
    }

    #[test]
    #[ignore = "requires the pinned 1.7 GB Laya bundle and a staged ONNX Runtime library"]
    fn matches_the_node_reference_on_the_pinned_local_bundle() {
        let model_dir = std::env::var("OYVYO_LAYA_TEST_MODEL_DIR").unwrap();
        let runtime = std::env::var("OYVYO_ONNXRUNTIME").unwrap();
        let load_started = Instant::now();
        let mut model = LayaModel::load(&model_dir, &runtime).unwrap();
        eprintln!(
            "Laya model load and bundle verification: {} ms",
            load_started.elapsed().as_millis()
        );
        verify_laya_dir_path(Path::new(&model_dir)).unwrap();
        let state = json!({
            "stage": "pre-execution",
            "actionType": "click",
            "targetName": "Continue",
            "targetRole": "button"
        });
        let questions = json!({
            "status": {
                "type": "choice",
                "instructions": "Is the target element ready and unblocked for immediate interaction?",
                "options": {
                    "ready": "Target element exists, is visible, and ready for action.",
                    "blocked": "Target element is obscured, disabled, loading, or not ready."
                }
            },
            "obstacle": {
                "type": "choice",
                "instructions": "Determine if there is a blocking overlay, cookie consent modal, or CAPTCHA.",
                "options": {
                    "cookie": "Cookie consent, GDPR banner, or privacy terms popup blocking the page.",
                    "login": "Login or authentication modal blocking full view.",
                    "captcha": "CAPTCHA or bot verification prompt detected.",
                    "none": "No blocking overlays; page is clear for normal interaction."
                }
            }
        });
        let inference_started = Instant::now();
        let output = model.system_one(&state, &questions).unwrap();
        eprintln!(
            "Laya first inference: {} ms",
            inference_started.elapsed().as_millis()
        );
        for repeat in 1..=3 {
            let started = Instant::now();
            model.system_one(&state, &questions).unwrap();
            eprintln!(
                "Laya warm inference {repeat}: {} ms",
                started.elapsed().as_millis()
            );
        }
        let status = &output["answers"]["status"];
        let obstacle = &output["answers"]["obstacle"];
        assert_eq!(status["choice"], "ready");
        assert_eq!(obstacle["choice"], "none");
        assert!((status["probabilities"]["ready"].as_f64().unwrap() - 0.8081).abs() <= 0.0002);
        assert!((obstacle["probabilities"]["none"].as_f64().unwrap() - 0.6471).abs() <= 0.0002);
    }
}
