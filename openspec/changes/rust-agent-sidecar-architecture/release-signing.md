# Release signing contract

Release commands now distinguish installable release artifacts from unsigned package directories used for local validation.

- macOS release builds require a valid signing identity, Hardened Runtime, the Electron JIT entitlements, and notarization credentials. The final `.app` is checked with `codesign`, Gatekeeper assessment, and stapler validation.
- Windows release builds require Authenticode signing. The unpacked executable and NSIS installer are checked through `Get-AuthenticodeSignature`.
- Linux release builds produce detached GPG signatures for each AppImage/deb artifact and for a SHA-256 manifest. The signing key is selected through `OYVYO_RELEASE_GPG_KEY` from the release runner's GPG keyring.
- `package:dir:*` commands explicitly disable mandatory signing because they are unsigned test artifacts; they do not produce release installers.

Required release credentials are kept outside the repository:

| Target | Build credentials |
| --- | --- |
| macOS | `CSC_LINK`/`CSC_KEY_PASSWORD` or a valid Developer ID identity; plus App Store Connect API key variables or Apple ID notarization credentials |
| Windows | `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD` or a valid signing identity in the Windows certificate store |
| Linux | `OYVYO_RELEASE_GPG_KEY` referencing a private key already imported into GPG |

The current host's Apple Developer ID certificates are expired and no Windows/Linux release signing credentials are present in this checkout. Therefore the scripts and verifiers are implemented, but signed artifacts still need to be generated and validated with the actual release credentials before task 8.2 can be closed.
