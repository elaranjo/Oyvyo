type RecordValue = Record<string, unknown>;

export function isIpcRecord(value: unknown): value is RecordValue {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

const NAVIGATION_COMMANDS = ['navigate', 'back', 'forward', 'reload', 'stop', 'home', 'focus-location'] as const;
type NavigationCommandValue = typeof NAVIGATION_COMMANDS[number];

export function validateNavigationSnapshotTabId(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value));
}

export function validateNavigationSuggestionRequest(value: unknown): value is {
  query: string;
  sequenceId: number;
  limit?: number;
} {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['query', 'sequenceId', 'limit']) &&
    typeof value.query === 'string' && value.query.length <= 2048 &&
    Number.isSafeInteger(value.sequenceId) && Number(value.sequenceId) >= 0 &&
    (value.limit === undefined || (Number.isSafeInteger(value.limit) && Number(value.limit) >= 1 && Number(value.limit) <= 100));
}

export function validateNavigationCommandPayload(value: unknown): value is {
  command: NavigationCommandValue;
  tabId?: string;
  url?: string;
} {
  if (!isIpcRecord(value) || !NAVIGATION_COMMANDS.includes(value.command as NavigationCommandValue)) return false;
  const command = value.command as NavigationCommandValue;
  const allowedKeys = command === 'navigate'
    ? ['command', 'tabId', 'url']
    : command === 'focus-location'
      ? ['command']
      : ['command', 'tabId'];
  return hasOnlyIpcKeys(value, allowedKeys) &&
    (value.tabId === undefined || (typeof value.tabId === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value.tabId))) &&
    (value.url === undefined || (typeof value.url === 'string' && value.url.length <= 8192));
}

export function hasOnlyIpcKeys(value: RecordValue, allowedKeys: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

const MUTATION_OPTION_KEYS = [
  'includePinned',
  'applyLastTabPolicy',
  'confirmSensitive',
  'confirmBeforeUnload',
  'expectedRevision',
] as const;

export function validateTabMutationOptions(value: unknown, includeTabIds = false): boolean {
  if (value === undefined) return true;
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, includeTabIds ? [...MUTATION_OPTION_KEYS, 'tabIds'] : MUTATION_OPTION_KEYS)) return false;
  if (includeTabIds && (!Array.isArray(value.tabIds) || value.tabIds.length > 500 || value.tabIds.some((id) => typeof id !== 'string' || !id.trim()))) return false;
  if (MUTATION_OPTION_KEYS.slice(0, 4).some((key) => value[key] !== undefined && typeof value[key] !== 'boolean')) return false;
  return value.expectedRevision === undefined || (Number.isSafeInteger(value.expectedRevision) && Number(value.expectedRevision) >= 0);
}

export function parseTabSearchRequest(payload: unknown): { valid: true; query: string; limit: number } | { valid: false } {
  if (typeof payload === 'string') {
    return payload.length <= 2048 ? { valid: true, query: payload, limit: 50 } : { valid: false };
  }
  if (!isIpcRecord(payload) || !hasOnlyIpcKeys(payload, ['query', 'limit']) || typeof payload.query !== 'string' || payload.query.length > 2048) {
    return { valid: false };
  }
  const limit = payload.limit === undefined ? 50 : payload.limit;
  if (!Number.isSafeInteger(limit) || Number(limit) < 1 || Number(limit) > 100) return { valid: false };
  return { valid: true, query: payload.query, limit: Number(limit) };
}

export function validateTabPreferencesUpdate(value: unknown): value is RecordValue {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['lastTabPolicy', 'openLinksInBackground', 'cycleByRecentlyUsed', 'maxRecentlyClosed'])) return false;
  return !(
    (value.lastTabPolicy !== undefined && value.lastTabPolicy !== 'new-tab' && value.lastTabPolicy !== 'close-window') ||
    (value.openLinksInBackground !== undefined && typeof value.openLinksInBackground !== 'boolean') ||
    (value.cycleByRecentlyUsed !== undefined && typeof value.cycleByRecentlyUsed !== 'boolean') ||
    (value.maxRecentlyClosed !== undefined && (!Number.isSafeInteger(value.maxRecentlyClosed) || Number(value.maxRecentlyClosed) < 0 || Number(value.maxRecentlyClosed) > 500))
  );
}

