import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';

const LEGACY_DIRECTORY_NAME = 'ybytu';
const MIGRATION_MARKER = 'legacy-ybytu-migration.json';

export interface UserDataMigrationResult {
  status: 'not-needed' | 'already-complete' | 'migrated' | 'partial';
  source: string;
  destination: string;
  filesCopied: number;
  filesPreserved: number;
  error?: string;
}

/**
 * Copy the old Electron app-data tree into Oyvyo's directory without removing
 * the source or replacing files already created by the current installation.
 * Same-volume files are hard-linked to avoid copying multi-gigabyte model
 * weights; each link is removed if any part of the migration fails.
 */
export function migrateLegacyUserData(
  currentUserDataDirectory: string,
  legacyDirectoryName = LEGACY_DIRECTORY_NAME,
): UserDataMigrationResult {
  const destination = path.resolve(currentUserDataDirectory);
  const source = path.resolve(path.dirname(destination), legacyDirectoryName);
  const emptyResult = (status: UserDataMigrationResult['status']): UserDataMigrationResult => ({
    status, source, destination, filesCopied: 0, filesPreserved: 0,
  });

  if (source === destination || !fs.existsSync(source) || !fs.statSync(source).isDirectory()) {
    return emptyResult('not-needed');
  }
  const marker = path.join(destination, MIGRATION_MARKER);
  if (fs.existsSync(marker)) return emptyResult('already-complete');

  fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(destination, 0o700);
  const createdFiles: string[] = [];
  const createdDirectories: string[] = [];
  let filesCopied = 0;
  let filesPreserved = 0;
  const markerTemporary = `${marker}.${process.pid}.tmp`;

  const copyTree = (sourceDirectory: string, destinationDirectory: string): void => {
    for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
      const sourcePath = path.join(sourceDirectory, entry.name);
      const destinationPath = path.join(destinationDirectory, entry.name);
      if (entry.isSymbolicLink()) continue;

      if (entry.isDirectory()) {
        if (!fs.existsSync(destinationPath)) {
          fs.mkdirSync(destinationPath, { mode: 0o700 });
          createdDirectories.push(destinationPath);
        } else if (!fs.statSync(destinationPath).isDirectory()) {
          filesPreserved += 1;
          continue;
        }
        copyTree(sourcePath, destinationPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (fs.existsSync(destinationPath)) {
        filesPreserved += 1;
        continue;
      }

      try {
        if (mustCopyIndependently(entry.name, sourcePath, source)) throw new Error('copy independently');
        fs.linkSync(sourcePath, destinationPath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if ((error as Error).message !== 'copy independently' && !['EXDEV', 'EPERM', 'EACCES', 'EMLINK', 'ENOTSUP'].includes(code ?? '')) throw error;
        const temporaryPath = `${destinationPath}.${process.pid}.migration-tmp`;
        try {
          fs.copyFileSync(sourcePath, temporaryPath, fs.constants.COPYFILE_EXCL);
          const sourceHash = hashFile(sourcePath);
          if (hashFile(temporaryPath) !== sourceHash) throw new Error('legacy file copy verification failed');
          if (isSensitiveFile(entry.name) && process.platform !== 'win32') fs.chmodSync(temporaryPath, 0o600);
          fs.renameSync(temporaryPath, destinationPath);
        } finally {
          if (fs.existsSync(temporaryPath)) fs.rmSync(temporaryPath, { force: true });
        }
      }
      createdFiles.push(destinationPath);
      filesCopied += 1;
    }
  };

  try {
    copyTree(source, destination);
    const metadata = {
      sourceDirectory: source,
      migratedAt: new Date().toISOString(),
      filesCopied,
      filesPreserved,
      sourceRetained: true,
    };
    fs.writeFileSync(markerTemporary, `${JSON.stringify(metadata, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    fs.renameSync(markerTemporary, marker);
    return { status: 'migrated', source, destination, filesCopied, filesPreserved };
  } catch (error) {
    try { fs.rmSync(markerTemporary, { force: true }); } catch { /* next startup can retry */ }
    for (const file of createdFiles.reverse()) {
      try { fs.rmSync(file, { force: true }); } catch { /* retain source for retry */ }
    }
    for (const directory of createdDirectories.reverse()) {
      try { fs.rmdirSync(directory); } catch { /* non-empty dirs contain pre-existing data */ }
    }
    return {
      status: 'partial', source, destination, filesCopied: 0, filesPreserved,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function mustCopyIndependently(name: string, filePath: string, sourceRoot: string): boolean {
  const relativePath = path.relative(sourceRoot, filePath);
  const isManagedModel = relativePath.split(path.sep)[0] === 'models';
  return !isManagedModel || isSensitiveFile(name) || /(?:\.sqlite3?|\.db)(?:-(?:wal|shm))?$/i.test(filePath);
}

function isSensitiveFile(name: string): boolean {
  return name.toLowerCase() === 'api-keys.json' || name.toLowerCase().includes('credential');
}

function hashFile(filePath: string): string {
  const hash = createHash('sha256');
  const descriptor = fs.openSync(filePath, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead: number;
    do {
      bytesRead = fs.readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytesRead > 0) hash.update(buffer.subarray(0, bytesRead));
    } while (bytesRead > 0);
  } finally {
    fs.closeSync(descriptor);
  }
  return hash.digest('hex');
}
