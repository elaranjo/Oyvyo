use crate::{model_runtime::ChatMessage, protocol::ImageExposure};
use serde::{Deserialize, Serialize};
use std::net::IpAddr;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EndpointTransport {
    Loopback,
    Remote,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProcessingPlacement {
    Remote,
    Unverified,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelDestination {
    pub endpoint: String,
    pub transport: EndpointTransport,
    pub processing: ProcessingPlacement,
}

/// Provider identity never establishes local processing. A loopback Ollama
/// server can proxy cloud models; only separately attested native workers are
/// local processors, and they do not use these external provider adapters.
pub fn classify_destination(
    provider: &str,
    endpoint: Option<&str>,
) -> Result<ModelDestination, String> {
    let configured = match provider {
        "ollama" => endpoint.unwrap_or("http://localhost:11434"),
        "anthropic" if endpoint.is_none() => "https://api.anthropic.com",
        "gemini" if endpoint.is_none() => "https://generativelanguage.googleapis.com",
        "openai" if endpoint.is_none() => "https://api.openai.com",
        "anthropic" | "gemini" | "openai" => {
            return Err("endpoint override is unsupported for this provider".into())
        }
        _ => return Err("unsupported image provider".into()),
    };
    let url =
        reqwest::Url::parse(configured).map_err(|_| "invalid provider endpoint".to_string())?;
    if !["http", "https"].contains(&url.scheme())
        || url.host_str().is_none()
        || configured.len() > 2048
        || configured.chars().any(char::is_control)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("invalid provider endpoint".into());
    }
    let host = url.host_str().unwrap().trim_matches(['[', ']']);
    let loopback = host.eq_ignore_ascii_case("localhost")
        || host.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback());
    Ok(ModelDestination {
        endpoint: url.as_str().trim_end_matches('/').to_string(),
        transport: if loopback {
            EndpointTransport::Loopback
        } else {
            EndpointTransport::Remote
        },
        processing: if provider == "ollama" {
            ProcessingPlacement::Unverified
        } else {
            ProcessingPlacement::Remote
        },
    })
}

/// Immutable policy identity from the private main-process pipe. Revocation
/// also cancels the request's atomic flag; grants are checked before every
/// attempt and never inferred from credentials, model names or loopback URLs.
pub struct ImageTransferAuthorization<'a> {
    pub profile_id: &'a str,
    pub exposure: Option<&'a ImageExposure>,
}

impl ImageTransferAuthorization<'_> {
    pub fn validate(&self) -> Result<(), String> {
        let allowed = self.exposure.is_some_and(|policy| {
            !self.profile_id.is_empty()
                && policy.profile_id == self.profile_id
                && !policy.revision.trim().is_empty()
                && !policy.revision.chars().any(char::is_control)
                && policy.revision.len() <= 128
                && policy.allow_remote_screenshots
        });
        if !allowed {
            return Err("Screenshot transmission is not authorized for this profile".into());
        }
        Ok(())
    }
}

pub fn validate_image_context(
    messages: &[ChatMessage],
    image: &str,
    before: Option<&str>,
) -> Result<(), String> {
    // The task's compact objective/expectation/page pair already contains its
    // bounded history. Do not accept an entire conversation at the image sink.
    let text_bytes = messages.iter().fold(0usize, |sum, message| {
        sum.saturating_add(message.content.len())
    });
    let image_bytes = image.len().saturating_add(before.map_or(0, str::len));
    if messages.is_empty()
        || messages.len() > 4
        || text_bytes == 0
        || text_bytes > 16 * 1024
        || messages
            .iter()
            .any(|message| !["system", "user"].contains(&message.role.as_str()))
        || image.trim().is_empty()
        || before.is_some_and(|image| image.trim().is_empty())
        || image_bytes.saturating_add(text_bytes) > 5 * 1024 * 1024
    {
        return Err("image context exceeds its bounded assessment contract".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_transport_does_not_attest_local_processing() {
        for endpoint in [
            "http://localhost:11434",
            "http://127.0.0.1:11434",
            "http://[::1]:11434",
        ] {
            let destination = classify_destination("ollama", Some(endpoint)).unwrap();
            assert_eq!(destination.transport, EndpointTransport::Loopback);
            assert_eq!(destination.processing, ProcessingPlacement::Unverified);
        }
        for endpoint in [
            "https://ollama.com",
            "https://localhost.attacker.test",
            "http://192.168.1.10:11434",
        ] {
            assert_eq!(
                classify_destination("ollama", Some(endpoint))
                    .unwrap()
                    .transport,
                EndpointTransport::Remote
            );
        }
        for provider in ["anthropic", "gemini"] {
            assert_eq!(
                classify_destination(provider, None).unwrap().processing,
                ProcessingPlacement::Remote
            );
            assert!(classify_destination(provider, Some("http://127.0.0.1")).is_err());
        }
    }

    #[test]
    fn absent_cross_profile_or_denied_consent_cannot_authorize_any_external_adapter() {
        let mut policy = ImageExposure {
            profile_id: "profile".into(),
            revision: "fresh".into(),
            allow_remote_screenshots: false,
        };
        assert!(ImageTransferAuthorization {
            profile_id: "profile",
            exposure: None
        }
        .validate()
        .is_err());
        assert!(ImageTransferAuthorization {
            profile_id: "profile",
            exposure: Some(&policy)
        }
        .validate()
        .is_err());
        policy.allow_remote_screenshots = true;
        assert!(ImageTransferAuthorization {
            profile_id: "different",
            exposure: Some(&policy)
        }
        .validate()
        .is_err());
        assert!(ImageTransferAuthorization {
            profile_id: "profile",
            exposure: Some(&policy)
        }
        .validate()
        .is_ok());
    }

    #[test]
    fn image_sink_accepts_only_bounded_assessment_context_not_a_conversation_archive() {
        let message = || ChatMessage {
            role: "user".into(),
            content: "Objective, expected effect, bounded before/after observations.".into(),
        };
        assert!(validate_image_context(&[message()], "image", Some("before")).is_ok());
        assert!(validate_image_context(
            &(0..5).map(|_| message()).collect::<Vec<_>>(),
            "image",
            None
        )
        .is_err());
        assert!(validate_image_context(
            &[ChatMessage {
                content: "x".repeat(16 * 1024 + 1),
                ..message()
            }],
            "image",
            None
        )
        .is_err());
        assert!(validate_image_context(
            &[ChatMessage {
                role: "tool".into(),
                ..message()
            }],
            "image",
            None
        )
        .is_err());
        assert!(
            validate_image_context(&[message()], &"a".repeat(5 * 1024 * 1024), Some("before"))
                .is_err()
        );
    }
}
