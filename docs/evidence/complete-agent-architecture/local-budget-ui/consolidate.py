from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');prior=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256']
for p,h in prior['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
for p,h in f['compiledSha256'].items():assert sha(p)==h,p
reports=[]
for n in range(1,4):
 p=r/f'round-{n}/results.json';d=read(p);assert d['passed']and d['mainExit']=={'code':0,'signal':None}and d['temporaryRootRemoved']and not Path(d['temporaryRoot']).exists()and not d['ownProcessesRemaining']and not d.get('forcedCleanup')
 assert d['frozenInputsUnchanged']and d['originalWeightsUnchanged']and d['apfsNativePrivateClones']and not d['syntheticModelOrTaskDecisions']
 for file,h in d['frozenSha256'].items():assert sha(file)==h,file
 assert d['probe']['localChats']>0 and d['probe']['requestCounts']['agent_next_action']>0 and not d['probe']['blockedPageNetworkRequests']
 assert d['after']['payload']['state']['disposition']=='suspended'and d['after']['payload']['state']['last_delivery']!='complete'
 assert any(e['decision']=='retain_objective'for e in d['probe']['guidance'])and not any(e['type']=='waitingForHelp'for e in d['probe']['events'])
 assert d['ui']['inputEnabled']and not d['ui']['hasStop']and not d['ui']['falseGoal']and any(e['outcome']=='suspended'for e in d['ui']['outcomes'])and not any(e['outcome']=='completed'for e in d['ui']['outcomes'])
 assert not d['page']['receiptIssued']and d['page']['stage']==0 and not d['pageEvents']
 before=d['beforeGuidance']['payload']['state'];after=d['after']['payload']['state'];assert d['beforeGuidance']['taskId']==d['after']['taskId']and before['objective']==after['objective']and before['objective_revision']==after['objective_revision']
 assert after['budget']['action_used']==after['budget']['action_limit']==1
 assert all(after['budget'][k]>=before['budget'][k]for k in ['action_used','planning_used'])
 reports.append({'round':n,'report':str(p),'sha256':sha(p),'taskId':d['after']['taskId'],'qwenHostChatCalls':d['probe']['localChats'],'nativePlanningRequests':d['probe']['requestCounts']['agent_next_action'],'budgetBefore':before['budget'],'budgetAfter':after['budget'],'zeroPhysicalPageEffects':True})
assert len({x['taskId']for x in reports})==3
matrix=read(b/'acceptance-matrix.json');corpus=read(r/'corpus.json');mapping=[]
for scenario_id in corpus['scenarioIds']:
 scenario=next(x for x in matrix['scenarios']if x['id']==scenario_id)
 assert 'local-real'in scenario['configurations']and scenario['minimumIndependentRealRuns']==3
 mapping.append({'scenarioId':scenario_id,'scenario':scenario['scenario'],'groundTruth':scenario['groundTruth'],'configuration':'local-real','scope':'configured budget1;Qwen0.5B/main/UI/SQLite real;guidance retains task/objective/counters;zero physical page effects;no receipt delivery claim','frozenScenarioSpecSha256':scenario['specSha256'],'corpusSha256':sha(r/'corpus.json'),'runnerSha256':sha('src/scripts/evaluate_local_budget_ui.cjs'),'rounds':reports,'verdict':'passed-for-this-frozen-configuration','remainingConfigurations':['full contract/browser regression matrix remains governed separately'],'acceptance':'not-attested'})
(r/'execution-results.json').write_text(json.dumps({'schemaVersion':1,'matrixSha256':sha(b/'acceptance-matrix.json'),'entries':mapping,'frozenMatrixUnchanged':True,'acceptance':'not-attested'},ensure_ascii=False,indent=2)+'\n')
contract=b/'local-budget-ui-contract.md';contract.write_text('''# Suspensão e orientação com Qwen real na interface — 8.3/9.3/9.4 parciais

Três processos independentes do bootstrap main, renderer/preload, chat, Chromium, SDK/Rust, SQLite, Qwen2.5-0.5B e Laya instalados. Entrada sendChat pelo preload normal. O wrapper do harness configura maxSteps/globalActionBudget=1 antes de delegar ao runBrowserTask sem modificar decisões, retornos, triagem, modelo ou permissões. Página pública loopback exige quatro etapas para publicar um recibo. Corpus e oracle congelados antes das execuções, associados aos cenários agent-loop-runtime:44/45. Egress HTTP(S) da sessão de teste é restrito à origem própria; nenhum pedido da página tentou sair dela.

Em cada rodada, a orientação “se vira” entra após haver consumo durável de planejamento. O runtime reconcilia a orientação como retain_objective, preservando o mesmo taskId, objetivo/revisão e contadores monotônicos. O contador nativo de ações atinge1/1 por proposta selecionada e descartada durante a orientação; não houve clique físico nem avanço da página, que permaneceu stage0/recibo indisponível. Portanto a prova é suspensão real por orçamento com inferência real e orientação concorrente, não execução bem-sucedida da tarefa de quatro etapas ou qualidade semântica geral.

UI renderizada mostra Task suspended e texto de continuação explícita, sem Task completed/All goals achieved; Stop desaparece e textarea fica disponível. Checkpoint normal conserva suspended, entrega diferente de complete e orçamento acumulado. Capturas do renderer confirmam mensagem/entrada/badge. A captura não inclui os pixels do WebContentsView nativo; o estado da página é conferido separadamente pelo Chromium e pelos eventos do servidor. Não é input CUA/manual nem prova de reinício/pacote.

Pesos aprovados são conferidos por SHA-256 e clonados com clonefile nativo APFS para inodes privados de cada perfil, sem copiar gigabytes adicionais ou alterar os originais. A primeira preparação usava COPYFILE_FICLONE do Node, que recorreu a cópia e esgotou o disco; encerrou antes do boot e seu diretório próprio foi removido. O primeiro boot seguinte tinha settings inválidos por falta de ollamaUrl, permaneceu no provider default e foi reprovado/encerrado sem executar o cenário. Fonte/log dessas tentativas preservados. Os três processos finais usam o mesmo runner/corpus/candidato, encerram0, não deixam processos próprios, removem os perfis e conservam hashes de fontes/compilados/pesos originais.

execution-results.json registra somente essa configuração local-real de44/45, sem reescrever a matriz congelada124/63 ou aprovar seus demais cenários/configurações. Não fecha toda8.3/9.3/9.4: ainda há estados/transições e E2E obrigatórios, qualidade real geral, visual capaz e gates de distribuição.32/55,23 abertas;18 implementados/32 parciais/13 sem prova;not-attested. Código compilado de produto e Rust/binário inalterados;4440TS/586Rust/9ignorados herdados do predecessor exato, verificações pertinentes do novo runner/auditoria próprias. Sem modelo alternativo, download, cloud, assinatura, commit ou publicação.
''')
summary='local-budget-ui:8.3/9.3/9.4 parciais. Três processos main/chat/preload/Chromium/SQLite/Qwen0.5B/Laya reais confirmam cenários44/45 na configuração budget1: orientação retain_objective,mesma tarefa/revisão/contadores,suspensão1/1,checkpoint preservado,input livre/Stop ausente/nenhum sucesso falso. Zero cliques/recibo indisponível;contador consumido por proposta descartada. Egress local,pesos APFS privados,há falhas de preparação preservadas. execution-results.json não reescreve matriz congelada nem aprova outros estados/configurações. Produto compilado inalterado;32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 with(b/name).open('a')as out:out.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for item in a['items']:
 if item['source'] in ['unify-agent-verification-and-recovery:8.3','agent-proactive-task-completion:5.4']:
  item['proofScope']+=' Additional local-budget-ui: three independent real Qwen/main/chat/UI/SQLite rounds cover frozen budget1/orientation44/45 only; no physical action/delivery or full state matrix acceptance.'
  item['missingProof']=['Suspensão/orientação44/45 agora têm três rodadas locais reais no orçamento configurado; falta a matriz integral dos demais estados/transições UI e critérios associados de9.']
  if 'local-budget-ui'not in item['evidenceRefs']:item['evidenceRefs'].append('local-budget-ui')
paths=['src/scripts/evaluate_local_budget_ui.cjs',str(contract)]
a['sourceSnapshot'][paths[0]]=sha(paths[0]);a['evidenceRegistry']['local-budget-ui']={'kind':'real-qwen-main-ui-budget-and-guidance-configured-scenarios','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({'rounds':3,'scenarios':['agent-loop-runtime:44','agent-loop-runtime:45'],'compiledProductUnchanged':True,'progressUnchanged':True}))
