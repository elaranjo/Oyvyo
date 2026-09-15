# Bug Report: tab lifecycle operations were unreliable

## Root cause

The main process kept multiple tabs in a map but used the single-view `setBrowserView` flow without explicitly registering every `BrowserView` with the window. The IPC layer could also attempt to switch to an empty ID after failed creation and report success for invalid operations. Closing a background tab destroyed its contents without detaching its view.

## Fix

Register views with `addBrowserView`, select with `setTopBrowserView`, remove views before destruction, select a surviving tab after closing the active tab, and return failure for invalid create/switch/close operations.

## Prevention

Lifecycle tests now cover multiple views, manual and link-created tabs, switching, active/background closing, and preservation of existing tabs.

## Files modified

- `src/main/tabs.ts`
- `src/main/ipc.ts`
- `src/tests/main.test.ts`