export function validateTabGroupCreate(value: unknown): value is { name: string; color: string; windowId?: string } {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['name', 'color', 'windowId']) &&
    typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 64 &&
    typeof value.color === 'string' && value.color.length > 0 && value.color.length <= 32 &&
    (value.windowId === undefined || (typeof value.windowId === 'string' && value.windowId.length <= 160));
}

export function validateTabGroupUpdate(value: unknown): value is { name?: string; color?: string; collapsed?: boolean } {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['name', 'color', 'collapsed']) && Object.keys(value).length > 0 &&
    (value.name === undefined || (typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 64)) &&
    (value.color === undefined || (typeof value.color === 'string' && value.color.length > 0 && value.color.length <= 32)) &&
    (value.collapsed === undefined || typeof value.collapsed === 'boolean');
}

export function validateAgentPermissionResolution(value: unknown): value is { requestId: string; approved: boolean; reason?: string } {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['requestId', 'approved', 'reason']) &&
    typeof value.requestId === 'string' && value.requestId.trim().length > 0 && value.requestId.length <= 160 &&
    typeof value.approved === 'boolean' &&
    (value.reason === undefined || (typeof value.reason === 'string' && value.reason.length <= 256));
}

export function validateBrowserImportProfile(value: unknown): value is { browser: string; profileName: string; profilePath: string } {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['browser', 'profileName', 'profilePath']) &&
    typeof value.browser === 'string' && value.browser.length > 0 && value.browser.length <= 64 &&
    typeof value.profileName === 'string' && value.profileName.trim().length > 0 && value.profileName.length <= 256 &&
    typeof value.profilePath === 'string' && value.profilePath.trim().length > 0 && value.profilePath.length <= 4096;
}

export function validateNewTabShortcut(value: unknown): value is { title: string; url: string; bookmarkId?: string; favicon?: string } {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['title', 'url', 'bookmarkId', 'favicon']) &&
    typeof value.title === 'string' && value.title.length <= 2000 &&
    typeof value.url === 'string' && value.url.trim().length > 0 && value.url.length <= 8192 &&
    (value.bookmarkId === undefined || (typeof value.bookmarkId === 'string' && value.bookmarkId.length <= 256)) &&
    (value.favicon === undefined || (typeof value.favicon === 'string' && value.favicon.length <= 8192));
}

export function validateNewTabShortcutId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
}

export function validateTabId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
}

export function validateNewTabShortcutOrder(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 500 && value.every(validateNewTabShortcutId) && new Set(value).size === value.length;
}

export function validateNewTabPreferences(value: unknown): value is { showShortcuts?: boolean; showRecent?: boolean; showSearch?: boolean } {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['showShortcuts', 'showRecent', 'showSearch']) || Object.keys(value).length === 0) return false;
  return ['showShortcuts', 'showRecent', 'showSearch'].every((key) => value[key] === undefined || typeof value[key] === 'boolean');
}

function validateOptionalPartition(value: RecordValue): boolean {
  return value.partition === undefined || (typeof value.partition === 'string' && value.partition.length <= 256);
}

export function validateSitePermissionPromptResolution(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['requestId', 'decision', 'partition']) &&
    typeof value.requestId === 'string' && value.requestId.trim().length > 0 && value.requestId.length <= 160 &&
    typeof value.decision === 'string' && value.decision.length <= 32 && validateOptionalPartition(value);
}

export function validateSitePermissionOriginQuery(value: unknown, requireOrigin = true): boolean {
  if (value === undefined) return !requireOrigin;
  return isIpcRecord(value) && hasOnlyIpcKeys(value, requireOrigin ? ['origin', 'partition'] : ['partition']) &&
    (!requireOrigin || (typeof value.origin === 'string' && value.origin.trim().length > 0 && value.origin.length <= 2048)) &&
    validateOptionalPartition(value);
}

export function validateSitePermissionMutation(value: unknown, allowDecision: boolean): boolean {
  if (!isIpcRecord(value)) return false;
  const allowed = allowDecision ? ['origin', 'partition', 'capability', 'decision'] : ['origin', 'partition', 'capability'];
  return hasOnlyIpcKeys(value, allowed) &&
    typeof value.origin === 'string' && value.origin.trim().length > 0 && value.origin.length <= 2048 &&
    typeof value.capability === 'string' && value.capability.length <= 64 &&
    (!allowDecision || (typeof value.decision === 'string' && value.decision.length <= 32)) &&
    validateOptionalPartition(value);
}

export function validatePrivacyInventoryRequest(value: unknown): boolean {
  return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['partition']) && validateOptionalPartition(value));
}

