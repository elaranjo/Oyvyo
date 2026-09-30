import * as path from 'path';
import * as fs from 'fs';
import { DownloadDangerType } from './types';

const RESERVED_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.vbs', '.ps1', '.scr', '.msi',
  '.apk', '.com', '.pif', '.jar', '.reg', '.iso', '.dmg', '.app',
]);

const SENSITIVE_QUERY_PARAMS = new Set([
  'token',
  'access_token',
  'auth_token',
  'api_key',
  'apikey',
  'secret',
  'signature',
  'sig',
  'password',
  'passwd',
]);

export function sanitizeFilename(rawName: string, fallback: string = 'download'): string {
  if (!rawName || typeof rawName !== 'string') {
    return fallback;
  }

  // Normalize Unicode and replace control chars & path separators
  // eslint-disable-next-line no-control-regex
  let name = rawName.normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f]/g, '');
  // Strip relative parent/current directory segments and separators
  name = name.replace(/\.\.+[/\\]*/g, '').replace(/[/\\]+/g, '_');
  // Strip invalid file system characters: < > : " / \ | ? *
  name = name.replace(/[<>:"/\\|?*]+/g, '_');
  name = name.trim();

  // Strip leading dots and leading underscores
  while (name.startsWith('.') || name.startsWith('_')) {
    name = name.substring(1).trim();
  }

  if (!name) {
    return fallback;
  }

  // Check reserved DOS names
  const extIndex = name.lastIndexOf('.');
  const baseWithoutExt = extIndex > 0 ? name.substring(0, extIndex).toLowerCase() : name.toLowerCase();
  if (RESERVED_NAMES.has(baseWithoutExt)) {
    name = `_${name}`;
  }

  // Limit filename length (preserve extension)
  const MAX_BASE_LEN = 180;
  const MAX_EXT_LEN = 30;
  if (extIndex > 0) {
    let base = name.substring(0, extIndex);
    let ext = name.substring(extIndex);
    if (ext.length > MAX_EXT_LEN) {
      ext = ext.substring(0, MAX_EXT_LEN);
    }
    if (base.length > MAX_BASE_LEN) {
      base = base.substring(0, MAX_BASE_LEN);
    }
    name = `${base}${ext}`;
  } else if (name.length > MAX_BASE_LEN) {
    name = name.substring(0, MAX_BASE_LEN);
  }

  return name || fallback;
}

export function isPathContained(targetPath: string, baseDir: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(baseDir);
  return (
    resolvedTarget === resolvedBase ||
    resolvedTarget.startsWith(resolvedBase + path.sep)
  );
}

export function resolveNonCollidingPath(targetDirectory: string, filename: string): string {
  const sanitized = sanitizeFilename(filename);
  const dir = path.resolve(targetDirectory);
  let targetPath = path.join(dir, sanitized);

  if (!isPathContained(targetPath, dir)) {
    targetPath = path.join(dir, 'download');
  }

  if (!fs.existsSync(targetPath)) {
    return targetPath;
  }

  const ext = path.extname(sanitized);
  const base = path.basename(sanitized, ext);

  let counter = 1;
  while (counter < 10000) {
    const candidateName = `${base} (${counter})${ext}`;
    const candidatePath = path.join(dir, candidateName);
    if (!fs.existsSync(candidatePath)) {
      return candidatePath;
    }
    counter++;
  }

  return path.join(dir, `${base}_${Date.now()}${ext}`);
}

export function evaluateDownloadDanger(url: string, filename: string, mimeType?: string): DownloadDangerType {
  try {
    const parsed = new URL(url);
    const protocol = parsed.protocol.toLowerCase();
    if (!['http:', 'https:', 'blob:', 'data:'].includes(protocol)) {
      return 'dangerous_url';
    }
  } catch {
    return 'dangerous_url';
  }

  const ext = path.extname(filename).toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    return 'dangerous_file';
  }

  if (mimeType && (mimeType.includes('application/x-msdownload') || mimeType.includes('application/x-executable'))) {
    return 'dangerous_content';
  }

  return 'safe';
}

export function sanitizeDownloadUrl(rawUrl: string): { url: string; origin: string } {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = '';
    parsed.password = '';
    parsed.hash = '';

    // Strip sensitive auth tokens from search parameters
    const toDelete: string[] = [];
    parsed.searchParams.forEach((_val, key) => {
      if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
        toDelete.push(key);
      }
    });
    for (const key of toDelete) {
      parsed.searchParams.delete(key);
    }

    const origin = ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : '';
    return {
      url: parsed.toString(),
      origin,
    };
  } catch {
    return {
      url: rawUrl.split('?')[0] || rawUrl,
      origin: '',
    };
  }
}
