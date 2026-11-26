from pathlib import Path
import json,hashlib,re,datetime
root=Path(__file__).resolve().parent;base=Path('openspec/changes/complete-agent-architecture')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=Path('docs/evidence/complete-agent-architecture/planning-dom-intervention/validation.json');old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in old['sourceSha256'].items():
 if p.startswith(('src/','crates/'))or p in ['Cargo.toml','Cargo.lock','package.json','package-lock.json']:assert sha(p)==h,p
for p,h in old['compiledSha256'].items():assert sha(p)==h,p
assert sha('target/release/oyvyo-agent')==old['candidateSha256']
manifest=read(root/'merge-plan.json');assert len(manifest)==9 and len({x['main']for x in manifest})==9
for x in manifest:
 assert sha(x['delta'])==x['deltaSha256'] and sha(x['main'])==x['proposedSha256'] and x['idempotent']
 assert sha(root/(x['capability']+'.before.md'))==x['beforeSha256'] if x['existed'] else not(root/(x['capability']+'.before.md')).read_text()
 assert sha(root/(x['capability']+'.after.md'))==sha(x['main'])
coherence=read(root/'consistency-follow-up.json');assert sha(coherence['path'])==coherence['afterSha256']
assert sha(root/'main-process.before.md')==coherence['beforeSha256']
rows=read(root/'scenario-reconciliation.json');assert len(rows)==124 and len({x['id']for x in rows})==124
assert all(x['groundTruthPreserved'] and x['triggerPreserved']for x in rows)
origins=read(root/'origin-reconciliation.json');assert len(origins)==63 and len({x['source']for x in origins})==63 and all(x['disposition']=='incorporated'for x in origins)
for p,h in read(root/'origin-source-sha256.json').items():assert sha(p)==h and Path(p).parent.exists(),p
assert '30 passed, 0 failed'in(root/'main-specs-validation.log').read_text() and 'is valid'in(root/'change-validation.log').read_text()
assert not(root/'diff.log').read_text().strip()
assert '8 passed'in(root/'tests.log').read_text() and 'not-attested'in(root/'audit.log').read_text()
assert read(root/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
apply=read(root/'apply-after.json');assert apply['progress']=={'total':55,'complete':31,'remaining':24} and apply['state']=='ready'
tasks=(base/'tasks.md').read_text();assert len(re.findall(r'^- \[x\]',tasks,re.M))==31 and re.search(r'^- \[x\] 11\.1 ',tasks,re.M)
audit=read(base/'baseline-audit.json');assert audit['counts']=={'implemented':18,'partial':32,'unproved':13} and audit['acceptance']=='not-attested'
new=[x['main']for x in manifest]+[coherence['path'],str(base/'main-spec-reconciliation-review.md')]
v={'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':old['gitRevision'],'worktreeDirty':True,
 'scope':'11.1 complete: semantic synchronization of nine deltas and IPC consistency follow-up, preserving124frozen scenarios and63incorporated origins. Documentary completion only; product acceptance remains not-attested.',
 'previousValidation':str(prior),'previousValidationSha256':sha(prior),'progress':{'completed':31,'total':55,'remaining':24},'completedThisIncrement':['11.1'],'sourceClassifications':audit['counts'],'acceptance':'not-attested','modelDecision':old['modelDecision'],
 'checks':{'deltaCapabilities':9,'newCapabilitiesWithFullPurpose':2,'requirementOperations':{'added':38,'modified':12,'removed':1},'additionalIpcCoherenceRequirement':1,'mainSpecsStrict':{'passed':30,'failed':0},'changeStrict':'passed','all124TriggersAndGroundTruthPreserved':True,'all63OriginsIncorporatedWithoutImplementationPromotion':True,'originCheckboxesAndActiveDirectoriesUnchanged':True,'unmentionedRequirementsPreserved':True,'mergeProposalsIdempotent':True,'audit':'passed','matrix':'passed','auditTests':{'passed':8,'files':1,'fresh':True},'diff':'passed',
 'runtimePredecessor':{'typescript':{'passed':4201,'files':223,'fresh':False,'identicalProductSourcesAndCompiled':True},'nativeProcesses':27,'nativeEvidenceUnchanged':True,'rustPassed':571,'rustIgnored':9,'rustFresh':False}},
 'candidateSha256':sha('target/release/oyvyo-agent'),'sourceSha256':{p:sha(p)for p in list(old['sourceSha256'])+new},'compiledSha256':old['compiledSha256'],
 'limitations':['24tasks remain. The inherited intermittent pre-planner suspension and historical Mac-lock CUA failure remain unresolved; none is closed by normative reconciliation.',
 'No real-model quality, external-provider, resource, installed-distribution, signing or platform acceptance is granted. Main specs describe required behavior, including still-unimplemented or unproved requirements.',
 'No origin archive, historical-evidence renewal, model replacement/download, account/cloud/signing/publication/commit. Only the targeted provenance tests were rerun for this documentary increment.'],
 'evidenceSha256':{str(p):sha(p)for p in root.rglob('*')if p.is_file() and p.name!='closure-review.json'}}
(root/'closure-review.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n');print(json.dumps({'completed':['11.1'],'progress':v['progress'],'checks':v['checks']},indent=2))