export function validatePrivacyClearRequest(value: unknown): boolean {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['origin', 'categories', 'timeframe', 'partition', 'preservePreferences'])) return false;
  const categories = ['cookies', 'cache', 'storage', 'service_workers'];
  const timeframes = ['last-hour', 'last-24h', 'last-7d', 'last-4w', 'all'];
  return (value.origin === undefined || (typeof value.origin === 'string' && value.origin.length <= 2048)) &&
    Array.isArray(value.categories) && value.categories.length > 0 && value.categories.length <= categories.length &&
    value.categories.every((category) => typeof category === 'string' && categories.includes(category)) &&
    new Set(value.categories).size === value.categories.length &&
    (value.timeframe === undefined || (typeof value.timeframe === 'string' && timeframes.includes(value.timeframe))) &&
    validateOptionalPartition(value) &&
    (value.preservePreferences === undefined || typeof value.preservePreferences === 'boolean');
}

function validateOptionalRevision(value: unknown): boolean {
  return value === undefined || (Number.isSafeInteger(value) && Number(value) >= 0);
}

export function validateBookmarkCreateRequest(value: unknown, revision?: unknown): boolean {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['type', 'title', 'url', 'parentId', 'index', 'favicon', 'dateAdded']) || !validateOptionalRevision(revision)) return false;
  return (value.type === undefined || value.type === 'bookmark' || value.type === 'folder') &&
    typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 2000 &&
    (value.url === undefined || (typeof value.url === 'string' && value.url.length <= 8192)) &&
    (value.parentId === undefined || (typeof value.parentId === 'string' && value.parentId.length <= 200)) &&
    (value.index === undefined || (Number.isSafeInteger(value.index) && Number(value.index) >= 0 && Number(value.index) <= 10000)) &&
    (value.favicon === undefined || (typeof value.favicon === 'string' && value.favicon.length <= 8192)) &&
    (value.dateAdded === undefined || (Number.isSafeInteger(value.dateAdded) && Number(value.dateAdded) > 0));
}

export function validateBookmarkUpdateRequest(id: unknown, updates: unknown, revision?: unknown): boolean {
  return validateNewTabShortcutId(id) && isIpcRecord(updates) && hasOnlyIpcKeys(updates, ['title', 'url', 'favicon']) &&
    Object.keys(updates).length > 0 && validateOptionalRevision(revision) &&
    (updates.title === undefined || (typeof updates.title === 'string' && updates.title.trim().length > 0 && updates.title.length <= 2000)) &&
    (updates.url === undefined || (typeof updates.url === 'string' && updates.url.length > 0 && updates.url.length <= 8192)) &&
    (updates.favicon === undefined || (typeof updates.favicon === 'string' && updates.favicon.length <= 8192));
}

export function validateBookmarkIdRequest(id: unknown, revision?: unknown): boolean {
  return validateNewTabShortcutId(id) && validateOptionalRevision(revision);
}

export function validateBookmarkMoveRequest(value: unknown, revision?: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['id', 'targetParentId', 'index']) &&
    validateNewTabShortcutId(value.id) && typeof value.targetParentId === 'string' && value.targetParentId.length > 0 && value.targetParentId.length <= 200 &&
    (value.index === undefined || (Number.isSafeInteger(value.index) && Number(value.index) >= 0 && Number(value.index) <= 10000)) &&
    validateOptionalRevision(revision);
}

export function validateBookmarkReorderRequest(value: unknown, revision?: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['parentId', 'orderedChildIds']) &&
    typeof value.parentId === 'string' && value.parentId.length > 0 && value.parentId.length <= 200 &&
    Array.isArray(value.orderedChildIds) && value.orderedChildIds.length <= 1000 &&
    value.orderedChildIds.every(validateNewTabShortcutId) && new Set(value.orderedChildIds).size === value.orderedChildIds.length &&
    validateOptionalRevision(revision);
}

export function validateBookmarkBarPreferencesRequest(value: unknown, revision?: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['visible', 'showFavicons']) && Object.keys(value).length > 0 &&
    (value.visible === undefined || typeof value.visible === 'boolean') &&
    (value.showFavicons === undefined || typeof value.showFavicons === 'boolean') && validateOptionalRevision(revision);
}

export function validateBookmarkQuery(value: unknown): boolean {
  return typeof value === 'string' && value.length <= 2048;
}

