from pathlib import Path
import json,hashlib,copy,datetime,shutil
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');p=c/'acceptance-matrix.json';sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=json.loads((r/'frozen-before.json').read_text());dest=r/'before'/p;dest.parent.mkdir(parents=True,exist_ok=True);assert not dest.exists();shutil.copy2(p,dest);f['sourceSha256'][str(p)]=sha(p);(r/'frozen-before.json').write_text(json.dumps(f,indent=2)+'\n');m=json.loads(p.read_text());assert len(m['scenarios'])==124;norm={}
for spec in (c/'specs').glob('*/spec.md'):
 req=None;item=None
 for line in spec.read_text().splitlines():
  if line.startswith('### Requirement: '):req=line[17:]
  if line.startswith('#### Scenario: '):
   item={'capability':spec.parent.name,'requirement':req,'scenario':line[15:],'specSha256':sha(spec)};norm[(item['capability'],req,item['scenario'])]=item
  if line.startswith('- **WHEN** '):item['trigger']=line[11:]
  if line.startswith('- **THEN** '):item['groundTruth']=line[11:]
existing=set();old_tuples=[]
for row in m['scenarios']:
 key=(row['capability'],row['requirement'],row['scenario']);existing.add(key);old_tuples.append([row['id'],row['requirement'],row['scenario'],row['groundTruth']]);n=norm[key];assert row['groundTruth']==n['groundTruth']and row['trigger']==n['trigger'];row['specSha256']=n['specSha256']
sources=['unify-agent-verification-and-recovery:4.4','unify-agent-verification-and-recovery:8.1','unify-agent-verification-and-recovery:8.2'];added=[]
for key,n in norm.items():
 if key in existing:continue
 cap=n['capability'];index=max([int(row['id'].split(':')[1])for row in m['scenarios']if row['capability']==cap]+[0])+1;row=copy.deepcopy(m['scenarios'][0]);row.update(n);row.update(id=f'{cap}:{index:02d}',fixture=f'acceptance/{cap}-{index:02d}',taskRefs=['1.2','5.1','5.2','7.4','9.2','9.3','9.4'],sourceTaskRefs=sources,configurations=['contract','browser-integration','local-real'],status='not-run',evidence=[],fixtureStatus='planned-not-implemented');m['scenarios'].append(row);added.append(row['id'])
assert len(added)==5
for source in m['sourceCoverage']:
 if source['source']in sources:source['scenarioRefs']+=added
compact=lambda x:json.dumps(x,ensure_ascii=False,separators=(',',':')).encode();initialsha=hashlib.sha256(compact(old_tuples)).hexdigest();assert initialsha==m['freeze']['groundTruthSha256'];m['freeze'].update(date=datetime.date.today().isoformat(),meaning='Original124groundtruths unchanged;five typed-expectation scenarios added after explicit user approval,before implementation/integration acceptance. All normative scenarios remain not-run.',previousGroundTruthSha256=initialsha,preservedOriginalScenarioCount=124,groundTruthSha256=hashlib.sha256(compact([[row['id'],row['requirement'],row['scenario'],row['groundTruth']]for row in m['scenarios']])).hexdigest());p.write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n');(r/'matrix-extension.json').write_text(json.dumps({'preservedOriginalScenarios':124,'newScenarioIds':added,'total':129,'originalGroundTruthSha256':initialsha,'newGroundTruthSha256':m['freeze']['groundTruthSha256'],'sourceCriteriaUnchanged':63,'newAcceptanceGranted':False},indent=2)+'\n')
p=c/'proposal.md';s=p.read_text().replace('**124 cenários**','**129 cenários (124 anteriores preservados e cinco do contrato tipado aprovado)**',1);p.write_text(s)
p=c/'design.md';s=p.read_text().replace('nove deltas e124 cenários congelados','nove deltas e129 cenários (124 originais preservados e cinco novos aprovados para expectativa tipada)',1).replace('9.1 congela124 cenários/63 origens','9.1 preserva124 cenários/63 origens; adoção tipada adiciona cinco cenários sem aceite',1);p.write_text(s)
print(json.dumps({'scenarios':len(m['scenarios']),'added':added}))
