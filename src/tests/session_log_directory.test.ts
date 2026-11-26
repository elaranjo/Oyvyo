import { describe, expect, it } from 'vitest';
import { resolveSessionLogDirectory } from '../main/session_log_directory';

describe('session log directory', () => {
  it('stores packaged app logs under writable user data regardless of the launch directory', () => {
    expect(resolveSessionLogDirectory({
      isPackaged: true,
      cwd: '/',
      userDataPath: '/Users/test/Library/Application Support/oyvyo',
    })).toBe('/Users/test/Library/Application Support/oyvyo/logs');
  });

  it('keeps development logs in the project working directory', () => {
    expect(resolveSessionLogDirectory({
      isPackaged: false,
      cwd: '/Users/test/Projects/Aether-Browser',
      userDataPath: '/Users/test/Library/Application Support/oyvyo',
    })).toBe('/Users/test/Projects/Aether-Browser/logs');
  });
});
