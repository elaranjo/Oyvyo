import type { Client } from 'chrome-remote-interface';
import { BrowserManager } from '../core/browser_manager';
import { HumanInteraction } from '../ai/human_interaction';
import { AIControl } from '../ai/ai_control_mode';
import { ActionAgent } from '../agents/action_agent';
import { WebSocketBridge } from '../ai/websocket_bridge';
import { t } from '../i18n/i18n';

/**
 * Demonstrates how to connect to a Chromium target, perform scripted actions and
 * stream status updates through the WebSocket bridge.
 */
export async function runExampleLoop(): Promise<void> {
  const manager = new BrowserManager();
  const client = await manager.connect();
  if (!client) {
    throw new Error('[example_loop] CDP não conectado — inicie o Chromium com --remote-debugging-port=9222');
  }
  const humanInteraction = new HumanInteraction({ client });
  const aiControl = new AIControl();
  const agent = new ActionAgent({ aiControl, humanInteraction });
  const bridge = new WebSocketBridge({ agent });

  bridge.startServer({ port: 9550 });
  bridge.sendStatus({ mode: 'USER', lastAction: 'example-loop:start' });

  await humanInteraction.moveMouse(320, 240);
  await humanInteraction.click(320, 240, 'left');
  await humanInteraction.typeText(t('example.hello'));
  await humanInteraction.scrollSmooth(600);

  bridge.sendStatus({ mode: aiControl.getMode(), lastAction: 'example-loop:end' });
  await manager.disconnect();
  bridge.stop();
}

if (require.main === module) {
  runExampleLoop().catch((error) => {
    // eslint-disable-next-line no-console
    console.error('[example_loop] failed', error);
    process.exitCode = 1;
  });
}
