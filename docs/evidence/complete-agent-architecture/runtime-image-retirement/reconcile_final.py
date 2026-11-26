from pathlib import Path
import hashlib,json,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text())
f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';a=read(ap);changes=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:
  assert p in f['sourceSha256'] or p==str(c/'runtime-image-retirement-review.md'),p
  a['sourceSnapshot'][p]=new;changes.append(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256'],p
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
entry=a['evidenceRegistry']['runtime-image-retirement'];p='src/main/chat.ts'
if p not in entry['paths']:entry['paths'].append(p)
entry['sourceSha256'][p]=sha(p)
for key,e in a['evidenceRegistry'].items():
 for p,h in e['sourceSha256'].items():
  new=sha(p)
  if new!=h:
   assert p in changes or key=='runtime-image-retirement',(key,p)
   e['sourceSha256'][p]=new
heading='## Aposentadoria de imagens no runtime e fonte física';note=(c/'tasks.md').read_text().rsplit(heading,1)[1].strip();entry['scope']=note
assert a['incrementNotes'][-1].startswith('runtime-image-retirement:');a['incrementNotes'][-1]=note
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
d=read(r/'audit-reconciliation.json');d['changedSources']=list(dict.fromkeys(d['changedSources']+changes));(r/'audit-reconciliation.json').write_text(json.dumps(d,indent=2)+'\n');print(changes)
