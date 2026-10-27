import {
  CURRENT_NEWTAB_SCHEMA_VERSION,
  type NewTabData,
  type NewTabPreferences,
  type NewTabShortcut,
} from './types';

export class NewTabValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NewTabValidationError';
  }
}

export function createDefaultNewTabData(profileId: string): NewTabData {
  const now = Date.now();
  const defaultShortcuts: NewTabShortcut[] = [
    {
      id: `shortcut-default-1`,
      title: 'GitHub',
      url: 'https://github.com',
      dateAdded: now,
    },
    {
      id: `shortcut-default-2`,
      title: 'Wikipedia',
      url: 'https://wikipedia.org',
      dateAdded: now,
    },
    {
      id: `shortcut-default-3`,
      title: 'Hacker News',
      url: 'https://news.ycombinator.com',
      dateAdded: now,
    },
  ];

  const defaultPreferences: NewTabPreferences = {
    showShortcuts: true,
    showRecent: true,
    showSearch: true,
  };

  return {
    schemaVersion: CURRENT_NEWTAB_SCHEMA_VERSION,
    profileId,
    revision: 1,
    shortcuts: defaultShortcuts,
    preferences: defaultPreferences,
    lastUpdated: now,
  };
}

export function validateNewTabData(data: unknown): NewTabData {
  if (!data || typeof data !== 'object') {
    throw new NewTabValidationError('NewTabData must be an object.');
  }

  const obj = data as Record<string, any>;

  if (obj.schemaVersion !== CURRENT_NEWTAB_SCHEMA_VERSION) {
    throw new NewTabValidationError(
      `Unsupported schemaVersion: expected ${CURRENT_NEWTAB_SCHEMA_VERSION}, got ${obj.schemaVersion}`
    );
  }

  if (typeof obj.profileId !== 'string' || !obj.profileId.trim()) {
    throw new NewTabValidationError('NewTabData requires a non-empty profileId.');
  }

  if (typeof obj.revision !== 'number' || obj.revision < 0) {
    throw new NewTabValidationError('NewTabData revision must be a non-negative number.');
  }

  if (!Array.isArray(obj.shortcuts)) {
    throw new NewTabValidationError('NewTabData shortcuts must be an array.');
  }

  const seenIds = new Set<string>();
  const validatedShortcuts: NewTabShortcut[] = [];

  for (const s of obj.shortcuts) {
    if (!s || typeof s !== 'object') {
      throw new NewTabValidationError('Invalid shortcut item in shortcuts array.');
    }
    if (typeof s.id !== 'string' || !s.id.trim()) {
      throw new NewTabValidationError('Shortcut item must have a valid id.');
    }
    if (seenIds.has(s.id)) {
      throw new NewTabValidationError(`Duplicate shortcut id '${s.id}'.`);
    }
    seenIds.add(s.id);

    if (typeof s.title !== 'string') {
      throw new NewTabValidationError(`Shortcut '${s.id}' must have a title string.`);
    }

    if (typeof s.url !== 'string' || !s.url.trim()) {
      throw new NewTabValidationError(`Shortcut '${s.id}' must have a non-empty url.`);
    }

    validatedShortcuts.push({
      id: s.id,
      title: s.title.trim(),
      url: s.url.trim(),
      bookmarkId: typeof s.bookmarkId === 'string' ? s.bookmarkId : undefined,
      favicon: typeof s.favicon === 'string' ? s.favicon : undefined,
      dateAdded: typeof s.dateAdded === 'number' ? s.dateAdded : Date.now(),
    });
  }

  if (!obj.preferences || typeof obj.preferences !== 'object') {
    throw new NewTabValidationError('NewTabData preferences must be an object.');
  }

  const prefs: NewTabPreferences = {
    showShortcuts: obj.preferences.showShortcuts !== false,
    showRecent: obj.preferences.showRecent !== false,
    showSearch: obj.preferences.showSearch !== false,
  };

  return {
    schemaVersion: CURRENT_NEWTAB_SCHEMA_VERSION,
    profileId: obj.profileId,
    revision: obj.revision,
    shortcuts: validatedShortcuts,
    preferences: prefs,
    lastUpdated: typeof obj.lastUpdated === 'number' ? obj.lastUpdated : Date.now(),
  };
}
