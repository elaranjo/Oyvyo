from pathlib import Path
import json,hashlib,datetime,shutil,difflib
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');n=r.parent/'native-intervention-current-candidate'
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text())
f=read(r/'frozen-before.json');a=read(c/'baseline-audit.json');assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')]
assert len(f['compiledSha256'])==89 and all(sha(p)==h for p,h in f['compiledSha256'].items())
for mode in ['cua-intervention','cua-held-key','cua-held-mouse']:
 v=read(n/mode/'results.json');u=read(n/mode/'cua-ui-receipt.json')
 for k in ['passed','cleanShutdown','frozenInputsUnchanged','sameTaskAutomaticResume','budgetNeverReset','durableRendererDelivery','userResolvedGoalWithoutAgentAction']:assert v[k],(mode,k)
 assert v['physicalEffects']==1 and v['presses']==['open']and not v['modelInference']and not v['manualOsUser']and not Path(v['temporaryRoot']).exists()
 assert u['stopRemoved']and u['instructionRestored']
 assert all(sha(p)==h for p,h in v['frozenSha256'].items())
 if mode!='cua-intervention':
  o=read(n/mode/'cua-hold-observed.json');assert o['heldAtLeastMs']>=1250 and o['activity']['isInteracting'];assert v['heldDurationMs']>=1200 and v['noPlanningDuringHeldInput']and not v['planningBeforeReleasedQuiet']
notes={
'candidate-evidence-assembly':'candidate-evidence-assembly:11.2 parcial. Coletor valida manifesto e7relatórios previamente atestados,8sujeitos sob política fixa,referências transitivas,candidato/fonte/matriz/plataforma/testemunhos;rechecagem após await/cópia,saída exclusiva,bundle por último. Modo manual nativo fornece artefato exigido pelo consumidor após atestar bundle.44testes novos/116direcionados;2falhas anteriores em lote preservadas.3processos CLI com GH/instaladores/relatórios sintéticos e PATH isolado;sem assinatura,aceite ou CI real. Faltam produtores dos7gates e recursos nativos.33/55,22abertas;21/29/13,not-attested;ver review/selo.',
'native-intervention-current-candidate':'native-intervention-current-candidate:7.1/8.3/9.3 parciais.3processos atuais com inputCUA tecla/tecla mantida/mouse mantido,mesma tarefa e orçamento,zero ação do agente,um efeito CUA,entrega visível e shutdown/perfis limpos.Observador leituraregistra holds e quietude;89compilados iguais. Erro CUA noWindowsAvailable recuperado no mesmo processo;sem atribuir lock/falha de produto. Planner/julgamentos/consentimento/foco fixtures;sem modelo/pacote/assinatura ou causa histórica.33/55,22abertas;21/29/13,not-attested;ver review/selo.'}
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name
 for note in notes.values():
  if note not in p.read_text():
   with p.open('a')as stream:stream.write('\n\n'+note+'\n')
changed=[]
for p,h in a['sourceSnapshot'].items():
 if sha(p)!=h:
  assert p in f['sourceSha256']and h==f['sourceSha256'][p],p
  a['sourceSnapshot'][p]=sha(p);changed.append(p)
newpaths=['src/scripts/candidate_evidence_bundle.cjs','src/tests/candidate_evidence_bundle.test.ts',str(r/'probe_cli.cjs'),*[str(c/(key+'-review.md'))for key in notes]]
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
for anchor in a['activePath']:
 p=anchor['path'];h=sha(p)
 if h!=anchor['sha256']:
  if p=='src/scripts/candidate_provenance.cjs'and anchor['anchor']=='async function verifyProvenance':
   anchor['anchor']='function verifyProvenance(';anchor['line']=next(i+1 for i,l in enumerate(Path(p).read_text().splitlines())if anchor['anchor']in l);anchor['sha256']=h;continue
  old=(r/'before'/p).read_text().splitlines();now=Path(p).read_text().splitlines();idx=anchor['line']-1
  blocks=difflib.SequenceMatcher(a=old,b=now,autojunk=False).get_matching_blocks();block=next((b for b in blocks if b.a<=idx<b.a+b.size),None);matches=[i+1 for i,l in enumerate(now)if anchor['anchor']in l];oldmatches=[i+1 for i,l in enumerate(old)if anchor['anchor']in l];assert block or len(matches)==len(oldmatches),(p,anchor['anchor'],idx);anchor['line']=(block.b+idx-block.a+1)if block else matches[oldmatches.index(idx+1)];assert anchor['anchor']in now[anchor['line']-1];anchor['sha256']=h
for entry in a['evidenceRegistry'].values():
 for p,h in entry['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;entry['sourceSha256'][p]=sha(p)
for key,note in notes.items():
 if key=='candidate-evidence-assembly':paths=newpaths[:3]+[str(c/(key+'-review.md'))]+[p for p in f['sourceSha256']if p.startswith(('src/','.github/'))]+[str(r/'cli-processes.json'),str(r/'test-cases.json')]
 else:paths=[str(c/(key+'-review.md')),'src/scripts/smoke_human_activity_main.cjs',str(r.parent/'native-intervention-unlocked/observe_hold.cjs')]+[str(n/m/file)for m in ['cua-intervention','cua-held-key','cua-held-mouse']for file in ['results.json','cua-ui-receipt.json']]
 a['evidenceRegistry'][key]={'kind':'current-contract-tests-and-native-fixtures','scope':note,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
 a['incrementNotes'].append(note)
a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');(r/'audit-reconciliation.json').write_text(json.dumps({'changedSources':changed,'newSources':newpaths,'sourceFiles':len(a['sourceSnapshot']),'counts':a['counts'],'completedThisIncrement':[]},indent=2)+'\n');print(len(a['sourceSnapshot']))
