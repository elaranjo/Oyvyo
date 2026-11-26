from pathlib import Path
import hashlib,json,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=json.loads((r/'frozen-before.json').read_text());ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=json.loads(ap.read_text())
note='historical-effect-minimization:2.6/9.2 parciais. Evidência anterior é minimizada novamente com valores conhecidos após despacho;perda retira referências de frame/fingerprint e triagem opcional,declara limite sem inferir ausência. Prompts de efeito/conclusão e ambas triagens minimizam histórico aceito atual. Seis falhas de efeito local/fallback/visual e duas de histórico aceito/conclusão reproduzidas;regressão intermediária de referência privada detectada e corrigida com sanitizador que preserva somente registro vivo. Nove casos dirigidos finais passam,sem alterar teste de retomada. Sidecar/modelo/captura/execução são fixtures;nenhuma prova nativa nova,nem reversão de envio anterior ou zeroização. UmJSruntime alterado,87outros/Rustiguais;provas anteriores históricas.33/55,22abertas;20/30/13,not-attested;contrato tipado pendente;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Minimização atual de evidência histórica\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=[str(c/'historical-effect-minimization-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni),(p,anchor['anchor']);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for entry in a['evidenceRegistry'].values():
 for p,h in entry['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;entry['sourceSha256'][p]=sha(p)
paths=newpaths+[p for p in f['sourceSha256']if p.startswith('src/')]+[str((r/p).relative_to(Path.cwd()))for p in ['tests-before.log','tests-before-completion.log','tests-before-reference-preservation.log','tests-targeted-final.log']]
a['evidenceRegistry']['historical-effect-minimization']={'kind':'current-contract-tests','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
