from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent;base=Path('openspec/changes/complete-agent-architecture')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=Path('docs/evidence/complete-agent-architecture/candidate-admission/validation.json');old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
for p,h in old['sourceSha256'].items():
 if (p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json'])and p!='src/scripts/agent_candidate_gate.cjs':assert sha(p)==h,p
for p,b in [('src/scripts/agent_candidate_gate.cjs','gate-before.cjs'),('.github/workflows/release.yml','release-before.yml'),('.github/workflows/release-validation.yml','release-validation-before.yml'),('docs/agent-candidate-admission.md','runbook-before.md')]:assert sha(root/b)==old['sourceSha256'][p],p
assert sha(root/'baseline-audit-before.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
for frozen in ['process-frozen-before.json','cli-frozen-before.json']:
 for p,h in read(root/frozen).items():assert sha(p)==h,p
processes=read(root/'process-results.json');assert len(processes)==9
for row in processes:
 assert row['ownerExitCode']==0 and row['removed']and row['frozenInputsUnchanged']and row['noSecretInDiagnostic']and row['ghSignatureResultsAreFixtures']and not row['actualGitHubCryptoOrNetwork']and not Path(row['temporaryRoot']).exists()
 if row['mode']=='hang':assert 44000<=row['elapsedMs']<55000
 proof=read(root/f"{row['round']}-{row['mode']}"/'proof.json');assert proof['verified']==(row['mode']=='success')
 assert len(proof['checks'])==(2 if row['mode']=='success'else 1)
cli=read(root/'cli-results.json');assert len(cli)==9
for row in cli:
 assert row['prepareExitCode']==0 and row['verifyExitCode']==(0 if row['mode']=='success'else 1)and row['fixtureInstallerReportsAndSignatureResults']and not row['actualGitHubCryptoNetworkOrPublication']and row['removed']and row['frozenInputsUnchanged']and not Path(row['temporaryRoot']).exists()
 proof=read(root/f"cli-{row['round']}-{row['mode']}"/'admission.json');assert proof['provenanceVerified']==(row['mode']=='success')and not proof['publicationAuthorized']
 if row['mode']=='failure':assert 'producer_provenance_unverified'in proof['issueCodes']
 if row['mode']=='candidate-change':assert 'candidate_artifacts_changed'in proof['issueCodes']
log=(root/'typescript.log').read_text();assert re.search(r'Test Files\s+225 passed',log)and re.search(r'Tests\s+4272 passed',log)
assert '71 passed'in(root/'targeted.log').read_text()
for p in ['typecheck.log','lint.log','syntax.log','diff.log']:assert not(root/p).read_text().strip(),p
assert 'not-attested'in(root/'audit.log').read_text()and 'is valid'in(root/'openspec.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
assert '2.91.0'in(root/'gh-version.txt').read_text()
for flag in ['--signer-workflow','--signer-digest','--source-digest','--cert-oidc-issuer','--predicate-type']:assert flag in(root/'gh-verify-help.txt').read_text()
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
tasks=(base/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==31 and re.search(r'^- \[ \] 11\.2 ',tasks,re.M)
new=['src/scripts/candidate_provenance.cjs','src/tests/candidate_provenance.test.ts',str(base/'candidate-provenance-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'11.2 partial: mandatory provenance of both manifest and report bundle from pinned repository/workflow/revisions through gh; production CLI rechecks inputs after signature wait. Manifest attestation configured only; real producers and GitHub cryptographic execution remain pending.',
 'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'userConfirmedAvailability':{'continueOnMac':True,'windowsX64Available':False,'linuxX64Available':False,'realMultimodalEvaluatorAuthorized':False,'preserveUnavailableCriteria':True},
 'checks':{'typescript':{'passed':4272,'files':225,'newCases':25,'fresh':True},'targeted':{'passed':71,'files':2},'typecheck':'passed','lint':{'scope':'changed scripts and new test','errors':0,'warnings':0},'syntax':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed',
 'componentProcessControl':{'ownerProcesses':9,'fakeGhProcesses':12,'modesPerRound':['success','failure','hang'],'repetitions':3,'real45sTimeoutCases':3,'ownChildrenClosedBeforeCleanup':True,'stdoutStderrNotExposed':True,'signatureOutcomesAreFixtures':True},
 'cliComposition':{'ownerProcesses':18,'fakeGhProcesses':15,'repetitions':3,'modes':['controlled-valid-signature','controlled-invalid-signature','artifact-mutates-during-verification'],'allExpectedExits':True,'fixtureInstallerReportsAndSignatureResults':True,'noActualCryptoOrNetworkOrPublication':True},
 'actualCryptographicAttestationAcceptance':False,'workflowExecution':False,'attestationsIssued':False,'rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
 'candidateSha256':sha('target/release/oyvyo-agent'),'compiledSha256':old['compiledSha256'],'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
 'limitations':['31/55,24open,18/32/13,124scenarios/63criteria,not-attested.11.2 remains open: trusted real producers, actual attestation issue/verification, real diagnostics/rollback/capability acceptance still required.',
 'gh2.91.0 help and primary documentation support the flags; all signature outcomes in process/CLI tests are fake gh fixtures. Real processes/timers do not prove GitHub cryptographic acceptance or report truth.',
 'No workflow was triggered, attestation issued, package built/signed/installed, model downloaded/replaced, account modified, release published or commit made. Only local configuration/code changed.',
 'User confirms Mac-only work, no Windows/Linux machines or authorized real multimodal evaluator yet. Retain those gates pending and continue independent local work; do not replace them with fixtures.',
 'Original intervention counterexamples remain unresolved. Historical evidence bytes preserved, inventory refresh does not renew proof.'],
 'evidenceSha256':{str(p):sha(p)for p in root.rglob('*')if p.is_file()and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
