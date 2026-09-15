# Bug Report: URL input does not track the active page

## Root cause

`NativeBrowserView` controls the address field with local `url` state. The `tabs-list` and `tab-updated` listeners updated tab metadata but never updated that state, leaving the field at its default or previously typed value. Background-tab events also had no active-tab filter because the address field was not synchronized at all.

## Fix

Added URL synchronization helpers and wired them into initial tab loading, tab-list changes, and active-tab updates. Events from background tabs still update their tab metadata without replacing the visible address field.

## Prevention

Keep address-bar state derived from committed active-tab events and cover active-tab selection plus background-tab filtering with unit tests.

## Files modified

- `src/ui/NativeBrowserView.tsx`
- `src/ui/urlSync.ts`
- `src/tests/urlSync.test.ts`
