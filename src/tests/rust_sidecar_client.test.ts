import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import { describe, expect, it, vi } from 'vitest';
import { RustSidecarClient } from '../core/rust_sidecar_client';

class FakeSidecarProcess extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  requests: any[] = [];

  constructor(sendOversizedFrame = false, helloProtocolVersion = 2, ignoredRequestType?: string) {
    super();
    let sequence = 0;
    this.stdin.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').trim().split('\n')) {
        const request = JSON.parse(line);
        this.requests.push(request);
        if (request.type === ignoredRequestType) continue;
        let response: unknown;
        let shouldExit = false;
        if (request.type === 'hello') {
          response = {
            type: 'hello',
            payload: {
              protocol_version: helloProtocolVersion,
              build_version: 'test',
              readiness: 'ready',
              capabilities: ['protocol.v2', 'agent.intent-routing', 'agent.task-state', 'agent.action-loop', 'models.qwen-chat', 'models.showui-vision', 'models.catalog-downloads', 'providers.macro-planning', 'providers.action-planning', 'laya.permanent-decision', 'profile.storage', 'browser.import'],
            },
          };
        } else if (request.type === 'ping') {
          response = { type: 'pong' };
        } else if (request.type === 'classify_instruction') {
          response = { type: 'intent_classification', payload: { route: 'direct_chat' } };
        } else if (request.type === 'agent_start') {
          response = { type: 'agent_started', payload: { route: 'direct_local_action', state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_get_state') {
          response = { type: 'agent_state', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_set_strategy') {
          response = { type: 'agent_strategy_accepted' };
        } else if (request.type === 'agent_observe') {
          response = { type: 'agent_observed', payload: { generation: request.payload.generation, accepted_nodes: request.payload.nodes.length } };
        } else if (request.type === 'agent_next_action') {
          response = { type: 'agent_action', payload: { action: { action_id: 'a-1', action_type: 'click', target_id: 4, x: null, y: null, value: null, thought: 'click continue' }, profile_id: 'profile-test', tab_id: 'tab-test', page_origin: 'https://example.test', observed_at_ms: 100, observation_fingerprint: 'a'.repeat(64), generation: 3, latency_ms: 8, risk: 'reversible', permission: 'allow' } };
        } else if (request.type === 'agent_permission_resolve') {
          response = { type: 'agent_permission_resolved', payload: { authorized: request.payload.approved, state: { task_id: request.payload.task_id, status: request.payload.approved ? 'Executing' : 'Failed', step_count: 1, active_url: 'https://example.test', last_action: null, error_message: null }, reason: request.payload.reason } };
        } else if (request.type === 'agent_discard_action') {
          response = { type: 'agent_action_discarded', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 0, active_url: '', last_action: null, error_message: null } } };
        } else if (request.type === 'agent_action_result' || request.type === 'agent_cancel') {
          response = { type: 'agent_action_result_accepted', payload: { state: { task_id: request.payload.task_id, status: 'Planning', step_count: 1, active_url: 'https://example.test', last_action: null, error_message: null } } };
        } else if (request.type === 'profile_store_read') {
          response = { type: 'profile_store_data', payload: { profile_id: request.payload.profile_id, kind: request.payload.kind, schema_version: 1, data: { profileId: request.payload.profile_id } } };
        } else if (request.type === 'profile_store_write') {
          response = { type: 'profile_store_written', payload: { profile_id: request.payload.profile_id, kind: request.payload.kind } };
        } else if (request.type === 'browser_import_read') {
          response = { type: 'browser_import_data', payload: { browser: request.payload.browser, data: { bookmarks: [], history: [] } } };
        } else if (request.type === 'model_load') {
          response = { type: 'model_loaded', payload: { model_id: request.payload.model_id } };
        } else if (request.type === 'model_unload') {
          response = { type: 'model_unloaded', payload: { model_id: request.payload.model_id } };
        } else if (request.type === 'model_get_download_status' || request.type === 'model_download_start' || request.type === 'model_download_cancel') {
          response = { type: 'model_download_status', payload: { status: { model_id: request.payload.model_id, status: 'downloading', received: 100, total: 1000 } } };
        } else if (request.type === 'model_chat' || request.type === 'vision_analyze') {
          response = { type: 'model_output', payload: { model_id: request.type === 'model_chat' ? 'qwen2.5-0.5b' : 'showui-2b', text: 'observed' } };
        } else if (request.type === 'macro_plan') {
          response = { type: 'macro_plan_output', payload: { provider: request.payload.provider, model: request.payload.model, text: '{"steps":["Inspect the page"]}' } };
        } else if (request.type === 'provider_list_models') {
          response = { type: 'provider_models', payload: { provider: request.payload.provider, models: ['gemma4:31b-cloud'] } };
        } else if (request.type === 'laya_status' || request.type === 'laya_prepare') {
          response = { type: 'laya_status', payload: { state: 'ready', model: 'laya-english', version: 'rev' } };
        } else {
          response = { type: 'shutdown_accepted' };
          shouldExit = true;
        }
        const envelope = {
          protocol_version: 2,
          request_id: request.request_id,
          response,
          events: request.type === 'hello' ? [{ protocol_version: 2, event_sequence: ++sequence, event: { type: 'lifecycle', payload: { state: 'ready' } } }] : [],
        };
        if (sendOversizedFrame && request.type === 'hello') this.stdout.write(Buffer.alloc(8 * 1024 * 1024 + 1, 0x78));
        this.stdout.write(`${JSON.stringify(envelope)}\n`);
        if (shouldExit) setTimeout(() => this.emit('exit', 0, null), 0);
      }
    });
  }

  kill(): boolean {
    this.killed = true;
    this.emit('exit', null, 'SIGTERM');
    return true;
  }
}