export function validateLegacyBookmarkMigration(value: unknown): boolean {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['bookmarks', 'barVisible']) ||
      (value.barVisible !== undefined && typeof value.barVisible !== 'boolean') ||
      (value.bookmarks !== undefined && (!Array.isArray(value.bookmarks) || value.bookmarks.length > 5000))) return false;
  return (value.bookmarks ?? []).every((item) => isIpcRecord(item) && hasOnlyIpcKeys(item, ['id', 'title', 'url', 'folder', 'dateAdded', 'favicon']) &&
    (item.id === undefined || (typeof item.id === 'string' && item.id.length <= 200)) &&
    (item.title === undefined || (typeof item.title === 'string' && item.title.length <= 2000)) &&
    (item.url === undefined || (typeof item.url === 'string' && item.url.length <= 8192)) &&
    (item.folder === undefined || (typeof item.folder === 'string' && item.folder.length <= 500)) &&
    (item.dateAdded === undefined || (Number.isSafeInteger(item.dateAdded) && Number(item.dateAdded) > 0)) &&
    (item.favicon === undefined || (typeof item.favicon === 'string' && item.favicon.length <= 8192)));
}

export function validateHistoryQueryOptions(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['search', 'query', 'searchTerm', 'startTime', 'endTime', 'limit', 'offset', 'cursor'])) return false;
  const terms = ['search', 'query', 'searchTerm'];
  if (terms.some((key) => value[key] !== undefined && (typeof value[key] !== 'string' || String(value[key]).length > 2048))) return false;
  const validTime = (time: unknown) => time === undefined || (Number.isSafeInteger(time) && Number(time) >= 0);
  return validTime(value.startTime) && validTime(value.endTime) &&
    (value.startTime === undefined || value.endTime === undefined || Number(value.startTime) <= Number(value.endTime)) &&
    (value.limit === undefined || (Number.isSafeInteger(value.limit) && Number(value.limit) >= 1 && Number(value.limit) <= 500)) &&
    (value.offset === undefined || (Number.isSafeInteger(value.offset) && Number(value.offset) >= 0 && Number(value.offset) <= 100000)) &&
    (value.cursor === undefined || (typeof value.cursor === 'string' && value.cursor.length <= 512));
}

export function validateHistoryDeleteItemRequest(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['urlOrId']) && typeof value.urlOrId === 'string' && value.urlOrId.trim().length > 0 && value.urlOrId.length <= 8192;
}

export function validateHistoryDeleteRangeRequest(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['startTime', 'endTime']) &&
    Number.isSafeInteger(value.startTime) && Number(value.startTime) >= 0 &&
    Number.isSafeInteger(value.endTime) && Number(value.endTime) >= Number(value.startTime);
}

export function validateHistoryClearRequest(value: unknown): boolean {
  return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['clearRelatedData']) &&
    (value.clearRelatedData === undefined || typeof value.clearRelatedData === 'boolean'));
}

export function validatePageToolRequest(command: string, value: unknown): boolean {
  const noPayloadCommands = ['find-previous', 'get-zoom', 'zoom-in', 'zoom-out', 'zoom-reset', 'copy-url'];
  if (noPayloadCommands.includes(command)) return value === undefined;
  if (command === 'find-next') return value === undefined || typeof value === 'boolean';
  if (command === 'find-in-page') return isIpcRecord(value) && hasOnlyIpcKeys(value, ['text', 'forward', 'matchCase', 'findNext']) &&
    typeof value.text === 'string' && value.text.length <= 2048 &&
    ['forward', 'matchCase', 'findNext'].every((key) => value[key] === undefined || typeof value[key] === 'boolean');
  if (command === 'stop-find') return value === undefined || value === 'clearSelection' || value === 'keepSelection';
  if (command === 'set-zoom') return isIpcRecord(value) && hasOnlyIpcKeys(value, ['zoomLevel']) &&
    typeof value.zoomLevel === 'number' && Number.isFinite(value.zoomLevel) && value.zoomLevel >= 0.25 && value.zoomLevel <= 5;
  if (command === 'print') return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['silent', 'printBackground', 'deviceName']) &&
    ['silent', 'printBackground'].every((key) => value[key] === undefined || typeof value[key] === 'boolean') &&
    (value.deviceName === undefined || (typeof value.deviceName === 'string' && value.deviceName.length <= 256)));
  if (command === 'print-to-pdf') return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['landscape', 'displayHeaderFooter', 'printBackground']) &&
    ['landscape', 'displayHeaderFooter', 'printBackground'].every((key) => value[key] === undefined || typeof value[key] === 'boolean'));
  if (command === 'save-page') return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['format']) &&
    (value.format === undefined || value.format === 'HTMLComplete' || value.format === 'HTMLOnly' || value.format === 'MHTML'));
  if (command === 'share-page') return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['title', 'text', 'url']) &&
    ['title', 'text', 'url'].every((key) => value[key] === undefined || (typeof value[key] === 'string' && value[key].length <= 8192)));
  return false;
}

