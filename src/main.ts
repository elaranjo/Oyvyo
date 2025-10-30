import fs from 'fs';
import path from 'path';
import { app, BrowserWindow } from 'electron';
import type { Client } from 'chrome-remote-interface';
import { BrowserManager } from './core/browser_manager';
import { AIControl } from './ai/ai_control_mode';
import { HumanInteraction } from './ai/human_interaction';
import { ActionAgent } from './agents/action_agent';
import { WebSocketBridge } from './ai/websocket_bridge';

const WS_PORT = Number(process.env.AETHER_WS_PORT ?? 9424);
const REMOTE_MODEL_URL = process.env.AETHER_REMOTE_WS;
const LOG_DIR = path.resolve(process.cwd(), 'logs');
const SESSION_LOG = path.join(
  LOG_DIR,
  `session-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
);
const CONSENT_FILE_PREFIX = 'consent-';

type SessionLogEntry = Record<string, unknown> & { timestamp: string };

interface AgentExtensions {
  actionAgent: ActionAgent;
  aiControl: AIControl;
  browserManager: BrowserManager;
  humanInteraction: HumanInteraction;
}

let extensions: AgentExtensions | undefined;
let mainWindow: BrowserWindow | null = null;
let bridge: WebSocketBridge | null = null;

const browserManager = new BrowserManager();
const aiControl = new AIControl();

function ensureLogDirectory(): void {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function appendSessionLog(entry: Record<string, unknown>): void {
  ensureLogDirectory();
  const payload: SessionLogEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  fs.appendFileSync(SESSION_LOG, `${JSON.stringify(payload)}\n`, 'utf-8');
}

function recordConsent(status: 'granted' | 'revoked'): void {
  ensureLogDirectory();
  const file = path.join(
    LOG_DIR,
    `${CONSENT_FILE_PREFIX}${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
  );
  const payload = {
    timestamp: new Date().toISOString(),
    status,
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf-8');
}

function createClientStub(): Client {
  const noop = async () => {};
  return {
    Input: {
      dispatchMouseEvent: noop,
      dispatchKeyEvent: noop,
      insertText: noop,
    },
    Runtime: {
      evaluate: noop,
    },
    close: noop,
  } as unknown as Client;
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 720,
    title: 'Aether Browser — Control Panel',
    webPreferences: {
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const htmlPath = path.join(__dirname, 'ui', 'index.html');
  if (fs.existsSync(htmlPath)) {
    await mainWindow.loadFile(htmlPath);
  } else {
    mainWindow.loadURL(
      'data:text/html,<h1>Aether Browser UI bundle missing</h1><p>Run npm run build:ui</p>',
    );
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function initialiseAgents(): Promise<void> {
  const client = (await browserManager.connect()) ?? createClientStub();
  const humanInteraction = new HumanInteraction({ client });

  let lastStatus: { mode: 'AI' | 'USER'; lastAction?: string } | undefined;
  appendSessionLog({ event: 'session-start' });

  const actionAgent = new ActionAgent({
    aiControl,
    humanInteraction,
    statusPublisher: (payload) => {
      const mode =
        (payload.mode as 'AI' | 'USER') ?? (aiControl.getMode() as 'AI' | 'USER');
      const status = {
        mode,
        lastAction: typeof payload.lastAction === 'string' ? payload.lastAction : undefined,
      };
      bridge?.sendStatus(status);
      if (
        !lastStatus ||
        lastStatus.mode !== status.mode ||
        lastStatus.lastAction !== status.lastAction
      ) {
        appendSessionLog({ event: 'status', ...status });
        lastStatus = status;
      }
    },
  });

  extensions = {
    actionAgent,
    aiControl,
    browserManager,
    humanInteraction,
  };
}

async function bootstrap(): Promise<void> {
  await initialiseAgents();
  if (!extensions) {
    throw new Error('Failed to bootstrap agents');
  }

  bridge = new WebSocketBridge({ agent: extensions.actionAgent });
  bridge.startServer({ port: WS_PORT });
  bridge.onStatus((message) => {
    if (
      message.lastAction === 'consent:ai-control:on' ||
      message.lastAction === 'consent:ai-control:off'
    ) {
      recordConsent(
        message.lastAction === 'consent:ai-control:on' ? 'granted' : 'revoked',
      );
      appendSessionLog({ event: 'consent', state: message.lastAction });
    }
  });
  if (REMOTE_MODEL_URL) {
    await bridge.connectRemote(REMOTE_MODEL_URL);
  }

  await app.whenReady();
  await createMainWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });

  app.on('window-all-closed', async () => {
    if (process.platform !== 'darwin') {
      await shutdown();
      app.quit();
    }
  });
}

export async function shutdown(): Promise<void> {
  appendSessionLog({ event: 'session-end' });
  await aiControl.shutdown();
  await browserManager.disconnect();
  bridge?.stop();
  bridge = null;
}

export function getAgentExtensions(): AgentExtensions {
  if (!extensions) {
    throw new Error('Agents not initialised yet');
  }
  return extensions;
}

void bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('[main] bootstrap failed', error);
  appendSessionLog({ event: 'error', message: String(error) });
});
