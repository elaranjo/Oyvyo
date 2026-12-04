import { canonicalizeUrl, isEligibleForHistory } from '../history/url_sanitizer';

export type TabActivationMode = 'foreground' | 'background';
export type TabClosingPolicy = 'new-tab' | 'close-window';

export type TabDomainErrorCode =
  | 'INVALID_ARGUMENT'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED_CONTEXT'
  | 'STALE_REVISION'
  | 'INVARIANT_VIOLATION'
  | 'LAST_TAB_POLICY'
  | 'PRIVATE_CONTEXT'
  | 'PERSISTENCE_REJECTED';

export interface MediaState {
  tabId: string;
  documentGeneration: number;
  revision: number;
  audible: boolean;
  muted: boolean;
}

export interface TabGroupMetadata {
  id: string;
  windowId: string;
  name: string;
  color: string;
  collapsed: boolean;
  orderedMemberIds: string[];
}

export interface TabMetadata {
  id: string;
  windowId: string;
  profileId: string;
  partition: string;
  url: string;
  title: string;
  favicon?: string;
  pinned: boolean;
  groupId?: string;
  muted: boolean;
  audible: boolean;
  documentGeneration: number;
  mediaRevision: number;
  lastAccessed: number;
  isLoading: boolean;
  errorCategory?: string;
}

export interface WindowCollection {
  id: string;
  profileId: string;
  partition: string;
  orderedTabIds: string[];
  activeTabId: string | null;
  mruTabIds: string[];
  groupIds: string[];
  revision: number;
  closingPolicy: TabClosingPolicy;
}

export interface TabSnapshot extends TabMetadata {
  order: number;
  active: boolean;
}

export interface WindowSnapshot {
  id: string;
  profileId: string;
  partition: string;
  orderedTabIds: string[];
  activeTabId: string | null;
  mruTabIds: string[];
  groupIds: string[];
  revision: number;
  closingPolicy: TabClosingPolicy;
  tabs: TabSnapshot[];
  groups: TabGroupMetadata[];
}

export interface TabDomainSnapshot {
  schemaVersion: 1;
  revision: number;
  windows: WindowSnapshot[];
}

export interface TabCommandResult<T = undefined> {
  success: boolean;
  revision: number;
  error?: {
    code: TabDomainErrorCode;
    message: string;
  };
  value?: T;
}

export interface TabDomainOptions {
  now?: () => number;
  defaultClosingPolicy?: TabClosingPolicy;
}

export interface RegisterWindowInput {
  id: string;
  profileId: string;
  partition: string;
  closingPolicy?: TabClosingPolicy;
}

export interface UpsertTabInput {
  id: string;
  windowId: string;
  profileId: string;
  partition: string;
  url: string;
  title: string;
  favicon?: string;
  pinned?: boolean;
  groupId?: string;
  muted?: boolean;
  audible?: boolean;
  documentGeneration?: number;
  mediaRevision?: number;
  lastAccessed?: number;
  isLoading?: boolean;
  errorCategory?: string;
}

export interface TabSearchResult {
  tabId: string;
  windowId: string;
  profileId: string;
  title: string;
  url: string;
  groupId?: string;
  pinned: boolean;
  audible: boolean;
  active: boolean;
  lastAccessed: number;
  score: number;
}

export interface TabSelection {
  windowId: string;
  orderedTabIds: string[];
  anchorTabId?: string;
}

export class TabDomainError extends Error {
  public readonly code: TabDomainErrorCode;

  constructor(code: TabDomainErrorCode, message: string) {
    super(message);
    this.name = 'TabDomainError';
    this.code = code;
  }
}

const DEFAULT_GROUP_COLORS = new Set([
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange',
]);

export const TAB_GROUP_COLORS = [...DEFAULT_GROUP_COLORS] as const;

export function validateActivationMode(value: unknown): value is TabActivationMode {
  return value === 'foreground' || value === 'background';
}

export function validateClosingPolicy(value: unknown): value is TabClosingPolicy {
  return value === 'new-tab' || value === 'close-window';
}

export function validateGroupColor(value: unknown): boolean {
  return typeof value === 'string' && DEFAULT_GROUP_COLORS.has(value.trim().toLowerCase());
}

export function validateTabMetadata(data: unknown): TabMetadata {
  if (!data || typeof data !== 'object') throw new TabDomainError('INVALID_ARGUMENT', 'Tab metadata must be an object.');
  const tab = data as Partial<TabMetadata>;
  const required = ['id', 'windowId', 'profileId', 'partition', 'url', 'title'] as const;
  for (const key of required) {
    if (typeof tab[key] !== 'string' || !(tab[key] as string).trim()) {
      throw new TabDomainError('INVALID_ARGUMENT', `Tab ${key} must be a non-empty string.`);
    }
  }
  if (typeof tab.pinned !== 'boolean' || typeof tab.muted !== 'boolean' || typeof tab.audible !== 'boolean') {
    throw new TabDomainError('INVALID_ARGUMENT', 'Tab pin and media flags must be booleans.');
  }
  if (!Number.isSafeInteger(tab.documentGeneration) || (tab.documentGeneration as number) < 0 ||
      !Number.isSafeInteger(tab.mediaRevision) || (tab.mediaRevision as number) < 0 ||
      !Number.isFinite(tab.lastAccessed)) {
    throw new TabDomainError('INVALID_ARGUMENT', 'Tab revisions and recency must be valid numbers.');
  }
  return { ...(tab as TabMetadata) };
}