const PROFILE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
export function validateProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID_PATTERN.test(value) && !value.includes('..');
}

export function validateProfileCreateRequest(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['name', 'color', 'avatar']) &&
    typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 80 &&
    (value.color === undefined || (typeof value.color === 'string' && value.color.length <= 64)) &&
    (value.avatar === undefined || (typeof value.avatar === 'string' && value.avatar.length <= 512));
}

export function validateProfileRenameRequest(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['id', 'name']) && validateProfileId(value.id) &&
    typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 80;
}

export function validateProfileTargetRequest(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['profileId']) && validateProfileId(value.profileId);
}

export function validateBrowserSettingsPatch(value: unknown): boolean {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['startup', 'search', 'downloads', 'appearance', 'system', 'tabs', 'privacy']) || Object.keys(value).length === 0) return false;
  const sectionKeys: Record<string, string[]> = {
    startup: ['mode', 'homePages'],
    search: ['defaultProviderId', 'providers'],
    downloads: ['downloadDirectory', 'askEveryTime'],
    appearance: ['defaultZoomLevel', 'minFontSize', 'standardFontSize', 'fontFamily', 'theme'],
    system: ['isDefaultBrowser'],
    tabs: ['lastTabPolicy', 'openLinksInBackground', 'cycleByRecentlyUsed', 'overflowBehavior', 'maxRecentlyClosed'],
    privacy: ['blockThirdPartyCookies'],
  };
  for (const [section, allowed] of Object.entries(sectionKeys)) {
    const part = value[section];
    if (part === undefined) continue;
    if (!isIpcRecord(part) || !hasOnlyIpcKeys(part, allowed) || Object.keys(part).length === 0) return false;
    if (section === 'startup' && part.homePages !== undefined && (!Array.isArray(part.homePages) || part.homePages.length > 100 || part.homePages.some((url) => typeof url !== 'string' || url.length > 8192))) return false;
    if (section === 'search') {
      if (part.defaultProviderId !== undefined && (typeof part.defaultProviderId !== 'string' || part.defaultProviderId.length > 128)) return false;
      if (part.providers !== undefined && (!Array.isArray(part.providers) || part.providers.length > 100 || part.providers.some((provider) =>
        !isIpcRecord(provider) || !hasOnlyIpcKeys(provider, ['id', 'name', 'searchUrlTemplate', 'suggestUrlTemplate', 'isBuiltIn']) ||
        Object.values(provider).some((item) => typeof item === 'string' && item.length > 8192)))) return false;
    }
    if (section === 'downloads' && part.downloadDirectory !== undefined && (typeof part.downloadDirectory !== 'string' || part.downloadDirectory.length > 4096)) return false;
    if (section === 'appearance' && part.fontFamily !== undefined && (typeof part.fontFamily !== 'string' || part.fontFamily.length > 256)) return false;
    if (section === 'appearance' && part.theme !== undefined && !['light', 'dark', 'system'].includes(String(part.theme))) return false;
  }
  return true;
}

export function validateTabCreateOptions(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, ['id', 'openerTabId', 'activation', 'pinned', 'muted', 'groupId', 'targetWindowId', 'requestId'])) return false;
  return ['id', 'openerTabId', 'groupId', 'targetWindowId', 'requestId'].every((key) =>
    value[key] === undefined || (typeof value[key] === 'string' && value[key].length <= 200)) &&
    (value.activation === undefined || value.activation === 'foreground' || value.activation === 'background') &&
    (value.pinned === undefined || typeof value.pinned === 'boolean') &&
    (value.muted === undefined || typeof value.muted === 'boolean');
}

export function validateTabIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 500 && value.every(validateTabId) && new Set(value).size === value.length;
}

export function validateTabCycleOptions(value: unknown): boolean {
  return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['cycleByRecentlyUsed']) &&
    (value.cycleByRecentlyUsed === undefined || typeof value.cycleByRecentlyUsed === 'boolean'));
}

