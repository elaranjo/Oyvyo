import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

describe('production chat Rust authority', () => {
  it('does not contain an environment switch back to the legacy TypeScript agent loop', () => {
    const chat = fs.readFileSync(path.resolve(process.cwd(), 'src/main/chat.ts'), 'utf8');
    expect(chat).toContain('runBrowserTask({ instruction: text');
    expect(chat).not.toContain('OYVYO_AGENT_RUNTIME_LEGACY');
    expect(chat).not.toContain('runAssistantInteraction');
  });

  it('does not open a second SQLite checklist writer when the Electron agent modules load', () => {
    const runtime = fs.readFileSync(path.resolve(process.cwd(), 'src/agents/agent_loop_runtime.ts'), 'utf8');
    expect(runtime).toContain('export const defaultChecklistStore = new MemoryChecklistStore()');
    expect(runtime).not.toContain('SqliteChecklistStore');
    expect(runtime).not.toContain('better-sqlite3');
  });

  it('does not initialize duplicate Node model/provider clients in the Electron main process', () => {
    const main = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
    const settings = fs.readFileSync(path.resolve(process.cwd(), 'src/main/settings.ts'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    expect(main).not.toContain('new LocalModels(');
    expect(main).not.toContain('await localModels.initialize()');
    expect(settings).not.toContain('new OllamaClient(');
    expect(settings).not.toContain("require('../ai/anthropic_client')");
    expect(settings).not.toContain("require('../ai/gemini_client')");
    for (const packageName of [
      '@anthropic-ai/sdk', '@google/genai', 'ollama', 'better-sqlite3',
      '@receptron/laya', 'onnxruntime-node', 'node-llama-cpp',
    ]) {
      expect(manifest.dependencies).not.toHaveProperty(packageName);
    }
    expect(main).toContain('new EmbeddedModels({ getSidecar: () => rustSidecar })');
  });
});
