import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const { argumentsFor, verifyProvenance, verifySubjects, POLICY } = requireLocal('./src/scripts/candidate_provenance.cjs');
const gate = requireLocal('./src/scripts/agent_candidate_gate.cjs');
import { candidateGateFixture } from './helpers/candidate_gate_fixture';
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
const revision = 'a'.repeat(40), success = { exitCode: 0, signal: null, timedOut: false };
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-provenance-unit-')); roots.push(root);
  const manifest = path.join(root, 'manifest.json'), bundle = path.join(root, 'bundle.json');
  fs.writeFileSync(manifest, '{}'); fs.writeFileSync(bundle, '{}'); return { root, manifest, bundle };
}
function admissionFixture() {
  const complete = candidateGateFixture(gate, roots);
  return { ...complete, manifest: complete.manifestFile, bundle: complete.bundleFile,
    witness: path.join(complete.evidence, 'witness.json'),
    run: (attest: unknown, readIdentity = () => complete.identity) => complete.verifyRelease(attest, readIdentity) };
}

describe('producer provenance (signature outcomes in unit tests are controlled fixtures)', () => {
  it('pins repository, producer workflow, signer/source revision, issuer and predicate', () => {
    const args = argumentsFor('manifest.json', revision);
    for (const [flag, value] of [['--repo', POLICY.repository], ['--signer-workflow', POLICY.workflow], ['--source-digest', revision], ['--signer-digest', revision], ['--cert-oidc-issuer', POLICY.issuer], ['--predicate-type', POLICY.predicate]]) expect(args[args.indexOf(flag) + 1]).toBe(value);
    expect(args).not.toContain('--bundle'); expect(args).not.toContain('--owner');
  });
  it.each(['x', 'a'.repeat(41), 'a'.repeat(63), '-R evil/repo', 'a'.repeat(40) + '\n'])('rejects invalid revision %s', value => {
    expect(() => argumentsFor('manifest.json', value)).toThrow('attestation_identity_invalid');
  });
  it('requires both subjects to pass the fixed verifier', async () => {
    const f = fixture(), run = vi.fn(async () => success); const result = await verifyProvenance(f.manifest, f.bundle, revision, run);
    expect(result.verified).toBe(true); expect(run).toHaveBeenCalledTimes(2); expect(result.checks.map((x: { subject: string }) => x.subject)).toEqual(['manifest', 'bundle']);
  });
  it.each([{ exitCode: 1, signal: null, timedOut: false }, { exitCode: null, signal: null, timedOut: false },
    { exitCode: 0, signal: 'SIGTERM', timedOut: false }, { exitCode: 0, signal: null, timedOut: true }, { verified: true }])('rejects failure/incomplete verifier outcome %#', async outcome => {
    const f = fixture(), run = vi.fn(async () => outcome); expect((await verifyProvenance(f.manifest, f.bundle, revision, run)).verified).toBe(false); expect(run).toHaveBeenCalledTimes(1);
  });
  it.each(['missing', 'symlink'])('rejects %s subject before invoking the verifier', async kind => {
    const f = fixture(); fs.unlinkSync(f.manifest); if (kind === 'symlink') fs.symlinkSync(f.bundle, f.manifest);
    const run = vi.fn(async () => success); expect((await verifyProvenance(f.manifest, f.bundle, revision, run)).verified).toBe(false); expect(run).not.toHaveBeenCalled();
  });
  it('rejects the bundle after the manifest passed', async () => {
    const f = fixture(), run = vi.fn().mockResolvedValueOnce(success).mockResolvedValueOnce({ ...success, exitCode: 1 });
    const result = await verifyProvenance(f.manifest, f.bundle, revision, run); expect(result.verified).toBe(false); expect(result.checks[0].verified).toBe(true); expect(run).toHaveBeenCalledTimes(2);
  });
  it('rejects subject mutation during signature verification', async () => {
    const f = fixture(); const result = await verifyProvenance(f.manifest, f.bundle, revision, async () => { fs.writeFileSync(f.manifest, '{"changed":true}'); return success; });
    expect(result.verified).toBe(false); expect(result.issueCodes).toContain('attested_subject_changed');
  });
  it('does not expose exceptions or untrusted verifier contents', async () => {
    const f = fixture(); const result = await verifyProvenance(f.manifest, f.bundle, revision, async () => { throw new Error('SYNTHETIC_SECRET_9384'); });
    expect(result.verified).toBe(false); expect(JSON.stringify(result)).not.toContain('SYNTHETIC_SECRET_9384');
  });
  it('does not invoke provenance for already incomplete admission', async () => {
    const f = admissionFixture(); fs.unlinkSync(f.bundle); const attest = vi.fn(async () => ({ verified: true }));
    expect((await f.run(attest)).status).toBe('blocked'); expect(attest).not.toHaveBeenCalled();
  });
  it('requires verified producer provenance after the current gates are eligible', async () => {
    const f = admissionFixture(), rejected = vi.fn(async () => ({ verified: false }));
    expect((await f.run(rejected)).status).toBe('blocked'); expect(rejected).toHaveBeenCalledOnce();
    const accepted = vi.fn(async () => ({ verified: true }));
    expect(await f.run(accepted)).toMatchObject({ status: 'eligible', provenanceVerified: true, publicationAuthorized: false });
    expect(accepted).toHaveBeenCalledOnce();
  });
  it.each(['artifact', 'witness', 'source', 'bundle'])('rechecks %s after the verifier yields', async kind => {
    const f = admissionFixture(); let identity = f.identity;
    const attest = vi.fn(async () => {
      if (kind === 'artifact') fs.writeFileSync(path.join(f.artifacts, 'app.dmg'), 'OTHER CANDIDATE');
      if (kind === 'witness') fs.writeFileSync(f.witness, 'OTHER WITNESS');
      if (kind === 'source') identity = { ...identity, sourceFingerprint: 'c'.repeat(64) };
      if (kind === 'bundle') fs.appendFileSync(f.bundle, '\n');
      return { verified: true };
    });
    const result = await f.run(attest, () => identity);
    expect(attest).toHaveBeenCalledOnce();
    expect(result.status).toBe('blocked'); expect(result.provenanceVerified).toBe(false);
  });
  it('does not put an injected verifier reason into diagnostics', async () => {
    const f = admissionFixture(), attest = vi.fn(async () => ({ verified: false, issueCodes: ['SYNTHETIC_SECRET_654'] }));
    const result = await f.run(attest);
    expect(attest).toHaveBeenCalledOnce();
    expect(result.status).toBe('blocked'); expect(JSON.stringify(result)).not.toContain('SYNTHETIC_SECRET_654');
  });
  it('attests only manifests actually prepared in all three existing native jobs', () => {
    const yaml = requireLocal('js-yaml'), workflow = yaml.load(fs.readFileSync('.github/workflows/release-validation.yml', 'utf8'));
    expect(workflow.permissions).toMatchObject({ contents: 'read', 'id-token': 'write', attestations: 'write' });
    for (const job of ['macos-arm64','windows-x64','linux-x64'].map(name=>workflow.jobs[name]) as { steps: any[] }[]) {
      const prepare = job.steps.findIndex(s => s.run?.includes('agent_candidate_gate.cjs prepare'));
      const attest = job.steps.findIndex(s => s.uses === 'actions/attest@v4' && s.with?.['subject-path'] === 'release-candidate/manifest.json');
      const upload = job.steps.findIndex(s => s.uses === 'actions/upload-artifact@v4' && s.with?.path === 'release-candidate/');
      expect(prepare).toBeGreaterThan(-1); expect(attest).toBeGreaterThan(prepare); expect(upload).toBeGreaterThan(attest);
      expect(job.steps[attest].with['subject-path']).toBe('release-candidate/manifest.json');
    }
    // No absent producer is represented by a conditional attestation of a file.
    expect(fs.readFileSync('.github/workflows/release-validation.yml', 'utf8')).not.toContain('subject-path: evidence/bundle.json');
    expect(workflow.jobs['assemble-evidence'].if).toBe("inputs.mode == 'assemble-evidence'");
  });
});


