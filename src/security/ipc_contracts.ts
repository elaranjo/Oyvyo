import type { WebContents } from 'electron';

export const MAX_CHAT_PAYLOAD_BYTES = 64 * 1024; // 64 KB limit

export interface ChatMessagePayload {
  text: string;
  requestId?: string;
}

export interface ChatMessageResult {
  success: boolean;
  error?: string;
  requestId?: string;
}

export interface StreamSession {
  requestId: string;
  tabId: string;
  webContentsId: number;
  status: 'active' | 'completed' | 'cancelled' | 'error';
  createdAt: number;
}

/**
 * Validates chat message payload structure and size bounds.
 */
export function validateChatPayload(payload: unknown): { valid: boolean; error?: string; text?: string; requestId?: string } {
  if (!payload || typeof payload !== 'object' && typeof payload !== 'string') {
    return { valid: false, error: 'INVALID_PAYLOAD_TYPE' };
  }

  let text = '';
  let requestId: string | undefined;

  if (typeof payload === 'string') {
    text = payload;
  } else {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.text !== 'string') {
      return { valid: false, error: 'MISSING_TEXT_FIELD' };
    }
    text = obj.text;
    if (typeof obj.requestId === 'string') {
      requestId = obj.requestId;
    }
  }

  const byteLength = Buffer.byteLength(text, 'utf-8');
  if (byteLength === 0) {
    return { valid: false, error: 'EMPTY_PAYLOAD' };
  }

  if (byteLength > MAX_CHAT_PAYLOAD_BYTES) {
    return { valid: false, error: 'PAYLOAD_OVERSIZED' };
  }

  return { valid: true, text, requestId: requestId || `req-${Date.now()}-${Math.random().toString(36).substr(2, 6)}` };
}

/**
 * Validates that an incoming IPC call originates from an authorized renderer webContents
 * and not from untrusted remote frames or foreign webContents.
 */
export function validateIpcSender(sender: WebContents, authorizedWebContentsId?: number): boolean {
  if (!sender || sender.isDestroyed()) return false;
  if (authorizedWebContentsId !== undefined && sender.id !== authorizedWebContentsId) {
    return false;
  }
  return true;
}

/**
 * Stream and Request Lifecycle Manager to track active streams per window/request
 * and guarantee exactly one terminal event with proper teardown.
 */
export class StreamLifecycleManager {
  private activeStreams = new Map<string, StreamSession>();

  public startStream(requestId: string, tabId: string, webContentsId: number): StreamSession {
    // If existing stream with same requestId exists, cancel it first
    if (this.activeStreams.has(requestId)) {
      this.terminateStream(requestId, 'cancelled');
    }

    const session: StreamSession = {
      requestId,
      tabId,
      webContentsId,
      status: 'active',
      createdAt: Date.now(),
    };
    this.activeStreams.set(requestId, session);
    return session;
  }

  public getStream(requestId: string): StreamSession | undefined {
    return this.activeStreams.get(requestId);
  }

  public terminateStream(requestId: string, reason: 'completed' | 'cancelled' | 'error'): StreamSession | undefined {
    const session = this.activeStreams.get(requestId);
    if (!session || session.status !== 'active') {
      return undefined;
    }

    session.status = reason;
    this.activeStreams.delete(requestId);
    return session;
  }

  public cleanupForWebContents(webContentsId: number): StreamSession[] {
    const terminated: StreamSession[] = [];
    for (const [id, session] of this.activeStreams.entries()) {
      if (session.webContentsId === webContentsId && session.status === 'active') {
        session.status = 'cancelled';
        this.activeStreams.delete(id);
        terminated.push(session);
      }
    }
    return terminated;
  }

  public cleanupForTab(tabId: string): StreamSession[] {
    const terminated: StreamSession[] = [];
    for (const [id, session] of this.activeStreams.entries()) {
      if (session.tabId === tabId && session.status === 'active') {
        session.status = 'cancelled';
        this.activeStreams.delete(id);
        terminated.push(session);
      }
    }
    return terminated;
  }

  public getActiveCount(): number {
    return this.activeStreams.size;
  }
}

export const streamLifecycleManager = new StreamLifecycleManager();
