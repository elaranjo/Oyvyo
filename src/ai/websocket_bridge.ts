import WebSocket, { WebSocketServer } from 'ws';
import type { ServerOptions } from 'ws';
import { ActionAgent } from '../agents/action_agent';
import type { ActionCommand } from '../agents/action_agent';
import type { ActionQueueSnapshot } from '../agents/action_queue';
import type {
  AssistantProgressEvent,
  CommandExecutionSummary,
  PlanStep,
} from './assistant_response';
import { t } from '../i18n/i18n';

export interface BridgeServerOptions extends ServerOptions {
  port: number;
}

export type BridgeMessageType = 'chat' | 'action' | 'status' | 'settings' | 'cdpStatus';

export interface BridgeMessage {
  type: BridgeMessageType;
  // Mensagens 'chat': id da mensagem no painel — permite à UI atualizar a
  // bolha existente em vez de duplicá-la.
  id?: string;
  text?: string;
  command?: ActionCommand;
  // 'AI' | 'USER' em mensagens 'status'/'action'; modo do plano do agente
  // ('analyze' | 'execute_plan' | 'verify_result') em mensagens 'chat'.
  mode?: string;
  lastAction?: string;
  busy?: boolean;
  thinking?: string;
  // PlanStep[] em mensagens 'chat' (plano exibido no painel);
  // ActionCommand[] em mensagens 'status' (fila de comandos em execução).
  plan?: PlanStep[] | ActionCommand[];
  currentStep?: number;
  execution?: CommandExecutionSummary[];
  success?: boolean;
  progress?: AssistantProgressEvent;
  queue?: ActionQueueSnapshot;
  connected?: boolean;
  data?: unknown;
}

/**
 * WebSocketBridge routes messages between UI clients, local agents and remote
 * model backends (e.g. Ollama Cloud). It can run as both a server (for UIs) and
 * a client (for upstream model providers).
 */
export class WebSocketBridge {
  private readonly agent: ActionAgent;
  private server?: WebSocketServer;
  private readonly sockets = new Set<WebSocket>();
  private remoteConnection?: WebSocket;
  private statusHandler?: (message: BridgeMessage, origin: WebSocket) => void;
  private chatHandler?: (message: string, origin: WebSocket) => Promise<void>;
  private settingsHandler?: (settings: unknown, origin: WebSocket) => Promise<void>;

  constructor(options: { agent: ActionAgent }) {
    this.agent = options.agent;
  }

  public startServer(options: BridgeServerOptions & { host?: string }): void {
    if (this.server) {
      return;
    }
    const { host = '127.0.0.1', ...serverOptions } = options;
    this.server = new WebSocketServer({ ...serverOptions, host });
    this.server.on('connection', (socket) => this.registerSocket(socket));
    this.server.on('listening', () => {
      // eslint-disable-next-line no-console
      console.info(`[WebSocketBridge] Listening on ${host}:${options.port}`);
    });
  }

  public async connectRemote(url: string): Promise<void> {
    if (this.remoteConnection) {
      this.remoteConnection.terminate();
    }
    const remote = new WebSocket(url);
    this.remoteConnection = remote;
    remote.on('open', () => {
      // eslint-disable-next-line no-console
      console.info(`[WebSocketBridge] Connected to remote ${url}`);
    });
    remote.on('message', (raw) => this.handleIncoming(raw.toString(), remote));
    remote.on('close', () => {
      // eslint-disable-next-line no-console
      console.info(t('websocket.remote_closed'));
    });
  }

  public broadcast(message: BridgeMessage): void {
    const data = JSON.stringify(message);
    for (const socket of this.sockets) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    }
  }

  public sendStatus(payload: {
    mode: 'AI' | 'USER';
    lastAction?: string;
    busy?: boolean;
    thinking?: string;
    plan?: ActionCommand[];
    execution?: CommandExecutionSummary[];
    success?: boolean;
    progress?: AssistantProgressEvent;
    queue?: ActionQueueSnapshot;
  }): void {
    this.broadcast({ type: 'status', ...payload });
  }

  public sendCdpStatus(connected: boolean): void {
    this.broadcast({ type: 'cdpStatus', connected });
  }

  public onStatus(handler: (message: BridgeMessage, origin: WebSocket) => void): void {
    this.statusHandler = handler;
  }

  public onChat(handler: (message: string, origin: WebSocket) => Promise<void>): void {
    this.chatHandler = handler;
  }

  public onSettings(
    handler: (settings: unknown, origin: WebSocket) => Promise<void>,
  ): void {
    this.settingsHandler = handler;
  }

  public stop(): void {
    this.server?.close();
    for (const socket of this.sockets) {
      socket.terminate();
    }
    this.remoteConnection?.close();
    this.sockets.clear();
    this.remoteConnection = undefined;
    this.server = undefined;
  }

  private registerSocket(socket: WebSocket): void {
    this.sockets.add(socket);
    socket.on('message', (raw) => this.handleIncoming(raw.toString(), socket));
    socket.on('close', () => this.sockets.delete(socket));
  }

  private async handleIncoming(raw: string, origin: WebSocket): Promise<void> {
    try {
      const payload = JSON.parse(raw) as BridgeMessage;
      if (payload.type === 'chat' && payload.text) {
        if (this.chatHandler) {
          await this.chatHandler(payload.text, origin);
        } else {
          await this.agent.interpret(payload.text);
        }
        this.forwardMessage(payload, origin);
      } else if (payload.type === 'action' && payload.command) {
        await this.agent.execute(payload.command);
      } else if (payload.type === 'status') {
        this.statusHandler?.(payload, origin);
        this.forwardStatus(payload, origin);
      } else if (payload.type === 'settings' && payload.data) {
        if (this.settingsHandler) {
          await this.settingsHandler(payload.data, origin);
        }
        this.forwardMessage(payload, origin);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('[WebSocketBridge] Failed to handle message', error);
    }
  }

  private forwardMessage(message: BridgeMessage, origin: WebSocket): void {
    const data = JSON.stringify(message);
    for (const socket of this.sockets) {
      if (socket !== origin && socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    }
    if (this.remoteConnection && this.remoteConnection !== origin && this.remoteConnection.readyState === WebSocket.OPEN) {
      this.remoteConnection.send(data);
    }
  }

  private forwardStatus(message: BridgeMessage, origin: WebSocket): void {
    const data = JSON.stringify(message);
    for (const socket of this.sockets) {
      if (socket !== origin && socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    }
  }
}

export default WebSocketBridge;
