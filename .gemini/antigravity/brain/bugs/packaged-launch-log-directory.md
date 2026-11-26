# Packaged Oyvyo launch failed before creating its window

## Symptoms

- Launching the packaged app from Finder left the Oyvyo and sidecar processes alive but showed no window.
- The first session had no new session log in the app's user-data directory.

## Root cause and fix

- Packaged startup used `process.cwd()` for its session-log directory. Finder launched the app with `/` as the working directory, so `ensureLogDirectory()` attempted to create `/logs` before `createMainWindow()` ran. The operation failed for the regular user and aborted bootstrap.
- Packaged builds now store logs under Electron's `app.getPath('userData')/logs`; development builds keep their project-local `logs` directory. The path selection is isolated in `src/main/session_log_directory.ts` and covered for both packaged and development modes.

## Verification

- `npx vitest run src/tests/session_log_directory.test.ts`: 2/2 passed.
- `npx tsc -p tsconfig.build.json --noEmit --pretty false`: passed.
- `npm run build`: passed.
- The rebuilt packaged app opened a visible window, and a new session log was created in `~/Library/Application Support/oyvyo/logs/`.

## Follow-up

- The first real search attempt reached the configured OpenAI model, then stopped at the Rust destination policy with `unsupported_action_destination_scheme`. A narrow new-tab Google search-route normalization was added and tested. After repackaging/restarting, the app reported `provider_not_configured`, so the post-fix end-to-end search/source/summary could not be rerun. Do not treat task 0.7 as complete or request the user to re-enter the key; investigate credential availability in that new session separately.
