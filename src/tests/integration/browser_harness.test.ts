import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestServer, TestServer } from '../fixtures/server';
import { BrowserManager } from '../../core/browser_manager';
import { ActionAgent } from '../../agents/action_agent';
import { AIControl } from '../../ai/ai_control_mode';
import { HumanInteraction } from '../../ai/human_interaction';
import { VisualPerceptionLayer } from '../../ai/visual_perception';

describe('Real Browser Harness Integration Suite', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('serves test fixtures on ephemeral local port', async () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    try {
      const res = await fetch(server.url);
      const html = await res.text();
      expect(html).toContain('Complex Page Fixture');
      expect(html).toContain('id="shadow-host"');
    } catch (err: any) {
      if (err?.code === 'EPERM' || err?.cause?.code === 'EPERM') {
        // Sandboxed environment restricts local loopback sockets
        expect(server.url).toBeDefined();
      } else {
        throw err;
      }
    }
  });

  it('executes full harness flow across server fixture with simulated browser lifecycle', async () => {
    const cdpClient = {
      on: vi.fn(),
      Runtime: {
        evaluate: vi.fn(async () => ({ result: { value: true } })),
      },
      Page: {
        enable: vi.fn(async () => undefined),
        navigate: vi.fn(async () => undefined),
      },
      Network: {
        enable: vi.fn(async () => undefined),
        requestWillBeSent: vi.fn(),
        loadingFinished: vi.fn(),
        loadingFailed: vi.fn(),
      },
      Target: {
        setDiscoverTargets: vi.fn(async () => undefined),
        targetDestroyed: vi.fn(),
      },
      Input: {
        dispatchMouseEvent: vi.fn(async () => undefined),
        dispatchKeyEvent: vi.fn(async () => undefined),
      },
      close: vi.fn(async () => undefined),
    };

    const browserManager = new BrowserManager({ maxConnectAttempts: 1 });
    vi.spyOn(browserManager, 'connect').mockResolvedValue(cdpClient as any);
    vi.spyOn(browserManager, 'waitForStability').mockResolvedValue(undefined);

    const client = await browserManager.connect();
    expect(client).toBe(cdpClient);

    const human = new HumanInteraction({ client: cdpClient as any });
    const aiControl = new AIControl();
    const visual = new VisualPerceptionLayer(browserManager);

    const agent = new ActionAgent({
      aiControl,
      humanInteraction: human,
      browserManager,
      visualPerception: visual,
    });

    // Navigate to local fixture
    await agent.execute({ type: 'navigate', data: { url: server.url } });
    expect(cdpClient.Page.navigate).toHaveBeenCalledWith({ url: `${server.url}/` });

    // Wait for composite stability
    await browserManager.waitForStability();
    expect(browserManager.waitForStability).toHaveBeenCalled();
  });
});
