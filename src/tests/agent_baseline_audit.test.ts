import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const { verifyAudit, verifyAuditPlanningLinks, retiredConsumers } = requireLocal('./src/scripts/verify_agent_baseline_audit.cjs');
const auditPath = path.resolve('openspec/changes/complete-agent-architecture/baseline-audit.json');
const current = () => JSON.parse(fs.readFileSync(auditPath, 'utf8'));

describe('current agent baseline audit provenance', () => {
  it('separately checks source-to-scenario planning links without attesting stale evidence', () => {
    const matrix = JSON.parse(fs.readFileSync('openspec/changes/complete-agent-architecture/acceptance-matrix.json', 'utf8'));
    expect(verifyAuditPlanningLinks(current(), matrix)).toEqual({ sourceCriteria: 63, scope: 'planning-links-only', acceptance: 'not-attested' });
    const changed = current();
    changed.items[0].requirements[0].requirement = 'altered';
    expect(() => verifyAuditPlanningLinks(changed, matrix)).toThrow('Requirement mapping changed');
    changed.items[0].scenarioRefs = [];
    expect(() => verifyAuditPlanningLinks(changed, matrix)).toThrow('Source scenario mapping changed');
  });
  it('reports local evidence files that are not part of a clean checkout', () => {
    const audit = current();
    const entry = Object.values(audit.evidenceRegistry)[0] as { paths: string[]; sourceSha256: Record<string, string> };
    const localOnlyPath = 'docs/evidence/local-only/untracked.log';
    entry.paths.push(localOnlyPath);
    entry.sourceSha256[localOnlyPath] = 'a'.repeat(64);

    expect(verifyAudit(audit).unavailableEvidencePaths).toBeGreaterThan(0);
  });
  it('maps all original criteria to current owners, requirements, scenarios and scoped evidence', () => {
    expect(verifyAudit(current())).toMatchObject({ originalCriteria: 63, classifications: { implemented: 1, partial: 49, unproved: 13 }, acceptance: 'not-attested' });
  });
  it.each(['missing-source', 'missing-owner', 'wrong-scenario', 'stale-code', 'unsupported-promotion', 'source-only-proof'])('rejects %s rather than attesting a weakened inventory', mutation => {
    const audit = current();
    if (mutation === 'missing-source') audit.items.pop();
    if (mutation === 'missing-owner') audit.items[0].owners = [];
    if (mutation === 'wrong-scenario') audit.items[0].scenarioRefs = [];
    if (mutation === 'stale-code') audit.sourceSnapshot['src/core/browser_task_runtime.ts'] = '0'.repeat(64);
    if (mutation === 'unsupported-promotion') audit.items[0].assessment = 'implemented';
    if (mutation === 'source-only-proof') audit.evidenceRegistry['private-recovery-closure'].kind = 'source-only';
    expect(() => verifyAudit(audit)).toThrow();
  });
  it('finds retired consumers in real import/require syntax while ignoring mentions in prose strings', () => {
    const files = [
      { path: 'src/tests/virtual.ts', content: 'import { client } from "../ai/llm_gateway";' },
      { path: 'src/core/virtual.cjs', content: 'require("../ai/assistant_response");' },
      { path: 'src/core/prose.ts', content: 'const note = "assistant_response was removed";' },
    ];
    expect(retiredConsumers(files, ['src/ai/llm_gateway.ts', 'src/ai/assistant_response.ts'])).toEqual([
      { path: 'src/tests/virtual.ts', module: '../ai/llm_gateway' },
      { path: 'src/core/virtual.cjs', module: '../ai/assistant_response' },
    ]);
  });
});
