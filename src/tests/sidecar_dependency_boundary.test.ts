import { describe, expect, it } from 'vitest';

const { inspectTree } = require('../scripts/verify_sidecar_dependencies.cjs') as { inspectTree: (tree: string) => void };

describe('sidecar production dependency boundary', () => {
  it('accepts a normal graph without inference packages', () => {
    expect(() => inspectTree('oyvyo-agent-sidecar v0.1.0\noyvyo-core v0.1.0\nregex v1.0.0\n')).not.toThrow();
  });

  it.each(['ort', 'ort-sys', 'ndarray', 'tokenizers'])('rejects %s even when transitive', name => {
    expect(() => inspectTree(`oyvyo-agent-sidecar v0.1.0\nother v1.0.0\n${name} v1.0.0\n`)).toThrow(name);
  });

  it.each(['', 'other v1.0.0\n', 'oyvyo-agent-sidecar v0.1.0\nmalformed\n'])('rejects incomplete or malformed Cargo output', tree => {
    expect(() => inspectTree(tree)).toThrow();
  });
});
