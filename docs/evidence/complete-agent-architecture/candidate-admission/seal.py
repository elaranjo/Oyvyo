from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent;base=Path('openspec/changes/complete-agent-architecture')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=Path('docs/evidence/complete-agent-architecture/main-spec-reconciliation/closure-review.json');old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
for p,h in old['sourceSha256'].items():
 if p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json']:assert sha(p)==h,p
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
assert sha(root/'baseline-audit-before.json')==old['sourceSha256'][str(base/'baseline-audit.json')]
assert sha(root/'release-validation-before.yml')==old['sourceSha256']['.github/workflows/release-validation.yml']
initial=read(root/'cli-current/cli-frozen-before.json')
assert sha(root/'gate-before-metadata-filter.cjs')==initial['src/scripts/agent_candidate_gate.cjs']
assert sha(root/'tests-before-metadata-filter.ts')==initial['src/tests/agent_candidate_gate.test.ts']
assert read(root/'metadata-before.json')['unrelatedJsonExcluded']is False
frozen=read(root/'cli-final/cli-frozen-before.json')
for p,h in frozen.items():assert sha(p)==h,p
rows=read(root/'cli-final/cli-results.json');assert len(rows)==3
for row in rows:
 assert row['removed']and row['fixtureInstallerAndAbsentReports']and row['noSignatureInstallModelOrPublication']and row['frozenInputsUnchanged']and not Path(row['temporaryRoot']).exists()
 assert [x['exitCode']for x in row['calls']]==[0,1,1]
 out=root/'cli-final'/f"cli-{row['round']}"
 a=read(out/'missing-gates.json');b=read(out/'changed-artifact.json')
 assert a['status']=='blocked'and b['status']=='blocked'and not a['publicationAuthorized']and not b['publicationAuthorized']
 assert 'candidate_artifacts_changed'in b['issueCodes']
 assert all(x['name']!='private.json'for x in read(out/'manifest.json')['files'])
workflow=read(root/'workflow-validation.json');assert workflow['yamlParsed']and workflow['manualOnly']and workflow['noPublication']and not workflow['workflowExecuted']and workflow['sbomAndManifestInAllThreeProducers']
log=(root/'typescript-final-2.log').read_text();assert re.search(r'Test Files\s+224 passed',log)and re.search(r'Tests\s+4247 passed',log)
assert '1 failed'in(root/'typescript.log').read_text()and 'Active owner changed'in(root/'audit.log').read_text()
for p in ['typecheck-final-2.log','lint-final-2.log','syntax-final.log','diff-final.log']:assert not(root/p).read_text().strip(),p
assert 'not-attested'in(root/'audit-final-2.log').read_text()and 'is valid'in(root/'openspec-final.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13}
tasks=(base/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==31 and re.search(r'^- \[ \] 11\.2 ',tasks,re.M)
new=['src/scripts/agent_candidate_gate.cjs','src/tests/agent_candidate_gate.test.ts','.github/workflows/release.yml','.github/workflows/release-validation.yml','docs/agent-candidate-admission.md',str(base/'candidate-admission-contract.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'11.2 partial: exact distributable identity and reviewed-report integrity/admission, manual three-target no-publication workflow wiring. Trusted producers and real CI/package/rollback/capability acceptance remain pending.',
 'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':old['progress'],'completedThisIncrement':[],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'checks':{'typescript':{'passed':4247,'files':224,'newCases':46,'fresh':True},'typecheck':'passed','lint':{'scope':'new script and test','errors':0,'warnings':0},'syntax':'passed','workflowYaml':workflow,
 'cliFinal':{'rounds':3,'processes':9,'fixtureInstallerAndAbsentReports':True,'missingGateBlocked':True,'changedArtifactBlocked':True,'unrelatedJsonExcluded':True,'temporaryDataRemoved':True,'noModelPackageSigningOrPublication':True},
 'audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','rust':{'passed':571,'ignored':9,'fresh':False,'identicalSourcesAndBinary':True}},
 'candidateSha256':sha('target/release/oyvyo-agent'),'compiledSha256':old['compiledSha256'],'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},
 'limitations':['11.2 remains open. Structural acceptance of reviewed reports is not independent proof that their declarations are true. Trusted producers, real workflow execution, diagnostic/rollback/capability gates and mandatory acceptance still require implementation and evidence.',
 'No GitHub workflow dispatched, real candidate built/signed/installed, provider/account contacted, model downloaded or publication/commit performed. CLI installer and all positive report inputs are explicitly synthetic.',
 'Source fingerprint at preparation does not prove build origin; CI producer provenance must establish it. Different run IDs do not prove independent real rounds. Signature/performance/install statements require real witnesses/producers.',
 'Metadata staging initially admitted unrelated JSON; negative preserved, filter fixed, unit and final CLI control exclude it. Initial typecheck and audit-owner freshness failures preserved and corrected without weaker checks.',
 'Prior intervention counterexamples remain unresolved.31/55,24open,18/32/13,124scenarios/63criteria,not-attested; no behavioral criterion promotion.'],
 'evidenceSha256':{str(p):sha(p)for p in root.rglob('*')if p.is_file()and p.name!='validation.json'}}
(root/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'sealed':True,'progress':v['progress'],'checks':v['checks']},indent=2))
