## Why

Current autonomous agent navigation relies either on DOM tree extraction or external vision APIs/Ollama. When running local embedded models via `node-llama-cpp`, vision analysis is currently disabled (stubbed out) because multimodal models were not supported in older setups. Furthermore, larger vision models (like 9B+) demand prohibitive amounts of memory (~8-10GB RAM/VRAM) for an embedded in-process desktop browser.

Embedding **Qwen2-VL-2B-Instruct** (~1.5GB - 2.2GB total footprint) provides a lightweight, highly accurate "visual eye" with native dynamic resolution (NaViT) and bounding-box grounding. This enables a dual-agent architecture where the lightweight embedded Qwen2-VL acts as a visual scout to inspect viewports, detect UI elements, and resolve coordinates for text-only reasoning LLMs.

## What Changes

- Add native embedded multimodal vision model support in `EmbeddedModelManager` using `Qwen2-VL-2B-Instruct-Q4_K_M.gguf` paired with its multimodal projector `mmproj-Qwen2-VL-2B-Instruct-f16.gguf`.
- Implement `analyzeImage(imageBuffer, prompt)` and a structured `inspectScreen(screenshot, query)` method returning bounding boxes and UI descriptions.
- Register Qwen2-VL in the embedded models catalog (`DEFAULT_EMBEDDED_MODELS`) with download tracking, integrity checks, and disk caching.
- Expose the embedded vision scout as a default tool/service for the agent runtime (`inspect_screen` / visual grounding fallback).
- Add user settings in the Settings UI to download, enable, or configure the embedded vision model or fallback to Ollama if preferred.

## Capabilities

### Modified Capabilities
- `model-backends`: Add support for multimodal vision GGUF models (`mmproj`) in embedded local models.
- `visual-grounding-expansion`: Integrate embedded Qwen2-VL as the default offline visual scout for UI element detection and coordinate resolution.

## Impact

- `src/ai/embedded_models.ts`: Upgraded to handle multimodal GGUFs (`modelPath` + `mmprojPath`) and real image analysis execution.
- `src/ai/agent_loop.ts` / `src/ai/agent_tools.ts`: Tooling integration to supply screenshots to the vision scout.
- `src/renderer/components/SettingsPanel.tsx`: UI controls for managing local vision model downloads and status.
- Dependencies: `node-llama-cpp` multimodal support verification and native runtime compatibility.
