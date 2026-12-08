## 1. Catalog and renderer

- [x] 1.1 Generalize component composition and keyboard-accessible tabs, preserving historical layouts.

## 2. Agent and media

- [x] 2.1 Connect composition to conversation, questions and observed results.
- [x] 2.2 Support media handles directly in layouts and generalize audio observation.

## 3. Verification

- [x] 3.1 Validate multiple layouts, media, fallback and action scope in tests and the Electron renderer.

Verification covered zero tabs in the fallback list and 1, 2, 5 and 120 agent-defined tabs. The Electron check exercised keyboard navigation, duplicate labels, renaming, reordering and removal. A public recording observed after 30 decorative images played outside a source card. Integration tests covered a single-page audio response, a one-time conversational follow-up and text fallback. The full Electron task with a controlled provider also exercised the existing consent flow and receipt.
