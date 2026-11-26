from pathlib import Path
import json,hashlib,datetime,shutil
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
read=lambda p:json.loads(Path(p).read_text())
prior=r.parent/'assessment-invalidation-reasons/validation.json';old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in read(r/'frozen-before.json')['sha256'].items():assert sha(p)==h,p
trials=[]
for mode in ['cua-intervention','cua-held-key','cua-held-mouse']:
 v=read(r/mode/'results.json');u=read(r/mode/'cua-ui-receipt.json')
 for k in ['passed','cleanShutdown','frozenInputsUnchanged','sameTaskAutomaticResume','budgetNeverReset','durableRendererDelivery','userResolvedGoalWithoutAgentAction']:assert v[k],(mode,k)
 assert v['physicalEffects']==1 and v['presses']==['open']and v['effectControls']==['open']and not v['modelInference']and not v['packagedApp']and not v['manualOsUser']
 assert u['stopRemoved']and u['instructionRestored']and u['pageReceiptObserved']=='PUBLIC_ACTIVITY_RECEIPT'
 assert not Path(v['temporaryRoot']).exists()
 for p,h in v['frozenSha256'].items():assert sha(p)==h,p
 if mode!='cua-intervention':
  obs=read(r/mode/'cua-hold-observed.json');assert obs['heldAtLeastMs']>=1250 and obs['activity']['isInteracting']
  assert v['heldDurationMs']>=1200 and v['noPlanningDuringHeldInput']and not v['planningBeforeReleasedQuiet']
 trials.append({'mode':mode,'exitCode':0,'passed':True,'cleanShutdown':True,'heldDurationMs':v.get('heldDurationMs'),'plannerRequests':v['plannerRequests'],'plannerStreamDurationsMs':[s['closedAt']-s['requestedAt']for s in v['plannerStreams']if s['closedAt']]})
failed=read(r/'timed-out-before-input/cua-held-mouse/results.json');assert not failed['passed']and 'Observation timed out'in failed['failure']and failed['physicalEffects']==0
contract=b/'native-intervention-unlocked-review.md'
contract.write_text('''# Intervenção nativa com Mac desbloqueado — prova parcial de 7.1/8.3/9.3

Após confirmação do usuário, três processos independentes do Electron de desenvolvimento receberam input nativo via CUA: intervenção por tecla, tecla mantida e botão do mouse mantido. A UI de cada processo exibiu PUBLIC_ACTIVITY_RECEIPT e a resposta final, removeu Stop e restaurou o campo de instrução. O checkpoint confirmou a mesma tarefa, orçamento sem reset, geração nova e nenhuma ação do agente; um efeito foi produzido pelo clique CUA.

Tecla mantida: 2453 ms; mouse mantido: 2627 ms. O observador somente de leitura capturou isInteracting durante ambos; nenhum novo planejamento ocorreu durante o hold ou antes dos 800 ms de quietude após soltar. Cada processo terminou com código zero, shutdown limpo e remoção do perfil isolado. Fontes, produtor, 81 artefatos compilados e sidecar permanecem nos hashes congelados antes dos ensaios.

Uma tentativa anterior do mouse expirou aguardando input por 300 s e foi preservada em timed-out-before-input; a UI já mostrava suspensão quando observada, sem recibo. Nenhum input foi enviado nessa tentativa. O caso foi repetido em processo novo com os mesmos bytes. A série de tecla bem-sucedida também contém um stream de planejamento de cerca de 85 s antes da intervenção; isso não identifica a causa do contraexemplo histórico de bloqueio/desbloqueio do Mac.

São inputs CUA automatizados no SO real, não operação manual do usuário. Planejador, julgamentos, consentimento e flags de foco/oclusão usam fixtures; não há inferência Qwen, avaliação multimodal real, pacote instalado, assinatura ou teste de ciclo de lock/unlock. Três modos com uma execução aprovada cada não equivalem a três rodadas por cenário de toda a matriz. A prova anterior de pacote contém 80 artefatos e não é renovada para os 81 atuais.

Evidência: docs/evidence/complete-agent-architecture/native-intervention-unlocked/validation.json, results.json e cua-ui-receipt.json de cada modo; holds em cua-hold-observed.json e hold-verified.json. O selo anterior assessment-invalidation-reasons mantém a observação histórica do Mac bloqueado; este incremento resolve apenas sua pendência de input para esses três casos.

Nenhuma tarefa promovida: 32/55 completas, 23 abertas; origens 18 implementadas / 32 parciais / 13 não comprovadas; 124 cenários / 63 origens; not-attested. 7.1, 8.3 e 9.3 continuam parciais, com os critérios completos preservados.
''')
summary='native-intervention-unlocked:7.1/8.3/9.3 parciais. Três processos Electron/React/Chromium/SDK/Rust com input CUA real exibiram recibo e resposta, retomaram mesma tarefa sem reset de orçamento nem ação do agente. Holds tecla2453ms/mouse2627ms respeitam quietude; perfis removidos e shutdown limpo. Uma tentativa de mouse expirou antes de input e foi preservada; repetição passou. Julgamentos/consentimento/foco são fixtures; sem modelo/pacote/ciclo lock-unlock ou causa histórica comprovada. Pendência de input do selo anterior resolvida só para esses casos.32/55,23abertas;18/32/13,124cenários/63origens,not-attested. Ver native-intervention-unlocked-review.md e selo próprio.'
changed=[str(b/f)for f in ['tasks.md','implementation-evidence.md','traceability.md','baseline-audit.json']]
for p in changed:
 dest=r/'before'/p;dest.parent.mkdir(parents=True,exist_ok=True);assert not dest.exists();shutil.copy2(p,dest)
for p in changed[:3]:
 with Path(p).open('a')as f:f.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
paths=[str(contract),'src/scripts/smoke_human_activity_main.cjs',str(r/'observe_hold.cjs')]+[str(r/m/f)for m in ['cua-intervention','cua-held-key','cua-held-mouse']for f in ['results.json','cua-ui-receipt.json']]+[str(r/'timed-out-before-input/cua-held-mouse/results.json')]
a['evidenceRegistry']['native-intervention-unlocked']={'kind':'native-cua-development-ui-fixture-judgments','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
(r/'trial-review.json').write_text(json.dumps({'trials':trials,'preservedFailure':True,'progressUnchanged':True,'acceptance':'not-attested'},indent=2)+'\n')
print(json.dumps({'consolidated':True,'trials':trials},indent=2))