export function validateBrowserBounds(value: unknown): boolean {
  return isIpcRecord(value) && hasOnlyIpcKeys(value, ['x', 'y', 'width', 'height']) &&
    ['x', 'y', 'width', 'height'].every((key) => typeof value[key] === 'number' && Number.isFinite(value[key]) && Math.abs(Number(value[key])) <= 100000) &&
    Number(value.width) > 0 && Number(value.height) > 0 && Number(value.width) <= 10000 && Number(value.height) <= 10000;
}

export function validateBrowserLayout(panelWidth: unknown, toolbarHeight?: unknown): boolean {
  return typeof panelWidth === 'number' && Number.isFinite(panelWidth) && panelWidth >= 0 && panelWidth <= 10000 &&
    (toolbarHeight === undefined || (typeof toolbarHeight === 'number' && Number.isFinite(toolbarHeight) && toolbarHeight >= 0 && toolbarHeight <= 10000));
}

export function validateOverlayState(id: unknown, active: unknown): boolean {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 160 && typeof active === 'boolean';
}

export function validateTabDuplicateOptions(value: unknown): boolean {
  return value === undefined || (isIpcRecord(value) && hasOnlyIpcKeys(value, ['activation', 'confirmSensitive']) &&
    (value.activation === undefined || value.activation === 'foreground' || value.activation === 'background') &&
    (value.confirmSensitive === undefined || typeof value.confirmSensitive === 'boolean'));
}

export function validateAgentSettingsPayload(value: unknown): boolean {
  if (!isIpcRecord(value) || !hasOnlyIpcKeys(value, [
    'provider', 'ollamaUrl', 'models', 'laya', 'simulateHuman', 'aiControlEnabled', 'apiKey', 'anthropicApiKey',
    'geminiApiKey', 'openaiApiKey', 'aiControlConsentAt', 'useEmbeddedModels', 'allowRemoteScreenshotAnalysis', 'language', 'theme',
  ])) return false;
  const boundedString = (item: unknown, max: number) => typeof item === 'string' && item.length <= max;
  if (value.provider !== undefined && !['ollama', 'anthropic', 'gemini', 'openai', 'embedded'].includes(String(value.provider))) return false;
  const models = value.models;
  if (!boundedString(value.ollamaUrl, 2048) || !isIpcRecord(models) ||
      !hasOnlyIpcKeys(models, ['controller', 'perception', 'action', 'planning']) ||
      !['controller', 'perception', 'action', 'planning'].every((key) => boundedString(models[key], 256)) ||
      typeof value.simulateHuman !== 'boolean' || typeof value.aiControlEnabled !== 'boolean') return false;
  for (const key of ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'] as const) {
    if (value[key] !== undefined && !boundedString(value[key], 8192)) return false;
  }
  if (value.aiControlConsentAt !== undefined && !boundedString(value.aiControlConsentAt, 128)) return false;
  if (value.useEmbeddedModels !== undefined && typeof value.useEmbeddedModels !== 'boolean') return false;
  if (value.allowRemoteScreenshotAnalysis !== undefined && typeof value.allowRemoteScreenshotAnalysis !== 'boolean') return false;
  if (value.language !== undefined && value.language !== 'en' && value.language !== 'pt-BR') return false;
  if (value.theme !== undefined && value.theme !== 'light' && value.theme !== 'dark' && value.theme !== 'system') return false;
  if (value.laya !== undefined) {
    if (!isIpcRecord(value.laya) || !hasOnlyIpcKeys(value.laya, ['mode', 'checkpoint', 'thresholds']) ||
        (value.laya.mode !== undefined && !['off', 'shadow', 'active'].includes(String(value.laya.mode))) ||
        (value.laya.checkpoint !== undefined && !boundedString(value.laya.checkpoint, 256))) return false;
    if (value.laya.thresholds !== undefined && (!isIpcRecord(value.laya.thresholds) ||
      !hasOnlyIpcKeys(value.laya.thresholds, ['preExecution', 'postObservation', 'loopRecovery']) ||
      Object.values(value.laya.thresholds).some((threshold) => typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 0 || threshold > 1))) return false;
  }
  return true;
}

export function validateModelProvider(value: unknown): boolean {
  return value === undefined || value === 'ollama' || value === 'anthropic' || value === 'gemini' || value === 'openai' || value === 'embedded';
}

export function validateEmbeddedModelId(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(value);
}