export function validateWindowCollection(data: unknown): WindowCollection {
  if (!data || typeof data !== 'object') throw new TabDomainError('INVALID_ARGUMENT', 'Window collection must be an object.');
  const window = data as Partial<WindowCollection>;
  if (typeof window.id !== 'string' || !window.id.trim() || typeof window.profileId !== 'string' ||
      typeof window.partition !== 'string' || !Array.isArray(window.orderedTabIds) ||
      !Array.isArray(window.mruTabIds) || !Array.isArray(window.groupIds) ||
      !validateClosingPolicy(window.closingPolicy)) {
    throw new TabDomainError('INVALID_ARGUMENT', 'Window collection has invalid fields.');
  }
  if (new Set(window.orderedTabIds).size !== window.orderedTabIds.length) {
    throw new TabDomainError('INVALID_ARGUMENT', 'Window tab order contains duplicate IDs.');
  }
  if (window.activeTabId !== null && typeof window.activeTabId !== 'string') {
    throw new TabDomainError('INVALID_ARGUMENT', 'Window activeTabId must be null or a string.');
  }
  return { ...(window as WindowCollection), orderedTabIds: [...window.orderedTabIds], mruTabIds: [...window.mruTabIds], groupIds: [...window.groupIds] };
}

export function validateGroupMetadata(data: unknown): TabGroupMetadata {
  if (!data || typeof data !== 'object') throw new TabDomainError('INVALID_ARGUMENT', 'Group metadata must be an object.');
  const group = data as Partial<TabGroupMetadata>;
  if (typeof group.id !== 'string' || !group.id.trim() || typeof group.windowId !== 'string' ||
      typeof group.name !== 'string' || !group.name.trim() || group.name.trim().length > 80 ||
      !validateGroupColor(group.color) || typeof group.collapsed !== 'boolean' ||
      !Array.isArray(group.orderedMemberIds) || new Set(group.orderedMemberIds).size !== group.orderedMemberIds.length) {
    throw new TabDomainError('INVALID_ARGUMENT', 'Group metadata has invalid fields.');
  }
  return { ...(group as TabGroupMetadata), name: group.name.trim(), color: (group.color as string).trim().toLowerCase(), orderedMemberIds: [...group.orderedMemberIds] };
}

function isPrivatePartition(partition: string): boolean {
  return partition.startsWith('private') || partition.includes('persist:private');
}

function cloneTab(tab: TabMetadata): TabMetadata {
  return { ...tab };
}

function cloneGroup(group: TabGroupMetadata): TabGroupMetadata {
  return { ...group, orderedMemberIds: [...group.orderedMemberIds] };
}

function cloneWindow(window: WindowCollection): WindowCollection {
  return {
    ...window,
    orderedTabIds: [...window.orderedTabIds],
    mruTabIds: [...window.mruTabIds],
    groupIds: [...window.groupIds],
  };
}

/**
 * Pure, Electron-independent authority for tab metadata and collection
 * invariants. WebContentsView/webContents ownership remains in the main-process
 * adapter; this class only stores data that can safely be projected or
 * persisted.
 */
export class TabDomain {
  private readonly now: () => number;
  private readonly defaultClosingPolicy: TabClosingPolicy;
  private readonly tabs = new Map<string, TabMetadata>();
  private readonly windows = new Map<string, WindowCollection>();
  private readonly groups = new Map<string, TabGroupMetadata>();
  private revision = 0;

  constructor(options: TabDomainOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.defaultClosingPolicy = options.defaultClosingPolicy ?? 'new-tab';
  }

  public getRevision(): number {
    return this.revision;
  }

  /**
   * Executes a domain mutation atomically. The callback may call any public
   * mutation method; a thrown error restores every tab, window and group to
   * the pre-transaction snapshot before returning a structured failure.
   */
  public transact<T>(operation: () => T): TabCommandResult<T> {
    const checkpoint = this.captureState();
    try {
      const value = operation();
      this.validateAll();
      return this.ok(value);
    } catch (error) {
      this.restoreState(checkpoint);
      return this.fail(error);
    }
  }

