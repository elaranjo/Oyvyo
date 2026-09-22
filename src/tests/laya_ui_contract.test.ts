import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Laya settings surface contract', () => {
  it('exposes mode, lifecycle status, preparation, cancellation and unload controls', () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    expect(source).toContain('getLayaStatus');
    expect(source).toContain('prepareLaya');
    expect(source).toContain('cancelLayaPreparation');
    expect(source).toContain('unloadLaya');
    expect(source).toContain('shadow');
    expect(source).toContain('active');
    expect(source).toContain('preExecution');
    expect(source).toContain('postObservation');
    expect(source).toContain('loopRecovery');
  });
});
