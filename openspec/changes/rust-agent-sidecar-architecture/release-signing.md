# Release signing contract

Release commands now distinguish installable release artifacts from unsigned package directories used for local validation.

- macOS release builds require a valid signing identity, Hardened Runtime, the Electron JIT entitlements, and notarization credentials. The final `.app` is checked with `codesign`, Gatekeeper assessment, and stapler validation.
- Windows release builds require Authenticode signing. The unpacked executable and NSIS installer are checked through `Get-AuthenticodeSignature`.
- Linux release builds produce detached GPG signatures for each AppImage/deb artifact and for a SHA-256 manifest. The signing key is selected through `OYVYO_RELEASE_GPG_KEY` from the release runner's GPG keyring.
- `package:dir:*` commands explicitly disable mandatory signing because they are unsigned test artifacts; they do not produce release installers.

The manually triggered `.github/workflows/release-validation.yml` builds on native macOS arm64, Windows x64, and Linux x64 runners. It keeps release files as workflow artifacts and does not publish a GitHub release. Required credentials are GitHub Actions secrets, kept outside the repository:

| Target  | Build credentials                                                                                                    |
| ------- | -------------------------------------------------------------------------------------------------------------------- |
| macOS   | `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`, and `APPLE_TEAM_ID` |
| Windows | `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`                                                                            |
| Linux   | `LINUX_GPG_PRIVATE_KEY_B64`, `LINUX_GPG_KEY_ID`, and optional `LINUX_GPG_PASSPHRASE`                                 |

The current host's Apple Developer ID certificates are expired and no Windows/Linux release signing credentials are present in this checkout. The native signed-release matrix is wired but has not run; signed artifacts still need to be generated and validated with the actual release credentials before task 8.2 can be closed.
