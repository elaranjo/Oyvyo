//! Test-only fixed-provider boundary. Never compiled into the sidecar release.
use std::{cell::RefCell, marker::PhantomData};

thread_local! { static ACTIVE: RefCell<Option<Fixture>> = const { RefCell::new(None) }; }
struct Fixture {
    provider: &'static str,
    endpoint: reqwest::Url,
    key: Option<&'static str>,
}
pub(crate) struct Guard {
    _thread: PhantomData<*mut ()>,
}
pub(crate) const KEY: &str = "OYVYO_FIXED_PROVIDER_WIRE_TEST_SECRET_v1";
pub(crate) fn active() -> bool {
    ACTIVE.with(|active| active.borrow().is_some())
}

pub(crate) fn install(provider: &'static str, endpoint: &str, credential: bool) -> Guard {
    assert!(matches!(provider, "anthropic" | "gemini"));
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
    ACTIVE.with(|active| {
        active.borrow().as_ref().map(|fixture| {
            let expected = if fixture.provider == "anthropic" {
                "OYVYO_ANTHROPIC_API_KEY"
            } else {
                "OYVYO_GEMINI_API_KEY"
            };
            if variable == expected {
                fixture.key.unwrap_or_default().to_string()
            } else {
                String::new()
            }
        })
    })
}

pub(crate) fn route(
    mut request: reqwest::blocking::Request,
) -> Result<reqwest::blocking::Request, String> {
    ACTIVE.with(|active| {
        if let Some(fixture) = active.borrow().as_ref() {
            let expected = if fixture.provider == "anthropic" {
                "api.anthropic.com"
            } else {
                "generativelanguage.googleapis.com"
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
