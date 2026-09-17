## Context

Aether-Browser currently includes an embedded model subsystem (`src/ai/embedded_models.ts`) powered by `node-llama-cpp` (v3). In v3, multimodal execution is stubbed out because `node-llama-cpp` lacked stable multimodal support in that major version. The project also connects to Ollama, Gemini, and Anthropic backends.

To empower text-only models with grounded visual understanding without saturating client RAM, we establish an embedded "Visual Scout" using `Qwen2-VL-2B-Instruct` (Q4_K_M + mmproj), providing structured bounding box detection and OCR.

## Goals / Non-Goals

**Goals:**
- Enable local multimodal inference in `EmbeddedModelManager` supporting dual-file GGUF packages (base model + `mmproj`).
- Provide Qwen2-VL-2B-Instruct as a pre-configured embedded model in `DEFAULT_EMBEDDED_MODELS`.
- Implement `inspectScreen(screenshotBuffer, prompt)` yielding structured coordinates and visual descriptors.
- Integrate the visual scout into the agent loop toolset (`inspect_screen` action).
- Provide UI feedback in the Settings panel for downloading and inspecting the vision model status.

**Non-Goals:**
- Replacing the primary reasoning LLM with Qwen2-VL: Qwen2-VL is strictly a visual scout/grounder; long multi-step reasoning remains delegated to the primary LLM (Gemini, Claude, local Ollama, etc.).
- Video streaming or multi-frame video inference: single viewport/page screenshot analysis only.
- Forcing embedded vision if Ollama already provides a local vision model: if the user prefers Ollama or cloud vision, the agent respects that configuration.

## Decisions

### 1. Model Choice: Qwen2-VL-2B-Instruct over SmolVLM and Moondream
- *Decision*: Standardize on `Qwen2-VL-2B-Instruct-Q4_K_M.gguf` paired with `mmproj-Qwen2-VL-2B-Instruct-f16.gguf` (~2.0 GB combined memory).
- *Rationale*: Qwen2-VL features native dynamic resolution (NaViT), preventing small UI elements from blurring on 1080p/Retina viewports, and has native GUI grounding tokens (`<|box_start|>`, `<|box_end|>`).
- *Alternatives Considered*:
  - *SmolVLM (500M / 2.2B)*: Lower memory footprint, but lower spatial accuracy for dense web UIs and tendency to hallucinate coordinates.
  - *Moondream 2*: Very fast, but constrained to fixed 378x378 resolution, compromising fine-grained web OCR and small buttons.
  - *Ornith-1.5-9B*: Higher reasoning, but requires ~8-10GB RAM/VRAM, which is excessive for an embedded desktop browser process.

### 2. Dual-Asset Model Architecture in `EmbeddedModelManager`
- *Decision*: Extend `EmbeddedModelConfig` to support `mmprojUrl`, `mmprojFilename`, and `mmprojSize`. The download manager will sequentially or concurrently download both files and track combined download progress.
- *Rationale*: Multimodal GGUFs in llama.cpp decouple the text model and the vision projector. Both are required on disk to initialize a vision session.

### 3. Visual Scout Protocol: Set-of-Marks and Coordinate Mapping
- *Decision*: When the agent calls `inspect_screen`, the captured viewport is sent to Qwen2-VL with a system prompt instructing bounding box outputs in normalized coordinates (`[ymin, xmin, ymax, xmax]`, scale 0-1000). The output is parsed into viewport pixel coordinates `{ x, y, width, height, center: { x, y }, label }`.
- *Rationale*: Coordinates can be directly translated to mouse click events (`page.mouse.click(x, y)`) or matched against accessibility tree nodes.

## Risks / Trade-offs

- **Native Binary & Architecture Compatibility**: `node-llama-cpp` or underlying llama.cpp binaries must support Qwen2-VL architectures.
  → *Mitigation*: Ensure compatible llama.cpp version/node-llama-cpp bindings, and fall back gracefully to text-only mode with clear user notifications if native compilation/Metal/CUDA isn't initialized.
- **First-time Download Size (~1.8GB total)**: Users on slow internet may experience wait times.
  → *Mitigation*: The vision model is opt-in or downloaded on first activation with progress percentage and resume capability, rather than bundling it inside the installer.
- **Electron Main Process Memory**: Running llama.cpp in the main process could increase app memory footprint.
  → *Mitigation*: Context is instantiated with conservative context lengths (e.g. 4096 tokens) and unloaded or kept idle when the agent is not executing.
