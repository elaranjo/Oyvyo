# Contributing

## Validate architectural boundaries

Run the architecture checks after installing the locked dependencies:

```sh
npm ci
npm run check:architecture
npm run check:architecture:test
```

`check:architecture` reads the versioned rules in
`openspec/changes/consolidate-browser-architecture-boundaries/architecture-boundaries.json`.
When it fails, the diagnostic names the protected rule and prints the import
chain or source line that crossed it. Follow that path from left to right: the
first new edge is the dependency to remove or invert. A type-only edge is not a
runtime dependency; a type-only exception is allowed only for the exact file
listed in the rule.

Keep Electron, provider transport and concrete persistence behind adapters and
wire those adapters from `src/main.ts`. The tab registry must receive the
dispatcher callbacks through `registerTabsRuntime`; do not add a runtime import
from `src/main/tabs.ts` back to `src/tools/page_tools_dispatcher.ts`.

If a real boundary must change, update the versioned rule and this guide in the
same change, explain the reason and scope the exception to the smallest exact
edge. Add a synthetic fixture for both the permitted path and the prohibited
nearby path. Do not widen a rule merely to make a failing check pass.
