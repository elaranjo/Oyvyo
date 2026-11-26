from pathlib import Path
import hashlib,json,datetime,difflib,re,bisect
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');a=read(c/'baseline-audit.json');assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')]
note='typed-control-observation: tarefa 5.1 parcial. Fatos DOM tipados com identidade/aquisição, completude, booleanos explícitos e minimização atravessam coletor → SDK → Rust/Host sob capacidade somente de observação. Expectativa tipada ainda sem anúncio/integração ao planejamento e despacho. Corpus compartilhado rejeita arrays posicionais; fixture nativa não equivale a chat/modelo/ação. Ver typed-control-observation-review.md e selo com resultados finais. Inventário atual 91 compilados, limitação dos bytes anteriores de agent_page_content.js explícita. Nenhuma tarefa promovida: 33/55, 21/29/13, 129 cenários/63 origens, not-attested; Qwen0.5B preservado, nenhuma escrita em clipboard.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 if sha(p)!=h:
  assert f['sourceSha256'].get(p, next((x['beforeSha256'] for x in read(r/'incidental-formatting.json') if x['path']==p),None))==h,p
  a['sourceSnapshot'][p]=sha(p);changed.append(p)
newpaths=['src/core/agent_control_facts.ts','src/tests/agent_control_facts.test.ts','src/tests/fixtures/typed_control_facts.v1.json','crates/oyvyo-agent-sidecar/src/control_facts.rs',str(r/'probe_native.cjs'),str(r/'run_native.py'),str(c/'typed-control-observation-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
remaps=[]
for anchor in a['activePath']:
 p=anchor['path'];h=sha(p)
 if h!=anchor['sha256']:
  old_anchor=anchor['anchor'];now=Path(p).read_text().splitlines();ni=[i+1 for i,l in enumerate(now)if old_anchor in l]
  before_path=r/'before'/p
  oi=[i+1 for i,l in enumerate(before_path.read_text().splitlines())if old_anchor in l] if before_path.exists() else []
  if p=='crates/oyvyo-core/src/runtime.rs' and old_anchor=='pub fn validate_recovery_decision':
   anchor['anchor']='pub fn validate_recovery_decision(&self)';line=288
  elif oi and len(oi)==len(ni):line=ni[oi.index(anchor['line'])]
  elif len(ni)==1:line=ni[0]
  else:
   # Formatting can split an anchor; retain its longest unique literal prefix.
   choices=[]
   for length in range(len(old_anchor),12,-1):
    prefix=old_anchor[:length].rstrip()
    hits=[i+1 for i,l in enumerate(now) if prefix in l]
    if len(hits)==1:choices.append((prefix,hits[0]));break
   if not choices:
    joined='\n'.join(now);positions=[i for i,ch in enumerate(joined)if not ch.isspace() and ch!=','];normalized=''.join(joined[i]for i in positions);needle=re.sub(r'[\s,]','',old_anchor);hits=[m.start()for m in re.finditer(re.escape(needle),normalized)]
    assert len(hits)==1 or (oi and len(hits)==len(oi)),(p,old_anchor,ni,hits)
    hit=hits[oi.index(anchor['line'])] if len(hits)>1 else hits[0]
    line=joined.count('\n',0,positions[hit])+1;choices=[(now[line-1].strip(),line)]
   anchor['anchor'],line=choices[0]
  remaps.append({'path':p,'anchor':anchor['anchor'],'beforeAnchor':old_anchor,'before':anchor['line'],'after':line});anchor['line']=line;anchor['sha256']=h
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;e['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in changed if p.startswith(('crates/','src/'))];a['evidenceRegistry']['typed-control-observation']={'kind':'current-contract-tests-and-native-fixtures','scope':note,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}};a['incrementNotes'].append(note);a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'counts':a['counts'],'anchorRemaps':remaps},indent=2)+'\n');print(len(a['sourceSnapshot']))
