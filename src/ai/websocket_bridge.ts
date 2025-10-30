import WebSocket, { WebSocketServer } from 'ws';
import type { ServerOptions } from 'ws';
import type { ActionCommand } from '../agents/action_agent';
import { ActionAgent } from '../agents/action_agent';

export interface BridgeServerOptions extends ServerOptions {
  port: number;
}

export interface BridgeMessage {
  type: 'chat' | 'action' | 'status';
  text?: string;
  command?: ActionCommand;
  mode?: 'AI' | 'USER';
  lastAction?: string;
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

  constructor(options: { agent: ActionAgent }) {
    this.agent = options.agent;
  }

  public startServer(options: BridgeServerOptions): void {
    if (this.server) {
      return;
    }
    this.server = new WebSocketServer(options);
    this.server.on('connection', (socket) => this.registerSocket(socket));
    this.server.on('listening', () => {
      // eslint-disable-next-line no-console
      console.info(`[WebSocketBridge] Listening on port ${options.port}`);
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
      console.info('[WebSocketBridge] Remote connection closed');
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

  public sendStatus(payload: { mode: 'AI' | 'USER'; lastAction?: string }): void {
    this.broadcast({ type: 'status', ...payload });
  }

  public onStatus(handler: (message: BridgeMessage, origin: WebSocket) => void): void {
    this.statusHandler = handler;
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
        await this.agent.interpret(payload.text);
      } else if (payload.type === 'action' && payload.command) {
        await this.agent.execute(payload.command);
      } else if (payload.type === 'status') {
        this.statusHandler?.(payload, origin);
        this.forwardStatus(payload, origin);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('[WebSocketBridge] Failed to handle message', error);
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
