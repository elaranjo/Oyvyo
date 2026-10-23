# Packaged HTTPS smoke certificate

`test-ca.crt` and `test-ca.key` are a self-signed test-only CA/server pair for the packaged HTTPS and popup smoke. The CI job trusts this certificate only in its disposable runner account, runs the local `127.0.0.1` fixture, then removes the trust entry. Electron's global certificate verification stays enabled; the app still rejects certificates outside the runner's explicit test trust store.

The build's electron-builder `files` list includes only `dist/**/*` and `package.json`, so these fixture files are not shipped in application packages.
