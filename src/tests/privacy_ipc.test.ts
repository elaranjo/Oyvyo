import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { registerPrivacyIpc } from '../privacy/privacy_ipc';
import { windowContextRegistry } from '../profiles/window_context_registry';
import type { ProfileContext } from '../profiles/schemas';

const { handlers, handleMock, clearDataMock, inventoryMock, policyValues } = vi.hoisted(() => {
  const handlers = new Map<string, (event: any, payload?: any) => Promise<any>>();
  const policyValues = new Map<string, boolean>();
  const clearDataMock = vi.fn(async () => ({ cleared: true }));
  const inventoryMock = vi.fn(async (_session: unknown, partition: string) => ({ partition }));
  const handleMock = vi.fn((channel: string, handler: any) => { handlers.set(channel, handler); });
  return { handlers, handleMock, clearDataMock, inventoryMock, policyValues };
});

vi.mock('electron', () => ({ ipcMain: { handle: handleMock } }));
vi.mock('../privacy/data_cleaner', () => ({
  dataCleanerService: { clearData: clearDataMock },
}));
vi.mock('../privacy/data_inventory', () => ({
  dataInventoryService: { buildInventory: inventoryMock },
}));
vi.mock('../privacy/cookie_policy', () => ({
  cookiePolicyService: {
    isBlockThirdPartyEnabled: (partition: string) => policyValues.get(partition) ?? false,
    setBlockThirdParty: (enabled: boolean, partition: string) => policyValues.set(partition, enabled),
  },
}));

function makeSender(id: number) {
  const sender = new EventEmitter() as any;
  sender.id = id;
  sender.mainFrame = { isDestroyed: () => false, parent: null };
  sender.isDestroyed = () => false;
  return sender;
}

