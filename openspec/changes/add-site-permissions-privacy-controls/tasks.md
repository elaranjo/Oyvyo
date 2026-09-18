## 1. Security Prerequisite and Capability Matrix

- [ ] 1.1 Confirm `restore-browser-security-boundaries` is implemented and its security regression suite passes before enabling site permissions; verify SOP, TLS, sandbox, restricted IPC and trusted-origin tests are green.
- [ ] 1.2 Inventory Electron permission/session APIs by supported platform and define the camera, microphone, geolocation, notifications and clipboard capability matrix including gesture requirements; verify a checked-in contract test enumerates supported and deny-by-default unknown capabilities.
- [ ] 1.3 Define canonical origin, partition, capability, duration and decision schemas plus redacted diagnostic fields; verify validators reject opaque origins, unauthorized partitions and protected content.

## 2. Main-Process Permission Broker

- [ ] 2.1 After Group 1, implement a central broker and register permission check/request handlers for every managed session; verify handler tests route all matrix capabilities through the broker and deny unknown ones.
- [ ] 2.2 Derive effective origin, frame/document and partition from trusted runtime context rather than renderer payloads; verify spoofed-origin, subdomain, port, scheme and cross-partition tests never reuse another decision.
- [ ] 2.3 Enforce secure-context and gesture preconditions with deny-by-default outcomes that do not persist invalid requests; verify each invalid-context fixture leaves the decision store unchanged.
- [ ] 2.4 Track pending requests by opaque ID, tab and document and invalidate them on navigation/close; verify stale prompt responses cannot grant access.
- [ ] 2.5 Keep site decisions fully separate from agent permissions; verify granting the equivalent agent capability neither authorizes nor suppresses a site request.

## 3. Decision Store and Prompt Flow

- [ ] 3.1 Implement a versioned persistent store keyed by partition, exact origin and capability for durable allow/block decisions; verify migration and key-isolation tests across subdomains, ports and schemes.
- [ ] 3.2 Implement one-time grants scoped to the active request/document and in-memory-only private decisions; verify reload, new request, restart and private-session teardown expire them as specified.
- [ ] 3.3 Build browser-chrome permission prompts showing validated origin/capability and allow-once, allow-always and block choices; verify component tests cover keyboard access, simultaneous tab requests and non-spoofable placement.
- [ ] 3.4 Validate prompt responses in the main process and resolve each request exactly once; verify duplicate, unknown and stale response tests fail closed.
- [ ] 3.5 Add structured redacted diagnostics for request and decision outcomes; verify snapshots contain no media, coordinates, clipboard content, page payload or sensitive URL components.

## 4. Review and Revocation UI

- [ ] 4.1 Expose restricted IPC to list and mutate decisions for the active exact origin and authorized persistent partition; verify malformed origins, arbitrary partition IDs and unknown capabilities are rejected.
- [ ] 4.2 Build the current-site panel with allowed, blocked and temporary decisions; verify it displays only the active origin and reflects confirmed broker state.
- [ ] 4.3 Build the global searchable permissions manager with revoke/change actions; verify changes apply to the next request without restarting.
- [ ] 4.4 Stop active access when the platform supports it and communicate limitations otherwise; verify camera/microphone revocation blocks new access and exercises the supported active-stream shutdown path.

## 5. Site Data Inventory and Cleaning

- [ ] 5.1 Implement main-process inventory by canonical origin, partition and data category with approximate sizes where available; verify controlled cookie/cache/storage fixtures are attributed without loading the origin.
- [ ] 5.2 Implement validated cleaning by origin, category, interval and total scope with per-category results; verify success, unsupported temporal precision and partial failure fixtures report the exact confirmed outcome.
- [ ] 5.3 Ensure cleaning browser data never removes global application preferences unless explicitly selected by a separate supported scope; verify preference fixtures remain unchanged after site-data cleanup.
- [ ] 5.4 Build current-site and global data-management UI with search, scope preview, confirmation and refreshed inventory; verify component/integration tests show remaining categories after partial failure instead of optimistic success.

## 6. Private Partition Lifecycle

- [ ] 6.1 Create a visibly identified private-window path backed by a non-persistent partition shared only within one private lifecycle; verify it cannot read cookies/storage from the default partition.
- [ ] 6.2 Propagate trusted private-context metadata from the main process to history, session recovery, recently closed tabs, permissions, downloads and diagnostics; verify negative integration tests create no durable private visit, tab, permission, download record/path metadata or stable log identifier.
- [ ] 6.3 Coordinate closing the last private window with download management: prompt cancel versus continue, restrict continuation to a navigation-free transient host, and destroy it after the last terminal item; verify both choices, rejection of new activity and automatic teardown.
- [ ] 6.4 Preserve user-saved completed files while discarding all browser-held private download origin, URL, path reference and history; verify filesystem bytes remain but profile stores and diagnostics contain no correlated record.
- [ ] 6.5 Destroy listeners, references, temporary decisions and reusable session data when the last private window or transient host closes; verify a subsequently opened private window cannot observe prior cookies, storage, grants or download items.
- [ ] 6.6 Reject attempts by common-window renderers to query or mutate the private partition; verify cross-partition IPC probes return no private data and make no changes.

## 7. Third-Party Cookie Policy

- [ ] 7.1 Implement the validated global allow/block preference using the session-level mechanism supported by the pinned Electron runtime; verify controlled first-party and third-party cookie tests distinguish the two correctly.
- [ ] 7.2 Apply preference changes to new storage operations without silently deleting existing cookies; verify toggling the setting changes subsequent writes while inventory still reports pre-existing data.
- [ ] 7.3 Add settings UI explaining scope, compatibility and separate cleanup; verify component tests persist the choice and display the no-retroactive-deletion notice.

## 8. Privacy and Permission Regression Gate

- [ ] 8.1 Run end-to-end permission scenarios for every supported capability, all three decisions, navigation/close invalidation, revoke and agent separation; verify observed results and durable store contents match the matrix.
- [ ] 8.2 Run data-cleaning scenarios by origin/category/interval/total, including partial failures; verify refreshed inventory and preserved application preferences match confirmed results.
- [ ] 8.3 Run private-window leak tests across cookies, cache, storage, history, session snapshots, closed tabs, permissions, download origin/URL/path/history and diagnostics for both cancel/continue closure paths; verify the persistent profile contains no private artifacts while explicitly completed files remain on disk.
- [ ] 8.4 Run full unit, integration and packaging suites after Groups 1–7; verify all commands pass on supported platforms and unknown permission types remain deny-by-default.
