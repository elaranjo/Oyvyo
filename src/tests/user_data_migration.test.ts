import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { migrateLegacyUserData } from '../main/user_data_migration';

const temporaryRoots: string[] = [];

function fixtureRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-user-data-migration-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('legacy ybytu user-data migration', () => {
  it('preserves provider settings and downloaded model files while retaining the source', () => {
    const parent = fixtureRoot();
    const source = path.join(parent, 'ybytu');
    const destination = path.join(parent, 'oyvyo');
    const settings = {
      provider: 'ollama',
      ollamaUrl: 'http://127.0.0.1:11434',
      models: { controller: 'gemma4:31b-cloud', perception: 'showui-2b' },
    };
    const modelBytes = Buffer.from('existing verified local model bytes');
    fs.mkdirSync(path.join(source, 'models', 'qwen'), { recursive: true });
    fs.writeFileSync(path.join(source, 'settings.json'), JSON.stringify(settings));
    fs.writeFileSync(path.join(source, 'models', 'qwen', 'model.gguf'), modelBytes);

    const result = migrateLegacyUserData(destination);

    expect(result).toMatchObject({ status: 'migrated', filesCopied: 2, filesPreserved: 0 });
    expect(JSON.parse(fs.readFileSync(path.join(destination, 'settings.json'), 'utf8'))).toEqual(settings);
    expect(fs.readFileSync(path.join(destination, 'models', 'qwen', 'model.gguf'))).toEqual(modelBytes);
    expect(fs.existsSync(path.join(source, 'settings.json'))).toBe(true);
    expect(fs.readFileSync(path.join(source, 'models', 'qwen', 'model.gguf'))).toEqual(modelBytes);
    fs.writeFileSync(path.join(destination, 'settings.json'), '{"provider":"updated"}');
    expect(JSON.parse(fs.readFileSync(path.join(source, 'settings.json'), 'utf8'))).toEqual(settings);
    expect(JSON.parse(fs.readFileSync(path.join(destination, 'legacy-ybytu-migration.json'), 'utf8')))
      .toMatchObject({ filesCopied: 2, sourceRetained: true });
  });

  it('does not overwrite newer files and is idempotent after a completed migration', () => {
    const parent = fixtureRoot();
    const source = path.join(parent, 'ybytu');
    const destination = path.join(parent, 'oyvyo');
    fs.mkdirSync(source);
    fs.mkdirSync(destination);
    fs.writeFileSync(path.join(source, 'settings.json'), '{"provider":"legacy"}');
    fs.writeFileSync(path.join(source, 'api-keys.json'), '{"ciphertext":"legacy-secret"}');
    fs.writeFileSync(path.join(destination, 'settings.json'), '{"provider":"new"}');

    const first = migrateLegacyUserData(destination);
    expect(first).toMatchObject({ status: 'migrated', filesCopied: 1, filesPreserved: 1 });
    expect(fs.readFileSync(path.join(destination, 'settings.json'), 'utf8')).toBe('{"provider":"new"}');
    expect(fs.readFileSync(path.join(destination, 'api-keys.json'), 'utf8')).toBe('{"ciphertext":"legacy-secret"}');

    fs.writeFileSync(path.join(source, 'later-file'), 'retry should not overwrite or duplicate a completed import');
    expect(migrateLegacyUserData(destination)).toMatchObject({ status: 'already-complete' });
    expect(fs.existsSync(path.join(destination, 'later-file'))).toBe(false);
    expect(fs.existsSync(path.join(source, 'later-file'))).toBe(true);
  });

  it('copies missing files on retry when an earlier process left a partial destination without a marker', () => {
    const parent = fixtureRoot();
    const source = path.join(parent, 'ybytu');
    const destination = path.join(parent, 'oyvyo');
    fs.mkdirSync(source);
    fs.mkdirSync(destination);
    fs.writeFileSync(path.join(source, 'settings.json'), '{"provider":"ollama"}');
    fs.writeFileSync(path.join(source, 'model.gguf'), 'model payload');
    fs.writeFileSync(path.join(destination, 'settings.json'), '{"provider":"newer"}');

    expect(migrateLegacyUserData(destination)).toMatchObject({ status: 'migrated', filesCopied: 1, filesPreserved: 1 });
    expect(fs.readFileSync(path.join(destination, 'settings.json'), 'utf8')).toBe('{"provider":"newer"}');
    expect(fs.readFileSync(path.join(destination, 'model.gguf'), 'utf8')).toBe('model payload');
    expect(fs.existsSync(path.join(source, 'model.gguf'))).toBe(true);
  });

  it('rolls back files created in a failed attempt and can retry from the retained source', () => {
    const parent = fixtureRoot();
    const source = path.join(parent, 'ybytu');
    const destination = path.join(parent, 'oyvyo');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, 'model.gguf'), 'recoverable source bytes');
    const link = vi.spyOn(fs, 'linkSync').mockImplementation(() => {
      const error = new Error('cross-device link') as NodeJS.ErrnoException;
      error.code = 'EXDEV';
      throw error;
    });
    const copy = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => { throw new Error('disk full'); });
    try {
      expect(migrateLegacyUserData(destination)).toMatchObject({ status: 'partial', error: 'disk full' });
    } finally {
      link.mockRestore();
      copy.mockRestore();
    }
    expect(fs.existsSync(path.join(source, 'model.gguf'))).toBe(true);
    expect(fs.existsSync(path.join(destination, 'model.gguf'))).toBe(false);
    expect(fs.existsSync(path.join(destination, 'legacy-ybytu-migration.json'))).toBe(false);

    expect(migrateLegacyUserData(destination)).toMatchObject({ status: 'migrated', filesCopied: 1 });
    expect(fs.readFileSync(path.join(destination, 'model.gguf'), 'utf8')).toBe('recoverable source bytes');
  });
});