describe('Privacy IPC context isolation', () => {
  const context = {
    id: 'profile-privacy-test',
    name: 'Privacy test',
    partition: 'persist:profile-profile-privacy-test',
    isDefault: false,
    status: 'active',
  } as ProfileContext;
  const session = { id: 'profile-a-session' } as any;
  const resolveSession = vi.fn((partition: string) => partition === context.partition ? session : undefined);
  let sender: any;

  beforeEach(() => {
    handlers.clear();
    policyValues.clear();
    handleMock.mockClear();
    clearDataMock.mockClear();
    inventoryMock.mockClear();
    resolveSession.mockClear();
    windowContextRegistry.clear();
    sender = makeSender(501);
    const ownerWindow = { id: 501, webContents: sender, isDestroyed: () => false } as any;
    windowContextRegistry.bindWindow(ownerWindow, context);
    registerPrivacyIpc({ getSessionForPartition: resolveSession });
  });

  it('uses the sender partition for cookie preferences and rejects renderer-selected partitions', async () => {
    const setHandler = handlers.get('privacy-cookie-policy-set')!;
    const getHandler = handlers.get('privacy-cookie-policy-get')!;
    const event = { sender, senderFrame: sender.mainFrame };

    expect(await setHandler(event, { blockThirdPartyCookies: true })).toMatchObject({ success: true, blockThirdPartyCookies: true });
    expect(await getHandler(event)).toMatchObject({ success: true, blockThirdPartyCookies: true });
    expect(await setHandler(event, { blockThirdPartyCookies: false, partition: 'default' })).toMatchObject({
      success: false,
      error: 'UNAUTHORIZED_CONTEXT',
    });
    expect(await getHandler(event)).toMatchObject({ success: true, blockThirdPartyCookies: true });
    expect(policyValues.get('default')).toBeUndefined();
  });

  it('persists cookie policy through profile settings callbacks', async () => {
    const persisted = new Map<string, boolean>();
    registerPrivacyIpc({
      getSessionForPartition: resolveSession,
      getCookiePolicyForProfile: async (profile) => persisted.get(profile.id) ?? false,
      setCookiePolicyForProfile: async (profile, enabled) => { persisted.set(profile.id, enabled); },
    });
    const event = { sender, senderFrame: sender.mainFrame };
    const setHandler = handlers.get('privacy-cookie-policy-set')!;
    const getHandler = handlers.get('privacy-cookie-policy-get')!;

    expect(await setHandler(event, { blockThirdPartyCookies: true })).toMatchObject({ success: true, blockThirdPartyCookies: true });
    expect(persisted.get(context.id)).toBe(true);
    policyValues.set(context.partition, false); // simulate a fresh in-memory policy map after restart
    expect(await getHandler(event)).toMatchObject({ success: true, blockThirdPartyCookies: true });
    expect(policyValues.get(context.partition)).toBe(true);
  });

  it('derives site-data cleanup from the sender profile before resolving a session', async () => {
    const clearHandler = handlers.get('privacy-data-clear')!;
    const event = { sender, senderFrame: sender.mainFrame };
    const unauthorized = await clearHandler(event, {
      partition: 'persist:profile-other',
      categories: ['cookies'],
    });

    expect(unauthorized).toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    expect(resolveSession).not.toHaveBeenCalled();
    expect(clearDataMock).not.toHaveBeenCalled();

    const accepted = await clearHandler(event, { categories: ['cookies'] });
    expect(accepted.success).toBe(true);
    expect(resolveSession).toHaveBeenCalledWith(context.partition);
    expect(clearDataMock).toHaveBeenCalledWith(session, context.partition, expect.objectContaining({ categories: ['cookies'] }));
  });

  it('rejects unknown privacy categories and extra fields without invoking the cleaner', async () => {
    const clearHandler = handlers.get('privacy-data-clear')!;
    const event = { sender, senderFrame: sender.mainFrame };
    const unknownCategory = await clearHandler(event, { categories: ['cookies', 'vault'] });
    const extraField = await clearHandler(event, { categories: ['cookies'], clearAllProfiles: true });

    expect(unknownCategory).toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(extraField).toEqual({ success: false, error: 'INVALID_ARGUMENT' });
    expect(clearDataMock).not.toHaveBeenCalled();
  });

  it('rejects subframe callers before touching privacy services', async () => {
    const clearHandler = handlers.get('privacy-data-clear')!;
    const result = await clearHandler({
      sender,
      senderFrame: { isDestroyed: () => false, parent: sender.mainFrame },
    }, { categories: ['cookies'] });

    expect(result).toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    expect(resolveSession).not.toHaveBeenCalled();
  });

  it.each(['privacy-data-inventory', 'privacy-data-clear'] as const)(
    'discards %s result if its trusted sender is destroyed while the service is running',
    async (channel) => {
      let complete!: (value: any) => void;
      const resultPromise = new Promise<any>((resolve) => { complete = resolve; });
      if (channel === 'privacy-data-inventory') inventoryMock.mockReturnValueOnce(resultPromise);
      else clearDataMock.mockReturnValueOnce(resultPromise);

      const invoke = handlers.get(channel)!;
      const pending = channel === 'privacy-data-inventory'
        ? invoke({ sender, senderFrame: sender.mainFrame }, {})
        : invoke({ sender, senderFrame: sender.mainFrame }, { categories: ['cookies'] });
      sender.isDestroyed = () => true;
      complete({ success: true });

      await expect(pending).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
    }
  );

  it.each(['privacy-cookie-policy-get', 'privacy-cookie-policy-set'] as const)(
    'does not update cookie policy state when %s loses its sender during persistence',
    async (channel) => {
      let complete!: (value: boolean) => void;
      const pendingSetting = new Promise<boolean>((resolve) => { complete = resolve; });
      registerPrivacyIpc({
        getSessionForPartition: resolveSession,
        getCookiePolicyForProfile: async () => pendingSetting,
        setCookiePolicyForProfile: async () => { await pendingSetting; },
      });
      const invoke = handlers.get(channel)!;
      const pending = channel === 'privacy-cookie-policy-get'
        ? invoke({ sender, senderFrame: sender.mainFrame })
        : invoke({ sender, senderFrame: sender.mainFrame }, { blockThirdPartyCookies: true });

      sender.isDestroyed = () => true;
      complete(true);

      await expect(pending).resolves.toMatchObject({ success: false, error: 'UNAUTHORIZED_CONTEXT' });
      expect(policyValues.get(context.partition)).toBeUndefined();
    }
  );
});
