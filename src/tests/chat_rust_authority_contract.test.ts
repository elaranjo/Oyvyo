import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

describe('production chat Rust authority', () => {
  it('does not contain an environment switch back to the legacy TypeScript agent loop', () => {
    const chat = fs.readFileSync(path.resolve(process.cwd(), 'src/main/chat.ts'), 'utf8');
    expect(chat).toContain('runBrowserTask({ instruction: resumeCheckpoint?.objective ?? text');
    expect(chat).not.toContain('OYVYO_AGENT_RUNTIME_LEGACY');
    expect(chat).not.toContain('runAssistantInteraction');
  });

  it('has no retired loop, checklist writer or optional WebSocket action entry', () => {
    const main = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
    const executor = fs.readFileSync(path.resolve(process.cwd(), 'src/agents/command_executor.ts'), 'utf8');
    const agent = fs.readFileSync(path.resolve(process.cwd(), 'src/agents/action_agent.ts'), 'utf8');
    expect(main).not.toContain('OYVYO_ENABLE_LOCAL_WS');
    expect(main).not.toContain('OYVYO_REMOTE_WS');
    expect(agent).not.toContain('attachWebSocket');
    expect(executor).not.toContain('better-sqlite3');
    for (const retired of ['ai/assistant_response.ts', 'agents/agent_loop_runtime.ts', 'ai/websocket_bridge.ts', 'core/agentic_core.ts', 'ai/llm_gateway.ts']) {
      expect(fs.existsSync(path.resolve(process.cwd(), 'src', retired))).toBe(false);
    }
  });

  it('does not initialize duplicate Node model/provider clients in the Electron main process', () => {
    const main = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
    const settings = fs.readFileSync(path.resolve(process.cwd(), 'src/main/settings.ts'), 'utf8');
    expect(main).not.toContain('new LocalModels(');
    expect(main).not.toContain('await localModels.initialize()');
    expect(settings).not.toContain('new OllamaClient(');
    expect(settings).not.toContain("require('../ai/anthropic_client')");
    expect(settings).not.toContain("require('../ai/gemini_client')");
    expect(main).toContain('new EmbeddedModels({ getSidecar: () => rustSidecar })');
  });
});
