//! Binds an authorized before-image transport to a pending native effect.
//! Retains metadata only; no result, permission or success is inferred.
use crate::{protocol, repetition_gate};
use base64::Engine;
use sha2::{Digest, Sha256};
use std::sync::atomic::{AtomicBool, Ordering};

pub(super) struct Input<'a> {
    pub task_id: &'a str,
    pub profile_id: &'a str,
    pub tab_id: &'a str,
    pub objective_revision: u64,
    pub action_id: &'a str,
    pub generation: u64,
    pub before_generation: Option<u64>,
    pub before_fingerprint: Option<&'a str>,
    pub before_image: Option<&'a str>,
    pub after_image: &'a str,
    pub capability_proof_id: &'a str,
    pub policy_revision: &'a str,
}
pub(super) struct Prepared {
    pub metadata: protocol::BeforeFrameWitness,
    pub native: repetition_gate::VisualWitness,
    pub after_generation: u64,
}
fn matches(
    task: &super::AgentTask,
    metadata: &protocol::BeforeFrameWitness,
    after_generation: u64,
) -> bool {
    !task.cancelled.load(Ordering::Relaxed)
        && task.core.state().status == "Planning"
        && task.profile_id == metadata.profile_id
        && task.tab_id == metadata.tab_id
        && task.objective_revision == metadata.objective_revision
        && task.pending_action.is_none()
        && !task.awaiting_effect_observation
        && task.observation.as_ref().is_some_and(|observation| {
            observation.generation == after_generation && after_generation > metadata.generation
        })
        && task
            .pending_effect_expectation
            .as_ref()
            .is_some_and(|expected| {
                expected.task_id == metadata.task_id
                    && expected.action_id == metadata.action_id
                    && expected.objective_revision == metadata.objective_revision
                    && expected.observation_generation == metadata.generation
                    && expected.observation_fingerprint == metadata.observation_fingerprint
            })
        && super::correlated_attempt_index(
            task,
            &metadata.action_id,
            metadata.objective_revision,
            metadata.generation,
            &metadata.observation_fingerprint,
        )
        .is_some_and(|index| {
            task.attempt_ledger[index].operational_status.is_some()
                && task.attempt_ledger[index].result_at_ms.is_some()
                && task.attempt_ledger[index].assessed_at_ms.is_none()
        })
}
pub(super) fn prepare(
    task: &super::AgentTask,
    input: &Input<'_>,
    cancelled: &AtomicBool,
) -> Result<Prepared, String> {
    let expected = task
        .pending_effect_expectation
        .as_ref()
        .ok_or("before frame requires a pending native effect")?;
    let before = input
        .before_image
        .ok_or("before frame binding requires original before PNG")?;
    let before_hash = input
        .before_fingerprint
        .ok_or("before frame binding requires original hash")?;
    let metadata = protocol::BeforeFrameWitness {
        schema_version: 1,
        task_id: input.task_id.into(),
        profile_id: input.profile_id.into(),
        tab_id: input.tab_id.into(),
        objective_revision: input.objective_revision,
        action_id: input.action_id.into(),
        generation: input.before_generation.unwrap_or(0),
        observation_fingerprint: expected.observation_fingerprint.clone(),
        image_sha256: before_hash.into(),
        capability_proof_id: input.capability_proof_id.into(),
        policy_revision: input.policy_revision.into(),
    };
    if cancelled.load(Ordering::Relaxed) || !matches(task, &metadata, input.generation) {
        return Err("before frame does not match current native effect scope".into());
    }
    if before
        .len()
        .saturating_add(input.after_image.len())
        .saturating_add(256 * 1024)
        > task.verification_limits.max_payload_bytes as usize
    {
        return Err("before frame pair exceeds task payload bounds".into());
    }
    let (pixels, _, _) =
        super::validate_recovery_png(before, before_hash, &task.verification_limits, cancelled)?;
    let after_bytes = base64::engine::general_purpose::STANDARD
        .decode(input.after_image)
        .map_err(|_| "after frame is not base64")?;
    super::validate_recovery_png(
        input.after_image,
        &format!("{:x}", Sha256::digest(&after_bytes)),
        &task.verification_limits,
        cancelled,
    )?;
    Ok(Prepared {
        native: repetition_gate::VisualWitness {
            generation: metadata.generation,
            fingerprint: metadata.observation_fingerprint.clone(),
            policy_revision: metadata.policy_revision.clone(),
            capability_proof_id: metadata.capability_proof_id.clone(),
            file_sha256: metadata.image_sha256.clone(),
            pixels_sha256: pixels,
        },
        metadata,
        after_generation: input.generation,
    })
}
pub(super) fn commit(
    task: &mut super::AgentTask,
    prepared: Prepared,
    cancelled: &AtomicBool,
) -> Result<protocol::BeforeFrameWitness, String> {
    if cancelled.load(Ordering::Relaxed)
        || !matches(task, &prepared.metadata, prepared.after_generation)
    {
        return Err("before frame transport was cancelled or its effect scope changed".into());
    }
    task.repetition_gate
        .attach_visual_witness(&prepared.metadata.action_id, prepared.native);
    Ok(prepared.metadata)
}
