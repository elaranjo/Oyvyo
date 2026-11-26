from pathlib import Path
import json,hashlib,re,datetime,subprocess,runpy
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture')
read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as stream:
  for b in iter(lambda:stream.read(1048576),b''):h.update(b)
 return h.hexdigest()
runpy.run_path(str(r/'analyze.py'))
f=read(r/'frozen-before.json');prev=read(f['previousValidation']);a=read(c/'baseline-audit.json');old=read(r/'before'/c/'baseline-audit.json')
assert a['counts']==old['counts']=={'implemented':20,'partial':30,'unproved':13}
assert [i['assessment']for i in a['items']]==[i['assessment']for i in old['items']]
assert len(a['sourceSnapshot'])==940 and all(sha(p)==h for p,h in a['sourceSnapshot'].items())
rows=lambda s:re.findall(r'^- \[([ x])\] (\d+\.\d+) (.+)$',s,re.M)
tasks=rows((c/'tasks.md').read_text());assert tasks==rows((r/'before'/c/'tasks.md').read_text())
assert len(tasks)==55 and sum(t[0]=='x'for t in tasks)==33
assert '4604 passed (4604)'in(r/'typescript-full.log').read_text()and '233 passed (233)'in(r/'typescript-full.log').read_text()
assert '181 passed (181)'in(r/'tests-after-final.log').read_text()and '13 failed'in(r/'tests-before.log').read_text()
early=(r/'typescript-before-audit-reconciliation.log').read_text()
assert '1 failed | 4603 passed (4604)'in early and 'Source snapshot changed: src/core/browser_task_runtime.ts'in early
for p in ['typecheck-final.log','lint-final.log','diff.log','build.log']:assert not(r/p).read_text().strip(),p
assert 'is valid'in(r/'openspec-strict.log').read_text()
assert read(r/'audit.log')['sourceFiles']==940
assert read(r/'matrix.log')=={'scenarios':124,'sourceTasks':63,'acceptance':'not-attested'}
compiled=read(r/'current-candidate.json')['compiledSha256']
v={
 'schemaVersion':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'gitRevision':subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),'worktreeDirty':True,
 'scope':'2.6/8.2/9.2 partial: transient host inspection of hidden markup,metadata and quoted credentials before raw PDF/HTML exports',
 'previousValidation':f['previousValidation'],'previousValidationSha256':f['previousValidationSha256'],'previousEvidenceImmutable':True,
 'progress':{'completed':33,'total':55,'remaining':22},'completedThisIncrement':[],'sourceClassifications':a['counts'],'acceptance':'not-attested',
 'candidateSha256':compiled['target/release/oyvyo-agent'],'compiledSha256':compiled,'compiledDelta':read(r/'compiled-delta.json'),
 'sourceSha256':{**a['sourceSnapshot'],str(c/'baseline-audit.json'):sha(c/'baseline-audit.json')},'modelDecision':prev['modelDecision'],'planningDecision':prev['planningDecision'],
 'checks':{'typescript':{'passed':4604,'files':233,'fresh':True,'newTests':17},'rust':{'passed':596,'ignored':9,'fresh':False,'productRustSourcesAndBinaryUnchanged':True},'typecheck':'passed','lint':'passed','audit':'passed','matrix':'passed','openSpecStrict':'passed','diff':'passed','native':{'currentElectronProcesses':3,'casesPerProcess':4,'oldPolicyAndObservationInjectionProcess':1,'oldPrintOnlySecretInPdf':1,'oldHiddenSecretsInHtml':3,'currentHiddenSourcesBlockedBeforeCapture':9,'currentPublicPdfAndHtmlControls':3,'currentPublicUrlOnlyControls':12,'actualIsolatedDomPdfHtmlAndTextExtraction':True,'allObservedDescendantsExitedBeforeRootRemoval':True}},
 'limitations':[
 '33/55,22open;20/30/13,124scenarios/63criteria,not-attested. Typed-expectation decision remains pending;no task or original criterion promotion.',
 'Bounded transient markup/meta inspection qualifies the current source only. External resources,CSS/JS,closed roots,arbitrary labels/transforms and post-observation mutation remain open;not a universal raw-artifact privacy certificate.',
 'The reserved packet is deleted before returning sanitized context. Learned values use existing bounded volatile physical-surface redaction;no executable private references or new authority.',
 'Metadata capacity loss blocks observation;missing,truncated or mismatched markup cannot qualify raw exports. URL-only policy remains separate;no actual clipboard mutation or share destination in these probes.',
 'Actual Chromium isolated observation,host sanitization/selection,PDF/HTML capture and pdftotext use public synthetic fixtures. No chat/model/consent/complete dispatcher/OS picker,installed package or cross-platform proof.',
 'Missing-manifest preparation was interrupted/cleaned without accepted result. Three passing pre-quote-compatibility processes are diagnostic only;final three use final compiled hashes. Early full suite had only stale audit failure;final suite ran after reconciliation.',
 'Three of88compiled subjects changed;Rust and85others unchanged. Earlier packaged evidence remains historical. Rust test counts inherited because native product sources and binary did not change.',
 'No model replacement/download,cloud operation,stage/commit/push/publication. Remaining privacy/tool/quality/distribution gates remain open.'
 ]}
v['evidenceSha256']={str(p):sha(p)for p in sorted(r.rglob('*'))if p.is_file()and p!=r/'validation.json'}
(r/'validation.json').write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
assert all(sha(p)==h for p,h in v['sourceSha256'].items())
print(json.dumps({'sealed':True,'freshTs':4604,'sourceFiles':940,'changedCompiledSubjects':3,'currentNativeCases':12,'progress':v['progress']}))