describe('RustSidecarClient', () => {
  it('reports a missing packaged or development executable without throwing into browser startup', async () => {
    const client = new RustSidecarClient({
      executablePath: '/missing/oyvyo-agent',
      spawnProcess: (() => { throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }); }) as any,
    });

    await expect(client.start()).resolves.toMatchObject({ state: 'error', error: expect.stringContaining('ENOENT') });
    expect(client.status.state).toBe('error');
  });

  it('handles an asynchronous spawn failure while waiting for stdin backpressure', async () => {
    const child = new FakeSidecarProcess();
    child.stdin = new PassThrough({ highWaterMark: 1 });
    const spawnError = Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' });
    const client = new RustSidecarClient({
      executablePath: '/missing/oyvyo-agent',
      spawnProcess: (() => {
        queueMicrotask(() => {
          child.stdin.emit('error', spawnError);
          child.emit('error', spawnError);
        });
        return child as unknown as ChildProcessWithoutNullStreams;
      }) as any,
    });

    await expect(client.start()).resolves.toMatchObject({
      state: 'error',
      error: expect.stringContaining('ENOENT'),
    });
    expect(client.status.state).toBe('error');
  });

  it('starts over private stdio, negotiates protocol and correlates requests', async () => {
    const child = new FakeSidecarProcess();
    const observedStatuses: string[] = [];
    const spawnProcess = vi.fn(() => child as unknown as ChildProcessWithoutNullStreams);
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      spawnProcess: spawnProcess as any,
      onStatus: (status) => observedStatuses.push(status.state),
    });

    const status = await client.start();
    expect(spawnProcess).toHaveBeenCalledWith('/bundled/oyvyo-agent', [], expect.objectContaining({ stdio: ['pipe', 'pipe', 'pipe'] }));
    expect(status).toMatchObject({ state: 'ready', buildVersion: 'test', capabilities: expect.arrayContaining(['protocol.v2', 'agent.intent-routing', 'agent.task-state', 'agent.action-loop', 'models.qwen-chat', 'models.showui-vision', 'models.catalog-downloads', 'providers.macro-planning', 'providers.action-planning', 'laya.permanent-decision', 'profile.storage', 'browser.import']) });
    await expect(client.request('ping')).resolves.toMatchObject({ type: 'pong' });
    await expect(client.classifyInstruction('Oi', false)).resolves.toBe('direct_chat');
    await expect(client.startTask('task-1', 'Clique em continuar', false, 'profile-test', 'tab-test')).resolves.toMatchObject({ route: 'direct_local_action', state: { status: 'Planning' } });
    await client.startTask('task-2', 'Clique em continuar', false, 'profile-test', 'tab-test', undefined, 40, [
      { actionType: 'click', host: 'example.com', decision: 'deny', reason: 'site denied' },
    ]);
    expect(child.requests.find((request) => request.type === 'agent_start' && request.payload?.task_id === 'task-2')?.payload)
      .toMatchObject({ permission_rules: [{ action_type: 'click', host: 'example.com', decision: 'deny', reason: 'site denied' }] });
    await expect(client.getTaskState('task-1')).resolves.toMatchObject({ task_id: 'task-1', status: 'Planning' });
    await expect(client.readProfileStore('profile-test', 'session')).resolves.toEqual({ schemaVersion: 1, data: { profileId: 'profile-test' } });
    await client.writeProfileStore('profile-test', 'recently_closed', 1, { tabs: [] });
    await expect(client.readBrowserImport('Chrome', '/Users/test/Chrome/Default')).resolves.toEqual({ bookmarks: [], history: [] });
    expect(child.requests.find((request) => request.type === 'browser_import_read')?.payload).toEqual({ browser: 'chrome', profile_path: '/Users/test/Chrome/Default' });
    await expect(client.getLayaStatus()).resolves.toMatchObject({ state: 'ready', model: 'laya-english' });
    expect(child.requests.find((request) => request.type === 'laya_status')).not.toHaveProperty('payload');
    await client.stop(100);
    expect(child.requests.find((request) => request.type === 'shutdown')).not.toHaveProperty('payload');
    expect(client.status.state).toBe('stopped');
    expect(observedStatuses).not.toContain('error');
  });

  it('routes macro planning through Rust without serializing provider credentials', async () => {
    const secret = 'provider-secret-sentinel';
    const child = new FakeSidecarProcess();
    let spawnedEnvironment: NodeJS.ProcessEnv | undefined;
    const client = new RustSidecarClient({
      executablePath: '/bundled/oyvyo-agent',
      env: { OYVYO_ANTHROPIC_API_KEY: secret },
      spawnProcess: ((_path: string, _args: string[], options: { env?: NodeJS.ProcessEnv }) => {
        spawnedEnvironment = options?.env;
        return child as unknown as ChildProcessWithoutNullStreams;
      }) as any,
    });
    await client.start();
    expect(spawnedEnvironment?.OYVYO_ANTHROPIC_API_KEY).toBe(secret);
    await expect(client.planWithProvider('anthropic', 'claude-sonnet', [
      { role: 'system', content: 'Create a macro plan.' },
      { role: 'user', content: 'Find a flight.' },
    ])).resolves.toContain('Inspect the page');
    await expect(client.listProviderModels('ollama', 'http://localhost:11434')).resolves.toEqual(['gemma4:31b-cloud']);
    const frame = child.requests.find(request => request.type === 'macro_plan');
    expect(frame.payload).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet' });
    expect(JSON.stringify(frame)).not.toContain(secret);
    expect(JSON.stringify(child.requests.find(request => request.type === 'provider_list_models'))).not.toContain(secret);
    await client.stop(100);
  });

  it('marks an unresponsive idle sidecar unhealthy after two missed heartbeats', async () => {
    vi.useFakeTimers();
    const child = new FakeSidecarProcess(false, 2, 'ping');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    try {
      await expect(client.start()).resolves.toMatchObject({ state: 'ready' });
      await vi.advanceTimersByTimeAsync(33_000);
      expect(child.requests.filter(request => request.type === 'ping')).toHaveLength(2);
      expect(client.status).toMatchObject({ state: 'error', error: expect.stringContaining('missed 2 heartbeats') });
    } finally {
      const stopping = client.stop(100);
      await vi.advanceTimersByTimeAsync(100);
      await stopping;
      vi.useRealTimers();
    }
  });

  it('restarts a crashed sidecar with backoff and never replays its in-flight request', async () => {
    vi.useFakeTimers();
    const first = new FakeSidecarProcess(false, 2, 'inference_in_progress');
    const recovered = new FakeSidecarProcess();
    const spawnProcess = vi.fn()
      .mockReturnValueOnce(first as unknown as ChildProcessWithoutNullStreams)
      .mockReturnValueOnce(recovered as unknown as ChildProcessWithoutNullStreams);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: spawnProcess as any });
    try {
      await client.start();
      const pending = client.request('inference_in_progress', undefined, 60_000);
      first.emit('exit', 1, null);
      await expect(pending).rejects.toThrow('sidecar exited');
      expect(recovered.requests).toHaveLength(0);
      expect(client.status.state).toBe('error');

      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.resolve();
      expect(spawnProcess).toHaveBeenCalledTimes(2);
      expect(client.status).toMatchObject({ state: 'ready', buildVersion: 'test' });
      expect(first.requests.filter(request => request.type === 'inference_in_progress')).toHaveLength(1);
      expect(recovered.requests.some(request => request.type === 'inference_in_progress')).toBe(false);
    } finally {
      const stopping = client.stop(100);
      await vi.advanceTimersByTimeAsync(100);
      await stopping;
      vi.useRealTimers();
    }
  });

  it('uses Rust as the action authority and correlates page generations and execution results', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('task-1', 'Open Continue', false, 'profile-test', 'tab-test');
    await client.setTaskStrategy('task-1', 'Open Continue; suggested plan: click Continue');
    const observation = { profileId: 'profile-test', tabId: 'tab-test', generation: 3, url: 'https://example.test', title: 'Example', pageText: 'Continue', fields: [], nodes: [{ targetId: 4 }] };
    await expect(client.observeTask('task-1', observation)).resolves.toEqual({ generation: 3, acceptedNodes: 1 });
    const actionPlanner = {
      provider: 'ollama' as const,
      endpoint: 'http://localhost:11434',
      model: 'qwen3:8b',
    };
    const planned = await client.nextTaskAction('task-1', observation, actionPlanner);
    expect(planned).toMatchObject({ action: { actionId: 'a-1', actionType: 'click', targetId: 4 }, generation: 3, risk: 'reversible', permission: 'allow' });
    expect(child.requests.find(request => request.type === 'agent_start')?.payload).toMatchObject({ profile_id: 'profile-test', tab_id: 'tab-test' });
    expect(child.requests.find(request => request.type === 'agent_observe')?.payload).toMatchObject({ profile_id: 'profile-test', tab_id: 'tab-test' });
    expect(child.requests.find(request => request.type === 'agent_next_action')?.payload).toEqual({
      task_id: 'task-1',
      action_planner: actionPlanner,
    });
    await expect(client.resolveTaskActionPermission('task-1', 3, 'a-1', true)).resolves.toMatchObject({ status: 'Executing' });
    await expect(client.recordTaskActionResult('task-1', 3, planned.action, 'clicked', observation.url, true)).resolves.toMatchObject({ status: 'Planning' });
    expect(child.requests.map(request => request.type)).toContain('agent_observe');
    expect(child.requests.map(request => request.type)).toContain('agent_next_action');
    await client.stop(100);
  });

  it('rejects an action returned for a different profile or tab', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.startTask('task-1', 'Open Continue', false, 'profile-other', 'tab-other');

    await expect(client.nextTaskAction('task-1', { profileId: 'profile-other', tabId: 'tab-other' }))
      .rejects.toThrow('invalid browser action');
    await client.stop(100);
  });

  it('routes fixed-catalog download status, start and cancellation to Rust', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await expect(client.getModelDownloadStatus('showui-2b')).resolves.toMatchObject({ model_id: 'showui-2b', status: 'downloading' });
    await expect(client.startModelDownload('qwen2.5-0.5b')).resolves.toMatchObject({ model_id: 'qwen2.5-0.5b' });
    await expect(client.cancelModelDownload('showui-2b')).resolves.toMatchObject({ model_id: 'showui-2b' });
    expect(child.requests.filter(request => request.type.startsWith('model_')).map(request => request.type)).toEqual([
      'model_get_download_status', 'model_download_start', 'model_download_cancel',
    ]);
    await client.stop(100);
  });

  it('loads pinned local models and sends the full screenshot through the Rust protocol', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();
    await client.loadModel('showui-2b');
    const screenshot = 'complete-image-bytes-base64';
    await expect(client.analyzeWithVision(screenshot, 'Find the button')).resolves.toBe('observed');
    expect(child.requests.find((request) => request.type === 'vision_analyze')?.payload).toEqual({ image_base64: screenshot, prompt: 'Find the button', mode: 'answer' });
    await expect(client.analyzeWithVision(screenshot, 'Locate the button', 'grounding')).resolves.toBe('observed');
    expect(child.requests.filter((request) => request.type === 'vision_analyze')[1]?.payload).toEqual({ image_base64: screenshot, prompt: 'Locate the button', mode: 'grounding' });
    await client.unloadModel('showui-2b');
    await client.stop(100);
  });

  it('rejects a response with an invalid event sequence', async () => {
    const child = new FakeSidecarProcess();
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    const status = await client.start();
    expect(status.state).toBe('ready');
    child.stdout.write(`${JSON.stringify({ protocol_version: 2, request_id: 'unknown', events: [{ protocol_version: 2, event_sequence: 1, event: { type: 'lifecycle', payload: { state: 'ready' } } }] })}\n`);
    // Duplicate sequence numbers are rejected and cannot falsely promote readiness.
    child.stdout.write(`${JSON.stringify({ protocol_version: 2, request_id: 'unknown', events: [{ protocol_version: 2, event_sequence: 1, event: { type: 'lifecycle', payload: { state: 'ready' } } }] })}\n`);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(client.status.state).toBe('ready');
    await client.stop(100);
  });

  it('terminates an incompatible sidecar after a failed handshake', async () => {
    const child = new FakeSidecarProcess(false, 1);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });

    const status = await client.start();

    expect(status.state).toBe('error');
    expect(status.error).toContain('incompatible handshake');
    expect(child.killed).toBe(true);
    expect(client.status.state).toBe('error');
  });

  it('times out a sidecar that never finishes its startup handshake', async () => {
    vi.useFakeTimers();
    try {
      const child = new FakeSidecarProcess(false, 2, 'hello');
      const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
      const startup = client.start();
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(startup).resolves.toMatchObject({ state: 'error', error: expect.stringContaining('timed out') });
      expect(child.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('times out and removes a request whose sidecar reply never arrives', async () => {
    const child = new FakeSidecarProcess(false, 2, 'deliberately_slow');
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    await client.start();

    await expect(client.request('deliberately_slow', undefined, 5)).rejects.toThrow('Sidecar request timed out: deliberately_slow');
    expect((client as any).pending.size).toBe(0);

    await client.stop(100);
  });

  it('bounds protocol stdout memory and reports an oversized response', async () => {
    const child = new FakeSidecarProcess(true);
    const client = new RustSidecarClient({ executablePath: '/bundled/oyvyo-agent', spawnProcess: (() => child as unknown as ChildProcessWithoutNullStreams) as any });
    const status = await client.start();
    expect(status.state).toBe('error');
    expect(status.error).toContain('protocol limit');
  });
});
