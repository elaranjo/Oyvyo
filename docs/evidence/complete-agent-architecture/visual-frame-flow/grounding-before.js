"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VisualGroundingTool = void 0;
const model_abort_1 = require("./model_abort");
/** Ground one frame; never invent coordinates when vision is unavailable. */
class VisualGroundingTool {
    modelClient;
    panelOpen = false;
    setAgentPanelState(open, client) {
        this.panelOpen = open;
        this.modelClient = open ? client : undefined;
    }
    get isLoaded() {
        return this.panelOpen && Boolean(this.modelClient);
    }
    async groundElement(cdp, description, options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (!this.isLoaded || !this.modelClient)
            throw new Error("Visual model is not loaded. Abra o painel do agente.");
        const start = Date.now();
        const viewport = (await cdp.Runtime.evaluate({
            expression: "({ width: innerWidth, height: innerHeight })",
            returnByValue: true
        })).result.value;
        if (!(viewport.width > 0 && viewport.height > 0))
            throw new Error("Viewport inválido.");
        // The host supplies a frame with its own presentation overlays excluded.
        // A page DOM ID cannot authorize this tool to hide or restore a node.
        const { data } = await cdp.Page.captureScreenshot();
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (!data)
            throw new Error("Screenshot indisponível.");
        const prompt = `Based on the screenshot, find: ${description}. Return only the center point as [x, y], normalized from 0 to 1. If the element is absent, return null.`;
        const response = this.modelClient.analyzeImage
            ? await this.modelClient.analyzeImage(data, prompt, "showui-2b:grounding", options)
            : await this.modelClient.chat({
                signal: options.signal,
                model: "showui-2b",
                messages: [{ role: "user", content: prompt }],
                images: [data]
            });
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        const match = response.response.match(/\[\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\s*\]/);
        if (!match)
            throw new Error("ShowUI não localizou um ponto válido. Nenhum clique foi emitido.");
        const x = Number(match[1]);
        const y = Number(match[2]);
        if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n < 1))
            throw new Error("Coordenadas fora do viewport.");
        return {
            x: x * viewport.width,
            y: y * viewport.height,
            confidence: 0,
            executionTimeMs: Date.now() - start
        };
    }
}
exports.VisualGroundingTool = VisualGroundingTool;
//# sourceMappingURL=visual_grounding_tool.js.map