  public registerWindow(input: RegisterWindowInput): TabCommandResult<WindowCollection> {
    try {
      this.assertNonEmpty(input.id, 'window id');
      this.assertNonEmpty(input.profileId, 'profile id');
      this.assertNonEmpty(input.partition, 'partition');
      const existing = this.windows.get(input.id);
      if (existing) {
        if (existing.profileId !== input.profileId || existing.partition !== input.partition) {
          throw new TabDomainError('UNAUTHORIZED_CONTEXT', `Window ${input.id} belongs to another context.`);
        }
        return this.ok(cloneWindow(existing));
      }
      const window: WindowCollection = {
        id: input.id,
        profileId: input.profileId,
        partition: input.partition,
        orderedTabIds: [],
        activeTabId: null,
        mruTabIds: [],
        groupIds: [],
        revision: this.bumpRevision(),
        closingPolicy: input.closingPolicy ?? this.defaultClosingPolicy,
      };
      this.windows.set(window.id, window);
      return this.ok(cloneWindow(window), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public removeWindow(windowId: string): TabCommandResult {
    try {
      const window = this.requireWindow(windowId);
      if (window.orderedTabIds.length > 0) {
        throw new TabDomainError('INVARIANT_VIOLATION', 'Cannot remove a window that still owns tabs.');
      }
      for (const groupId of window.groupIds) this.groups.delete(groupId);
      this.windows.delete(windowId);
      return this.ok(undefined, this.bumpRevision());
    } catch (error) {
      return this.fail(error);
    }
  }

  public setClosingPolicy(windowId: string, policy: TabClosingPolicy): TabCommandResult {
    try {
      const window = this.requireWindow(windowId);
      if (policy !== 'new-tab' && policy !== 'close-window') {
        throw new TabDomainError('INVALID_ARGUMENT', `Unsupported closing policy: ${policy}`);
      }
      window.closingPolicy = policy;
      window.revision = this.bumpRevision();
      return this.ok(undefined, window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public transferTab(tabId: string, targetWindowId: string, expectedRevision?: number): TabCommandResult<TabMetadata> {
    return this.transact(() => {
      const tab = this.requireTab(tabId);
      const sourceWindow = this.requireWindow(tab.windowId);
      const targetWindow = this.requireWindow(targetWindowId);
      if (sourceWindow.profileId !== targetWindow.profileId || sourceWindow.partition !== targetWindow.partition) {
        throw new TabDomainError('UNAUTHORIZED_CONTEXT', 'Tabs can only move within the same profile partition.');
      }
      if (expectedRevision !== undefined) this.assertRevision(sourceWindow, expectedRevision);
      if (tab.groupId) this.detachFromGroup(tab, sourceWindow);
      sourceWindow.orderedTabIds = sourceWindow.orderedTabIds.filter((id) => id !== tabId);
      sourceWindow.mruTabIds = sourceWindow.mruTabIds.filter((id) => id !== tabId);
      if (sourceWindow.activeTabId === tabId) sourceWindow.activeTabId = sourceWindow.orderedTabIds[0] ?? null;
      sourceWindow.revision = this.bumpRevision();
      tab.windowId = targetWindow.id;
      targetWindow.orderedTabIds.splice(tab.pinned ? this.pinnedBoundary(targetWindow) : targetWindow.orderedTabIds.length, 0, tabId);
      if (!targetWindow.activeTabId) targetWindow.activeTabId = tabId;
      this.touchWindow(targetWindow, tabId);
      this.validateWindow(sourceWindow);
      this.validateWindow(targetWindow);
      return cloneTab(tab);
    });
  }

  public selectTabs(windowId: string, tabIds: string[], anchorTabId?: string): TabCommandResult<TabSelection> {
    try {
      const window = this.requireWindow(windowId);
      const unique = [...new Set(tabIds)];
      if (unique.some((id) => !window.orderedTabIds.includes(id))) {
        throw new TabDomainError('UNAUTHORIZED_CONTEXT', 'Selection contains a tab from another window.');
      }
      if (anchorTabId && !unique.includes(anchorTabId)) {
        throw new TabDomainError('INVALID_ARGUMENT', 'Selection anchor must be selected.');
      }
      return this.ok({ windowId, orderedTabIds: unique, anchorTabId }, window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public setLoading(tabId: string, isLoading: boolean, errorCategory?: string): TabCommandResult<TabMetadata> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      tab.isLoading = Boolean(isLoading);
      tab.errorCategory = errorCategory;
      window.revision = this.bumpRevision();
      return this.ok(cloneTab(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public upsertTab(input: UpsertTabInput, expectedRevision?: number): TabCommandResult<TabMetadata> {
    try {
      const window = this.requireWindow(input.windowId);
      this.assertContext(window, input.profileId, input.partition);
      this.assertNonEmpty(input.id, 'tab id');
      this.assertNonEmpty(input.url, 'tab url');
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);

      const existing = this.tabs.get(input.id);
      if (existing && existing.windowId !== input.windowId) {
        throw new TabDomainError('INVARIANT_VIOLATION', `Tab ${input.id} is already owned by another window.`);
      }
      const tab: TabMetadata = {
        id: input.id,
        windowId: input.windowId,
        profileId: input.profileId,
        partition: input.partition,
        url: input.url,
        title: input.title ?? '',
        favicon: input.favicon,
        pinned: Boolean(input.pinned),
        groupId: input.groupId,
        muted: Boolean(input.muted),
        audible: Boolean(input.audible),
        documentGeneration: Math.max(0, Math.floor(input.documentGeneration ?? existing?.documentGeneration ?? 0)),
        mediaRevision: Math.max(0, Math.floor(input.mediaRevision ?? existing?.mediaRevision ?? 0)),
        lastAccessed: input.lastAccessed ?? existing?.lastAccessed ?? this.now(),
        isLoading: Boolean(input.isLoading),
        errorCategory: input.errorCategory,
      };
      this.validateTabGroupAssignment(tab, window);
      this.tabs.set(tab.id, tab);
      if (!window.orderedTabIds.includes(tab.id)) {
        const insertAt = tab.pinned ? this.pinnedBoundary(window) : window.orderedTabIds.length;
        window.orderedTabIds.splice(insertAt, 0, tab.id);
      }
      if (!window.activeTabId) window.activeTabId = tab.id;
      this.touchWindow(window, tab.id);
      this.validateWindow(window);
      return this.ok(cloneTab(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public removeTab(tabId: string, includePinned = false, expectedRevision?: number): TabCommandResult<TabMetadata> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      if (tab.pinned && !includePinned) {
        throw new TabDomainError('INVALID_ARGUMENT', 'Pinned tabs require an explicit close action.');
      }
      const removed = cloneTab(tab);
      this.removeTabFromWindow(tab, window);
      this.tabs.delete(tabId);
      this.validateWindow(window);
      return this.ok(removed, window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public activateTab(tabId: string, expectedRevision?: number): TabCommandResult<TabMetadata> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      window.activeTabId = tabId;
      tab.lastAccessed = this.now();
      this.touchWindow(window, tabId);
      return this.ok(cloneTab(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public reorderTabs(windowId: string, orderedTabIds: string[], expectedRevision?: number): TabCommandResult {
    try {
      const window = this.requireWindow(windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      if (orderedTabIds.length !== window.orderedTabIds.length || new Set(orderedTabIds).size !== orderedTabIds.length) {
        throw new TabDomainError('INVALID_ARGUMENT', 'The reordered list must contain each tab exactly once.');
      }
      for (const id of orderedTabIds) {
        const tab = this.requireTab(id);
        if (tab.windowId !== windowId) throw new TabDomainError('UNAUTHORIZED_CONTEXT', `Tab ${id} is outside the window.`);
      }
      window.orderedTabIds = [...orderedTabIds];
      this.normalizePinnedBoundary(window);
      this.validateWindow(window);
      window.revision = this.bumpRevision();
      return this.ok(undefined, window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public setPinned(tabId: string, pinned: boolean, expectedRevision?: number): TabCommandResult<TabMetadata> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      tab.pinned = Boolean(pinned);
      if (tab.pinned && tab.groupId) this.detachFromGroup(tab, window);
      window.orderedTabIds = window.orderedTabIds.filter((id) => id !== tabId);
      const at = tab.pinned ? this.pinnedBoundary(window) : window.orderedTabIds.length;
      window.orderedTabIds.splice(at, 0, tabId);
      this.validateWindow(window);
      window.revision = this.bumpRevision();
      return this.ok(cloneTab(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public setMuted(tabId: string, muted: boolean, expectedRevision?: number): TabCommandResult<MediaState> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      tab.muted = Boolean(muted);
      tab.mediaRevision += 1;
      window.revision = this.bumpRevision();
      return this.ok(this.mediaState(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  /**
   * Restores the media fields after an external/native side effect failed.
   * This is intentionally not a normal mutation: compensating a failed
   * WebContentsView operation must not manufacture a new revision or make a
   * stale caller appear current.
   */
  public restoreMediaState(
    tabId: string,
    state: Pick<MediaState, 'documentGeneration' | 'revision' | 'audible' | 'muted'>,
    windowRevision?: number,
  ): TabCommandResult<MediaState> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (!Number.isSafeInteger(state.documentGeneration) || state.documentGeneration < 0 ||
          !Number.isSafeInteger(state.revision) || state.revision < 0 ||
          typeof state.audible !== 'boolean' || typeof state.muted !== 'boolean') {
        throw new TabDomainError('INVALID_ARGUMENT', 'Media state has invalid fields.');
      }
      tab.documentGeneration = state.documentGeneration;
      tab.mediaRevision = state.revision;
      tab.audible = state.audible;
      tab.muted = state.muted;
      if (windowRevision !== undefined) {
        if (!Number.isSafeInteger(windowRevision) || windowRevision < 0) {
          throw new TabDomainError('INVALID_ARGUMENT', 'Window revision must be a non-negative safe integer.');
        }
        window.revision = windowRevision;
      }
      return this.ok(this.mediaState(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public applyMediaEvent(
    tabId: string,
    event: { documentGeneration: number; revision: number; audible: boolean },
  ): TabCommandResult<MediaState> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (
        event.documentGeneration < tab.documentGeneration ||
        (event.documentGeneration === tab.documentGeneration && event.revision < tab.mediaRevision)
      ) {
        return this.ok(this.mediaState(tab), window.revision);
      }
      tab.documentGeneration = Math.max(0, Math.floor(event.documentGeneration));
      tab.mediaRevision = Math.max(0, Math.floor(event.revision));
      tab.audible = Boolean(event.audible);
      window.revision = this.bumpRevision();
      return this.ok(this.mediaState(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public markNavigation(tabId: string): TabCommandResult<MediaState> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      tab.documentGeneration += 1;
      tab.mediaRevision += 1;
      tab.audible = false;
      window.revision = this.bumpRevision();
      return this.ok(this.mediaState(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public createGroup(windowId: string, groupId: string, name: string, color: string, expectedRevision?: number): TabCommandResult<TabGroupMetadata> {
    try {
      const window = this.requireWindow(windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      this.assertNonEmpty(groupId, 'group id');
      const normalizedName = name.trim();
      const normalizedColor = color.trim().toLowerCase();
      if (!normalizedName || normalizedName.length > 80) throw new TabDomainError('INVALID_ARGUMENT', 'Group name is invalid.');
      if (!DEFAULT_GROUP_COLORS.has(normalizedColor)) throw new TabDomainError('INVALID_ARGUMENT', 'Group color is invalid.');
      if (this.groups.has(groupId)) throw new TabDomainError('INVALID_ARGUMENT', `Group ${groupId} already exists.`);
      const group: TabGroupMetadata = { id: groupId, windowId, name: normalizedName, color: normalizedColor, collapsed: false, orderedMemberIds: [] };
      this.groups.set(groupId, group);
      window.groupIds.push(groupId);
      window.revision = this.bumpRevision();
      return this.ok(cloneGroup(group), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public restoreGroup(windowId: string, input: TabGroupMetadata): TabCommandResult<TabGroupMetadata> {
    try {
      const window = this.requireWindow(windowId);
      const group = validateGroupMetadata({ ...input, windowId });
      if (group.windowId !== window.id) throw new TabDomainError('UNAUTHORIZED_CONTEXT', 'Group belongs to another window.');
      if (this.groups.has(group.id)) return this.ok(cloneGroup(this.groups.get(group.id)!));
      this.groups.set(group.id, { ...group, orderedMemberIds: [] });
      window.groupIds.push(group.id);
      window.revision = this.bumpRevision();
      return this.ok(cloneGroup(group), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public updateGroup(groupId: string, updates: { name?: string; color?: string; collapsed?: boolean }, expectedRevision?: number): TabCommandResult<TabGroupMetadata> {
    try {
      const group = this.requireGroup(groupId);
      const window = this.requireWindow(group.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      if (updates.name !== undefined) {
        const name = updates.name.trim();
        if (!name || name.length > 80) throw new TabDomainError('INVALID_ARGUMENT', 'Group name is invalid.');
        group.name = name;
      }
      if (updates.color !== undefined) {
        const color = updates.color.trim().toLowerCase();
        if (!DEFAULT_GROUP_COLORS.has(color)) throw new TabDomainError('INVALID_ARGUMENT', 'Group color is invalid.');
        group.color = color;
      }
      if (updates.collapsed !== undefined) group.collapsed = Boolean(updates.collapsed);
      window.revision = this.bumpRevision();
      return this.ok(cloneGroup(group), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public moveTabToGroup(tabId: string, groupId: string | null, expectedRevision?: number): TabCommandResult<TabMetadata> {
    try {
      const tab = this.requireTab(tabId);
      const window = this.requireWindow(tab.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      if (tab.pinned && groupId) throw new TabDomainError('INVALID_ARGUMENT', 'Pinned tabs cannot join ordinary groups.');
      if (tab.groupId === groupId) return this.ok(cloneTab(tab), window.revision);
      if (groupId) {
        const group = this.requireGroup(groupId);
        if (group.windowId !== window.id) throw new TabDomainError('UNAUTHORIZED_CONTEXT', 'Group belongs to another window.');
        this.detachFromGroup(tab, window, false);
        tab.groupId = groupId;
        group.orderedMemberIds.push(tabId);
      } else {
        this.detachFromGroup(tab, window);
        tab.groupId = undefined;
      }
      this.cleanupEmptyGroups(window);
      window.revision = this.bumpRevision();
      this.validateWindow(window);
      return this.ok(cloneTab(tab), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public closeMany(tabIds: string[], options: { includePinned?: boolean; expectedRevision?: number } = {}): TabCommandResult<{ closed: TabMetadata[]; skipped: string[] }> {
    return this.transact(() => {
      const uniqueIds = [...new Set(tabIds)];
      const tabs = uniqueIds.map((id) => this.requireTab(id));
      const windowIds = new Set(tabs.map((tab) => tab.windowId));
      const windows = [...windowIds].map((id) => this.requireWindow(id));
      if (options.expectedRevision !== undefined && windows.some((window) => window.revision !== options.expectedRevision)) {
        throw new TabDomainError('STALE_REVISION', 'The tab collection changed before the batch was committed.');
      }
      const closed: TabMetadata[] = [];
      const skipped: string[] = [];
      for (const tab of tabs) {
        if (tab.pinned && !options.includePinned) {
          skipped.push(tab.id);
          continue;
        }
        const window = this.requireWindow(tab.windowId);
        this.removeTabFromWindow(tab, window);
        this.tabs.delete(tab.id);
        closed.push(cloneTab(tab));
      }
      for (const window of windows) {
        this.cleanupEmptyGroups(window);
        this.validateWindow(window);
      }
      return { closed, skipped };
    });
  }

  public duplicateTab(tabId: string, newTabId: string, expectedRevision?: number): TabCommandResult<TabMetadata> {
    try {
      const source = this.requireTab(tabId);
      const window = this.requireWindow(source.windowId);
      if (expectedRevision !== undefined) this.assertRevision(window, expectedRevision);
      if (this.tabs.has(newTabId)) throw new TabDomainError('INVALID_ARGUMENT', `Tab ${newTabId} already exists.`);
      const duplicate: TabMetadata = {
        ...cloneTab(source),
        id: newTabId,
        muted: source.muted,
        audible: false,
        mediaRevision: 0,
        documentGeneration: 0,
        lastAccessed: this.now(),
      };
      this.tabs.set(newTabId, duplicate);
      const index = window.orderedTabIds.indexOf(tabId);
      window.orderedTabIds.splice(Math.max(0, index + 1), 0, newTabId);
      if (duplicate.groupId) {
        const group = this.requireGroup(duplicate.groupId);
        const memberIndex = group.orderedMemberIds.indexOf(tabId);
        group.orderedMemberIds.splice(Math.max(0, memberIndex + 1), 0, newTabId);
      }
      window.revision = this.bumpRevision();
      this.validateWindow(window);
      return this.ok(cloneTab(duplicate), window.revision);
    } catch (error) {
      return this.fail(error);
    }
  }

  public search(query: string, profileId?: string, limit = 50, partition?: string): TabSearchResult[] {
    const normalized = query.trim().toLocaleLowerCase();
    const results: TabSearchResult[] = [];
    for (const tab of this.tabs.values()) {
      const window = this.windows.get(tab.windowId);
      if (!window || (profileId && tab.profileId !== profileId)) continue;
      if (partition !== undefined ? tab.partition !== partition : isPrivatePartition(tab.partition)) continue;
      const title = tab.title.toLocaleLowerCase();
      const url = tab.url.toLocaleLowerCase();
      if (normalized && !title.includes(normalized) && !url.includes(normalized)) continue;
      const exact = normalized && (title === normalized || url === normalized) ? 1000 : 0;
      const titleScore = normalized && title.startsWith(normalized) ? 300 : normalized && title.includes(normalized) ? 150 : 0;
      const urlScore = normalized && url.startsWith(normalized) ? 250 : normalized && url.includes(normalized) ? 100 : 0;
      const activeScore = window.activeTabId === tab.id ? 75 : 0;
      const pinScore = tab.pinned ? 20 : 0;
      results.push({
        tabId: tab.id,
        windowId: tab.windowId,
        profileId: tab.profileId,
        title: tab.title,
        url: tab.url,
        groupId: tab.groupId,
        pinned: tab.pinned,
        audible: tab.audible,
        active: window.activeTabId === tab.id,
        lastAccessed: tab.lastAccessed,
        score: exact + titleScore + urlScore + activeScore + pinScore + Math.min(50, Math.floor(tab.lastAccessed / 1_000_000_000)),
      });
    }
    return results.sort((a, b) => b.score - a.score || b.lastAccessed - a.lastAccessed || a.title.localeCompare(b.title) || a.tabId.localeCompare(b.tabId)).slice(0, Math.max(1, Math.min(100, limit)));
  }

  public snapshot(profileId?: string): TabDomainSnapshot {
    const windows = [...this.windows.values()]
      .filter((window) => !profileId || window.profileId === profileId)
      .map((window) => this.projectWindow(window));
    return { schemaVersion: 1, revision: this.revision, windows };
  }

  public serialize(profileId?: string): TabDomainSnapshot {
    const snapshot = this.snapshot(profileId);
    return {
      ...snapshot,
      windows: snapshot.windows
        .map((window) => {
          const tabs = window.tabs
            .filter((tab) => !isPrivatePartition(tab.partition) && isEligibleForHistory(tab.url, tab.partition))
            .map((tab) => ({
              ...tab,
              url: canonicalizeUrl(tab.url, { stripFragment: false }) || tab.url,
              audible: false,
              isLoading: false,
            }));
          const visibleIds = new Set(tabs.map((tab) => tab.id));
          const groups = window.groups
            .map((group) => ({ ...group, orderedMemberIds: group.orderedMemberIds.filter((id) => visibleIds.has(id)) }))
            .filter((group) => group.orderedMemberIds.length > 0);
          return {
            ...window,
            partition: isPrivatePartition(window.partition) ? 'private' : window.partition,
            orderedTabIds: window.orderedTabIds.filter((id) => visibleIds.has(id)),
            activeTabId: window.activeTabId && visibleIds.has(window.activeTabId) ? window.activeTabId : null,
            mruTabIds: window.mruTabIds.filter((id) => visibleIds.has(id)),
            groupIds: groups.map((group) => group.id),
            groups,
            tabs,
          };
        })
        .filter((window) => window.tabs.length > 0),
    };
  }

  public getTab(tabId: string): TabMetadata | undefined {
    const tab = this.tabs.get(tabId);
    return tab ? cloneTab(tab) : undefined;
  }

  public getWindow(windowId: string): WindowCollection | undefined {
    const window = this.windows.get(windowId);
    return window ? cloneWindow(window) : undefined;
  }

  public getGroup(groupId: string): TabGroupMetadata | undefined {
    const group = this.groups.get(groupId);
    return group ? cloneGroup(group) : undefined;
  }

  private projectWindow(window: WindowCollection): WindowSnapshot {
    return {
      ...cloneWindow(window),
      tabs: window.orderedTabIds
        .map((tabId) => this.tabs.get(tabId))
        .filter((tab): tab is TabMetadata => Boolean(tab))
        .map((tab, order) => ({ ...cloneTab(tab), order, active: window.activeTabId === tab.id })),
      groups: window.groupIds.map((groupId) => this.groups.get(groupId)).filter((group): group is TabGroupMetadata => Boolean(group)).map(cloneGroup),
    };
  }

  private removeTabFromWindow(tab: TabMetadata, window: WindowCollection): void {
    const removedIndex = window.orderedTabIds.indexOf(tab.id);
    window.orderedTabIds = window.orderedTabIds.filter((id) => id !== tab.id);
    window.mruTabIds = window.mruTabIds.filter((id) => id !== tab.id);
    this.detachFromGroup(tab, window);
    if (window.activeTabId === tab.id) {
      const replacement = window.orderedTabIds[Math.min(Math.max(0, removedIndex), Math.max(0, window.orderedTabIds.length - 1))] || null;
      window.activeTabId = replacement;
      if (replacement) this.touchWindow(window, replacement);
    }
    window.revision = this.bumpRevision();
  }

  private detachFromGroup(tab: TabMetadata, window: WindowCollection, cleanup = true): void {
    if (!tab.groupId) return;
    const group = this.groups.get(tab.groupId);
    if (group) group.orderedMemberIds = group.orderedMemberIds.filter((id) => id !== tab.id);
    tab.groupId = undefined;
    if (cleanup) this.cleanupEmptyGroups(window);
  }

  private cleanupEmptyGroups(window: WindowCollection): void {
    for (const groupId of [...window.groupIds]) {
      const group = this.groups.get(groupId);
      if (!group || group.orderedMemberIds.length === 0) {
        window.groupIds = window.groupIds.filter((id) => id !== groupId);
        this.groups.delete(groupId);
      }
    }
  }

  private validateTabGroupAssignment(tab: TabMetadata, window: WindowCollection): void {
    if (!tab.groupId) return;
    if (tab.pinned) throw new TabDomainError('INVALID_ARGUMENT', 'Pinned tabs cannot join ordinary groups.');
    const group = this.requireGroup(tab.groupId);
    if (group.windowId !== window.id) throw new TabDomainError('UNAUTHORIZED_CONTEXT', 'Group belongs to another window.');
    if (!group.orderedMemberIds.includes(tab.id)) group.orderedMemberIds.push(tab.id);
  }

  private normalizePinnedBoundary(window: WindowCollection): void {
    const pinned = window.orderedTabIds.filter((id) => this.tabs.get(id)?.pinned);
    const regular = window.orderedTabIds.filter((id) => !this.tabs.get(id)?.pinned);
    window.orderedTabIds = [...pinned, ...regular];
  }

  private pinnedBoundary(window: WindowCollection): number {
    let index = 0;
    while (index < window.orderedTabIds.length && this.tabs.get(window.orderedTabIds[index])?.pinned) index += 1;
    return index;
  }

  private touchWindow(window: WindowCollection, tabId: string): void {
    window.mruTabIds = [tabId, ...window.mruTabIds.filter((id) => id !== tabId && window.orderedTabIds.includes(id))];
    window.revision = this.bumpRevision();
  }

  private mediaState(tab: TabMetadata): MediaState {
    return {
      tabId: tab.id,
      documentGeneration: tab.documentGeneration,
      revision: tab.mediaRevision,
      audible: tab.audible,
      muted: tab.muted,
    };
  }

  private validateWindow(window: WindowCollection): void {
    if (new Set(window.orderedTabIds).size !== window.orderedTabIds.length) {
      throw new TabDomainError('INVARIANT_VIOLATION', `Window ${window.id} contains duplicate tab IDs.`);
    }
    const pinnedBoundary = this.pinnedBoundary(window);
    for (let index = pinnedBoundary; index < window.orderedTabIds.length; index += 1) {
      if (this.tabs.get(window.orderedTabIds[index])?.pinned) {
        throw new TabDomainError('INVARIANT_VIOLATION', 'Pinned tabs must precede regular tabs.');
      }
    }
    for (const tabId of window.orderedTabIds) {
      const tab = this.tabs.get(tabId);
      if (!tab || tab.windowId !== window.id || tab.profileId !== window.profileId || tab.partition !== window.partition) {
        throw new TabDomainError('INVARIANT_VIOLATION', `Tab ${tabId} has invalid window ownership.`);
      }
    }
    if (window.activeTabId && !window.orderedTabIds.includes(window.activeTabId)) {
      throw new TabDomainError('INVARIANT_VIOLATION', `Window ${window.id} has an invalid active tab.`);
    }
    for (const groupId of window.groupIds) {
      const group = this.groups.get(groupId);
      if (!group || group.windowId !== window.id) throw new TabDomainError('INVARIANT_VIOLATION', `Group ${groupId} has invalid ownership.`);
      for (const tabId of group.orderedMemberIds) {
        const tab = this.tabs.get(tabId);
        if (!tab || tab.windowId !== window.id || tab.groupId !== groupId || tab.pinned) {
          throw new TabDomainError('INVARIANT_VIOLATION', `Group ${groupId} contains an invalid tab.`);
        }
      }
    }
  }

  private requireTab(tabId: string): TabMetadata {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new TabDomainError('NOT_FOUND', `Tab ${tabId} was not found.`);
    return tab;
  }

  private requireWindow(windowId: string): WindowCollection {
    const window = this.windows.get(windowId);
    if (!window) throw new TabDomainError('NOT_FOUND', `Window ${windowId} was not found.`);
    return window;
  }

  private requireGroup(groupId: string): TabGroupMetadata {
    const group = this.groups.get(groupId);
    if (!group) throw new TabDomainError('NOT_FOUND', `Group ${groupId} was not found.`);
    return group;
  }

  private assertContext(window: WindowCollection, profileId: string, partition: string): void {
    if (window.profileId !== profileId || window.partition !== partition) {
      throw new TabDomainError('UNAUTHORIZED_CONTEXT', 'The tab context does not belong to the window.');
    }
  }

  private assertRevision(window: WindowCollection, expectedRevision: number): void {
    if (window.revision !== expectedRevision) {
      throw new TabDomainError('STALE_REVISION', `Expected revision ${expectedRevision}, current revision is ${window.revision}.`);
    }
  }

  private assertNonEmpty(value: string, label: string): void {
    if (typeof value !== 'string' || !value.trim()) throw new TabDomainError('INVALID_ARGUMENT', `${label} must be non-empty.`);
  }

  private bumpRevision(): number {
    this.revision += 1;
    return this.revision;
  }

  private ok<T>(value: T, revision = this.revision): TabCommandResult<T> {
    return { success: true, revision, value };
  }

  private fail(error: unknown): TabCommandResult<never> {
    const code = error instanceof TabDomainError ? error.code : 'INVALID_ARGUMENT';
    const messages: Record<TabDomainErrorCode, string> = {
      INVALID_ARGUMENT: 'The tab command contains invalid data.',
      NOT_FOUND: 'The requested tab resource was not found.',
      UNAUTHORIZED_CONTEXT: 'The tab operation is outside the active window or profile.',
      STALE_REVISION: 'The tab collection changed; refresh it and retry.',
      INVARIANT_VIOLATION: 'The tab collection could not be updated safely.',
      LAST_TAB_POLICY: 'The final tab cannot be closed under the current window policy.',
      PRIVATE_CONTEXT: 'The operation is unavailable in this private context.',
      PERSISTENCE_REJECTED: 'The tab change could not be saved.',
    };
    const message = messages[code];
    // Error messages can contain caller supplied IDs, names, or native details.
    // The stable code remains available to the UI while raw details stay local.
    return { success: false, revision: this.revision, error: { code, message } };
  }

  private validateAll(): void {
    for (const window of this.windows.values()) validateWindowCollection(window);
    for (const window of this.windows.values()) this.validateWindow(window);
    for (const group of this.groups.values()) validateGroupMetadata(group);
    for (const tab of this.tabs.values()) validateTabMetadata(tab);
  }

  private captureState(): {
    tabs: Map<string, TabMetadata>;
    windows: Map<string, WindowCollection>;
    groups: Map<string, TabGroupMetadata>;
    revision: number;
  } {
    return {
      tabs: new Map([...this.tabs.entries()].map(([id, tab]) => [id, cloneTab(tab)])),
      windows: new Map([...this.windows.entries()].map(([id, window]) => [id, cloneWindow(window)])),
      groups: new Map([...this.groups.entries()].map(([id, group]) => [id, cloneGroup(group)])),
      revision: this.revision,
    };
  }

  private restoreState(checkpoint: ReturnType<TabDomain['captureState']>): void {
    this.tabs.clear();
    this.windows.clear();
    this.groups.clear();
    for (const [id, tab] of checkpoint.tabs) this.tabs.set(id, cloneTab(tab));
    for (const [id, window] of checkpoint.windows) this.windows.set(id, cloneWindow(window));
    for (const [id, group] of checkpoint.groups) this.groups.set(id, cloneGroup(group));
    this.revision = checkpoint.revision;
  }
}

