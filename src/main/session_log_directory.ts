import path from 'node:path';

export interface SessionLogDirectoryOptions {
  isPackaged: boolean;
  cwd: string;
  userDataPath: string;
}

export function resolveSessionLogDirectory(options: SessionLogDirectoryOptions): string {
  return options.isPackaged
    ? path.join(options.userDataPath, 'logs')
    : path.resolve(options.cwd, 'logs');
}
