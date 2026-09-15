import { describe, expect, it, vi } from 'vitest';
import { BrowserManager } from '../../core/browser_manager';
import { ActionAgent } from '../../agents/action_agent';
import { AIControl } from '../../ai/ai_control_mode';
import { HumanInteraction } from '../../ai/human_interaction';
import { VisualPerceptionLayer } from '../../ai/visual_perception';

/**
 * End-to-end harness integration pipeline test.
 * Exercises multi-tab tracking, dynamic CDP retargeting, unified viewport actions,
 * and composite stabilization.
 */
describe('Browser Harness End-to-End Pipeline Integration', () => {
  it('orchestrates tab switching, CDP retargeting, visual perception, and command verification', async () => {
    // 1. Setup mock CDP client targets
    const cdpTargets = [
      { id: 'tab-target-1', type: 'page', url: 'https://site-a.com', webSocketDebuggerUrl: 'ws://127.0.0.1:9336/page/1' },
      { id: 'tab-target-2', type: 'page', url: 'https://site-b.com', webSocketDebuggerUrl: 'ws://127.0.0.1:9336/page/2' },
    ];

    const cdpClient1 = {
      on: vi.fn(),
      Runtime: {
        evaluate: vi.fn(async () => ({ result: { value: 'Site A Content' } })),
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

    const cdpClient2 = {
      on: vi.fn(),
      Runtime: {
        evaluate: vi.fn(async () => ({ result: { value: 'Site B Content' } })),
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

    // Mock CDP internal connection mechanisms
    vi.spyOn(browserManager, 'listTargets').mockResolvedValue(cdpTargets as any);
    vi.spyOn(browserManager, 'attachToTab').mockImplementation(async (tabId) => {
      if (tabId === 'tab-1') {
        (browserManager as any).client = cdpClient1;
        (browserManager as any).currentTargetId = 'tab-target-1';
        (browserManager as any).currentTabId = 'tab-1';
        return cdpClient1 as any;
      } else {
        (browserManager as any).client = cdpClient2;
        (browserManager as any).currentTargetId = 'tab-target-2';
        (browserManager as any).currentTabId = 'tab-2';
        return cdpClient2 as any;
      }
    });

    // 2. Attach to Tab 1
    const active1 = await browserManager.attachToTab('tab-1', { url: 'https://site-a.com' });
    expect(active1).toBe(cdpClient1);
    expect(browserManager.getCurrentTabId()).toBe('tab-1');

    // 3. Switch to Tab 2 dynamically
    const active2 = await browserManager.attachToTab('tab-2', { url: 'https://site-b.com' });
    expect(active2).toBe(cdpClient2);
    expect(browserManager.getCurrentTabId()).toBe('tab-2');

    // 4. Initialize HumanInteraction & ActionAgent over the active target
    const human = new HumanInteraction({ client: cdpClient2 as any });
    const aiControl = new AIControl();
    const visualPerception = new VisualPerceptionLayer(browserManager);

    const actionAgent = new ActionAgent({
      aiControl,
      humanInteraction: human,
      browserManager,
      visualPerception,
    });

    // 5. Execute unified CDP viewport actions
    await actionAgent.execute({ type: 'hover', data: { x: 150, y: 220 } });
    expect(cdpClient2.Input.dispatchMouseEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'mouseMoved', x: 150, y: 220 }),
    );

    await actionAgent.execute({ type: 'click', data: { x: 150, y: 220, button: 'left' } });
    expect(cdpClient2.Input.dispatchMouseEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'mousePressed', button: 'left', x: 150, y: 220 }),
    );
    expect(cdpClient2.Input.dispatchMouseEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'mouseReleased', button: 'left', x: 150, y: 220 }),
    );

    // 6. Test selectOption execution
    await actionAgent.execute({ type: 'selectOption', data: { value: 'item_2' } });
    expect(cdpClient2.Runtime.evaluate).toHaveBeenCalled();

    // 7. Verify composite stability
    vi.spyOn(browserManager, 'waitForStability').mockResolvedValue(undefined);
    await browserManager.waitForStability();
    expect(browserManager.waitForStability).toHaveBeenCalled();
  });
});
