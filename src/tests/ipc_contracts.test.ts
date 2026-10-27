import { describe, it, expect, beforeEach } from 'vitest';
import {
  validateChatPayload,
  validateIpcSender,
  StreamLifecycleManager,
  MAX_CHAT_PAYLOAD_BYTES,
} from '../security/ipc_contracts';

describe('IPC Contracts and Stream Lifecycle Manager', () => {
  let streamManager: StreamLifecycleManager;

  beforeEach(() => {
    streamManager = new StreamLifecycleManager();
  });

  describe('Payload Validation', () => {
    it('accepts valid string chat message', () => {
      const result = validateChatPayload('Olá mundo');
      expect(result.valid).toBe(true);
      expect(result.text).toBe('Olá mundo');
      expect(result.requestId).toBeDefined();
    });

    it('accepts valid object chat payload with custom requestId', () => {
      const result = validateChatPayload({ text: 'Teste com ID', requestId: 'custom-123' });
      expect(result.valid).toBe(true);
      expect(result.text).toBe('Teste com ID');
      expect(result.requestId).toBe('custom-123');
    });

    it('rejects empty payloads', () => {
      expect(validateChatPayload('').valid).toBe(false);
      expect(validateChatPayload({ text: '' }).valid).toBe(false);
      expect(validateChatPayload(null).valid).toBe(false);
      expect(validateChatPayload(undefined).valid).toBe(false);
    });

    it('rejects malformed payloads missing text field', () => {
      const result = validateChatPayload({ foo: 'bar' });
      expect(result.valid).toBe(false);
      expect(result.error).toBe('MISSING_TEXT_FIELD');
    });

    it('rejects oversized payloads exceeding max byte length', () => {
      const hugeString = 'A'.repeat(MAX_CHAT_PAYLOAD_BYTES + 100);
      const result = validateChatPayload(hugeString);
      expect(result.valid).toBe(false);
      expect(result.error).toBe('PAYLOAD_OVERSIZED');
    });
  });

  describe('Sender Validation', () => {
    it('approves sender matching authorized webContents ID', () => {
      const mockSender = { id: 42, isDestroyed: () => false } as any;
      expect(validateIpcSender(mockSender, 42)).toBe(true);
    });

    it('rejects sender with foreign / unauthorized webContents ID', () => {
      const mockSender = { id: 999, isDestroyed: () => false } as any;
      expect(validateIpcSender(mockSender, 42)).toBe(false);
    });

    it('rejects destroyed sender', () => {
      const mockSender = { id: 42, isDestroyed: () => true } as any;
      expect(validateIpcSender(mockSender, 42)).toBe(false);
    });
  });

  describe('Stream Lifecycle and Terminal Events', () => {
    it('tracks active streams and produces exactly one terminal event on complete', () => {
      const session = streamManager.startStream('req-1', 'tab-100', 1);
      expect(session.status).toBe('active');
      expect(streamManager.getActiveCount()).toBe(1);

      const terminated = streamManager.terminateStream('req-1', 'completed');
      expect(terminated?.status).toBe('completed');
      expect(streamManager.getActiveCount()).toBe(0);

      // Subsequent termination returns undefined (no double terminal event)
      const doubleTerminated = streamManager.terminateStream('req-1', 'completed');
      expect(doubleTerminated).toBeUndefined();
    });

    it('cancels previous stream if new stream starts with same requestId', () => {
      streamManager.startStream('req-dup', 'tab-1', 1);
      const secondSession = streamManager.startStream('req-dup', 'tab-1', 1);

      expect(secondSession.status).toBe('active');
      expect(streamManager.getActiveCount()).toBe(1);
    });

    it('cleans up all active streams for a closed tab', () => {
      streamManager.startStream('req-1', 'tab-A', 1);
      streamManager.startStream('req-2', 'tab-A', 1);
      streamManager.startStream('req-3', 'tab-B', 1);

      expect(streamManager.getActiveCount()).toBe(3);

      const terminated = streamManager.cleanupForTab('tab-A');
      expect(terminated.length).toBe(2);
      expect(terminated[0].status).toBe('cancelled');
      expect(terminated[1].status).toBe('cancelled');
      expect(streamManager.getActiveCount()).toBe(1);
      expect(streamManager.getStream('req-3')).toBeDefined();
    });

    it('cleans up all active streams when webContents closes', () => {
      streamManager.startStream('req-1', 'tab-1', 5);
      streamManager.startStream('req-2', 'tab-2', 5);
      streamManager.startStream('req-3', 'tab-3', 10);

      const terminated = streamManager.cleanupForWebContents(5);
      expect(terminated.length).toBe(2);
      expect(streamManager.getActiveCount()).toBe(1);
      expect(streamManager.getStream('req-3')).toBeDefined();
    });
  });
});
