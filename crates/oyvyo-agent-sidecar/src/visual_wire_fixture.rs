//! Test-only fixed-provider boundary. Never compiled into the sidecar release.
use std::{cell::RefCell, marker::PhantomData};

thread_local! { static ACTIVE: RefCell<Option<Fixture>> = const { RefCell::new(None) }; }
#[derive(Clone)]
struct Fixture {
    provider: &'static str,
    endpoint: reqwest::Url,
    key: Option<&'static str>,
}
pub(crate) struct Snapshot(Fixture);
pub(crate) fn snapshot() -> Option<Snapshot> {
    ACTIVE.with(|active| active.borrow().clone().map(Snapshot))
}
pub(crate) fn install_snapshot(snapshot: Snapshot) -> Guard {
    let fixture = snapshot.0;
    install(
        fixture.provider,
        fixture.endpoint.as_str(),
        fixture.key.is_some(),
    )
}
fn bridge_requires_scope() -> bool {
    std::env::var_os("OYVYO_TEST_FIXED_PROVIDER").is_some()
}
pub(crate) struct Guard {
    _thread: PhantomData<*mut ()>,
}
pub(crate) const KEY: &str = "OYVYO_FIXED_PROVIDER_WIRE_TEST_SECRET_v1";
pub(crate) fn active() -> bool {
    ACTIVE.with(|active| active.borrow().is_some())
}

pub(crate) fn install(provider: &'static str, endpoint: &str, credential: bool) -> Guard {
    assert!(matches!(provider, "anthropic" | "gemini" | "openai"));
    let endpoint = reqwest::Url::parse(endpoint).unwrap();
    assert_eq!(endpoint.scheme(), "http");
    assert_eq!(endpoint.host_str(), Some("127.0.0.1"));
    assert!(endpoint.username().is_empty() && endpoint.password().is_none());
    ACTIVE.with(|active| {
        assert!(active.borrow().is_none(), "nested wire fixture");
        *active.borrow_mut() = Some(Fixture {
            provider,
            endpoint,
            key: credential.then_some(KEY),
        });
    });
    Guard {
        _thread: PhantomData,
    }
}

impl Drop for Guard {
    fn drop(&mut self) {
        ACTIVE.with(|active| {
            active.borrow_mut().take();
        });
    }
}

pub(crate) fn credential(variable: &str) -> Option<String> {
    credential_scoped(variable, bridge_requires_scope())
}
fn credential_scoped(variable: &str, required: bool) -> Option<String> {
    ACTIVE.with(|active| {
        active
            .borrow()
            .as_ref()
            .map(|fixture| {
                let expected = match fixture.provider {
                    "anthropic" => "OYVYO_ANTHROPIC_API_KEY",
                    "openai" => "OYVYO_OPENAI_API_KEY",
                    _ => "OYVYO_GEMINI_API_KEY",
                };
                if variable == expected {
                    fixture.key.unwrap_or_default().to_string()
                } else {
                    String::new()
                }
            })
            .or_else(|| required.then(String::new))
    })
}

pub(crate) fn route(
    request: reqwest::blocking::Request,
) -> Result<reqwest::blocking::Request, String> {
    route_scoped(request, bridge_requires_scope())
}
fn route_scoped(
    mut request: reqwest::blocking::Request,
    required: bool,
) -> Result<reqwest::blocking::Request, String> {
    ACTIVE.with(|active| {
        if let Some(fixture) = active.borrow().as_ref() {
            let expected = match fixture.provider {
                "anthropic" => "api.anthropic.com",
                "openai" => "api.openai.com",
                _ => "generativelanguage.googleapis.com",
            };
            if request.url().scheme() != "https"
                || request.url().host_str() != Some(expected)
                || request.method() != reqwest::Method::POST
            {
                return Err("wire fixture refused unexpected destination".into());
            }
            let mut local = fixture.endpoint.clone();
            local.set_path(request.url().path());
            local.set_query(request.url().query());
            *request.url_mut() = local;
        } else if required {
            return Err("wire fixture scope unavailable".into());
        }
        Ok(request)
    })
}

#[test]
fn fixture_is_thread_local_does_not_change_environment_and_refuses_other_hosts() {
    let before = std::env::var_os("OYVYO_ANTHROPIC_API_KEY");
    {
        let _guard = install("anthropic", "http://127.0.0.1:9", true);
        assert_eq!(credential("OYVYO_ANTHROPIC_API_KEY").as_deref(), Some(KEY));
        assert_eq!(credential("OYVYO_GEMINI_API_KEY").as_deref(), Some(""));
        std::thread::spawn(|| {
            assert!(!active());
            assert!(credential("OYVYO_ANTHROPIC_API_KEY").is_none());
        })
        .join()
        .unwrap();
        let request = reqwest::blocking::Client::new()
            .post("https://unexpected.invalid/v1/messages")
            .build()
            .unwrap();
        assert!(route(request).is_err());
    }
    assert!(!active());
    assert!(credential("OYVYO_ANTHROPIC_API_KEY").is_none());
    assert!(
        before == std::env::var_os("OYVYO_ANTHROPIC_API_KEY"),
        "fixture changed the process credential environment"
    );
}

#[test]
fn fixture_snapshot_explicitly_crosses_actor_boundary_and_stays_thread_owned() {
    fn sendable<T: Send>() {}
    sendable::<Snapshot>();
    let _guard = install("anthropic", "http://127.0.0.1:9", true);
    let context = snapshot().unwrap();
    std::thread::spawn(move || {
        assert!(!active());
        {
            let _guard = install_snapshot(context);
            assert!(active());
            assert_eq!(
                credential_scoped("OYVYO_ANTHROPIC_API_KEY", true).as_deref(),
                Some(KEY)
            );
        }
        assert!(!active());
    })
    .join()
    .unwrap();
    assert!(active());
}

#[test]
fn required_bridge_scope_refuses_unscoped_credentials_and_network_before_io() {
    assert!(!active());
    assert_eq!(
        credential_scoped("OYVYO_ANTHROPIC_API_KEY", true).as_deref(),
        Some("")
    );
    let request = reqwest::blocking::Client::new()
        .post("https://api.anthropic.com/v1/messages")
        .build()
        .unwrap();
    assert_eq!(
        route_scoped(request, true).unwrap_err(),
        "wire fixture scope unavailable"
    );
}