describe('attested report batch (controlled signature outcomes)',()=>{
 function batch(){const f=fixture();const subjects=[['manifest',f.manifest],...Object.keys(gate.CHECKS).map(name=>{const file=path.join(f.root,name+'.json');fs.writeFileSync(file,'{}');return[name,file];})];return{...f,subjects};}
 it('requires one manifest and seven verified report subjects under the same pinned signer',async()=>{const f=batch(),run=vi.fn(async()=>success);const proof=await verifySubjects(f.subjects,revision,run);expect(proof.verified).toBe(true);expect(run).toHaveBeenCalledTimes(8);expect(proof.checks.map((x:any)=>x.subject)).toEqual(f.subjects.map(x=>x[0]));for(const[args]of run.mock.calls as any[])expect(args[args.indexOf('--signer-workflow')+1]).toBe(POLICY.workflow);});
 it.each([0,4,7])('refuses the entire batch when subject %s fails verification',async failed=>{const f=batch();let calls=0;const run=vi.fn(async()=>calls++===failed?{...success,exitCode:1}:success);expect((await verifySubjects(f.subjects,revision,run)).verified).toBe(false);expect(run).toHaveBeenCalledTimes(failed+1);});
 it('rechecks early subjects after the final verifier has yielded',async()=>{const f=batch();let calls=0;const proof=await verifySubjects(f.subjects,revision,async()=>{if(++calls===8)fs.appendFileSync(f.manifest,' ');return success;});expect(proof.verified).toBe(false);expect(proof.issueCodes).toContain('attested_subject_changed');});
 it.each(['empty','too-many','duplicate'])('refuses %s subject lists before invoking the verifier',async kind=>{const f=batch();const subjects=kind==='empty'?[]:kind==='too-many'?[...f.subjects,['extra',f.bundle]]:[f.subjects[0],f.subjects[0]],run=vi.fn(async()=>success);expect((await verifySubjects(subjects,revision,run)).verified).toBe(false);expect(run).not.toHaveBeenCalled();});
});
