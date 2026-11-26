from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;c=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text());f=read(r/'frozen-before.json');ap=c/'baseline-audit.json';assert sha(ap)==f['sourceSha256'][str(ap)];a=read(ap);assert read(r/'benchmark-process.json')['exitCode']==0;assert len(read(r/'benchmark.json')['processShutdowns'])==9
note='macos-browser-resource-baseline:10.7/10.8 parciais. Bundle isolado atual com88sujeitos compilados,main/preload/serviços reais;três rodadas por5/15/30abas com perfis clonados,Laya pronto,painel fechado e nenhuma tarefa de agente. Instrumento corrige identidade do asar selecionado,aguarda exit/descendentes antes de remover perfil e inclui CPU nativa com relógios próprios. Nove testes dirigidos;datasetp50/p95/dispersão/RSS/CPU/handles/hardware preservado,36amostras semPIDnão pareado/reset. Zero shutdownforçado;pesos/runtimes/bundlesoriginais inalterados. RSS variável não prova unload/buffers;startup até targetCDP não épaint;sem frio deOS,carga deagente,sessãoprolongada,outrosalvos ou budget de release.33/55,22abertas;20/30/13,124cenários/63origens,not-attested;ver review/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;p.write_text(p.read_text()+'\n\n## Baseline do browser no Mac com Laya residente\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 new=sha(p)
 if new!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,('unexpected drift',p);a['sourceSnapshot'][p]=new;changed.append(p)
newpaths=['src/scripts/browser_benchmark_process.cjs','src/tests/browser_benchmark_process.test.ts',str(c/'macos-browser-resource-baseline-review.md')]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];new=sha(p)
 if new!=anchor['sha256']:
  assert p in f['sourceSha256']and f['sourceSha256'][p]==anchor['sha256'];old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();oi=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];ni=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];assert len(oi)==len(ni);anchor['line']=ni[oi.index(anchor['line'])];anchor['sha256']=new
for e in a['evidenceRegistry'].values():
 for p,h in e['sourceSha256'].items():
  if sha(p)!=h:assert p in changed;e['sourceSha256'][p]=sha(p)
paths=newpaths+['src/scripts/benchmark_browser_runtime.cjs']+[str((r/name).relative_to(Path.cwd()))for name in ['benchmark.json','benchmark.json.progress.json','metrics-summary.json','packaged-modules.json','models-after.json','cleanup-review.json']]
a['evidenceRegistry']['macos-browser-resource-baseline']={'kind':'current-contract-tests-and-native-fixtures','paths':paths,'scope':note,'sourceSha256':{p:sha(p)for p in paths}}
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(note);ap.write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'activeStages':len(a['activePath']),'classificationsUnchanged':a['counts']},indent=2)+'\n');print(len(a['sourceSnapshot']),a['counts'])
