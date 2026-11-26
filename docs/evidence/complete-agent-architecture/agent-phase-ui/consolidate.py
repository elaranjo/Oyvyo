from pathlib import Path
import json,hashlib,datetime,re
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
frozen=read(r/'frozen-before.json');prior=Path(frozen['previousValidation']);old=read(prior)
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
changed=list(frozen['sourceSha256']);code=changed[:5];new=['src/ui/agent_activity.ts','src/tests/agent_activity.test.ts'];contract=str(b/'agent-phase-ui-contract.md')
for p,h in frozen['sourceSha256'].items():assert sha(r/'before'/p)==h,p
Path(contract).write_text('''# Fases de atividade no cabeçalho — 8.3 parcial

O runtime já enviava phase observation/planning/verification/recovery/complete. App não conservava essas fases, e ChatPanel exibia Processando ou Executando com a ação anterior, inclusive durante verificação/recuperação. O novo estado de apresentação reduz apenas fases conhecidas e round inteiro não negativo, execução iniciada, assistência, suspensão e liberação válida da espera. busy=false limpa a atividade; envelopes desconhecidos não a substituem. As fases conhecidas também passam a compor o tipo AssistantPhase e a declaração do bridge.

ChatPanel usa rótulos fechados em inglês/pt-BR. Espera nativa/aba precede aprovação, que precede atividade. Nenhum nome/valor da ação anterior compõe o cabeçalho. complete significa Finalizando a entrega, sem afirmar sucesso; busy=false volta ao estado ocioso e o resultado continua na conversa. Nenhuma fase concede autoridade, libera consentimento ou altera checkpoint, orçamento, fila ou decisões Rust. As fases existentes não ganharam correlação nova neste incremento; o requisito completo de eventos/UI permanece aberto.

Sete testes novos renderizam o componente com React e ambos os idiomas, cobrindo regressão de fase com ação antiga, prioridade da espera/aprovação, assistência/suspensão, complete sem sucesso, descarte de envelopes inválidos e limpeza no idle. Trinta testes focados incluem espera/subscription e seleção de plano anteriores. Typecheck encontrou inicialmente retorno string amplo para a tradução; o retorno foi restringido à união fechada de chaves, sem cast de tradução. Lint dos sete arquivos passou sem mensagens.

O ensaio Electron de desenvolvimento abre UI/bridge reais em perfil próprio e envia envelopes de progresso controlados pelo seu main ao renderer, observando cinco estados e screenshots de verificação/idle. Isso comprova entrega/renderização do canal, não uma tarefa real, inferência, recuperação, autorização ou lifecycle completo. A primeira tentativa observou os estados mas excedeu o prazo de saída por manter o inspector main conectado; o produtor passou a desconectar antes de Browser.close. Falha e produtor inicial foram preservados.

Provas em docs/evidence/complete-agent-architecture/agent-phase-ui/validation.json. A primeira suíte completa encontrou só o inventário de hashes desatualizado; o inventário foi reconciliado preservando âncoras e snapshots anteriores antes da rodada final. Fontes e bundle UI mudaram; a prova do pacote corrente anterior é agora histórica, sem nova inferência/pacote atestado por esta apresentação. Rust e executável permanecem iguais. Sem novos modelos, downloads, cloud, commit ou publicação.

8.3 continua parcial; os critérios restantes de UI, estados terminais e correlação/E2E são preservados. 32/55 tarefas, 23 abertas; 18/32/13 origens, 124 cenários/63 origens; not-attested.
''')
summary='agent-phase-ui:8.3 parcial. Cabeçalho consome fases existentes e distingue observar/planejar/verificar/recuperar/executar/ajuda/aprovação/suspensão em inglês ept-BR; espera precede atividade, idle limpa e complete só finaliza entrega. Sete testes novos de renderização/redução; ensaio Electron usa envelopes fixture sem tarefa/modelo. Fontes/UI alteradas, pacote anterior histórico; sem promoção.32/55,23abertas;18/32/13,124cenários/63origens,not-attested. Ver agent-phase-ui-contract.md e selo próprio.'
for p in changed[5:8]:
 with Path(p).open('a')as f:f.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for row in a['activePath']:
 if row['path']in changed:
  previous=(r/'before'/row['path']).read_text().splitlines();current=Path(row['path']).read_text().splitlines();assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in previous[row['line']-1]
  positions=[i+1 for i,line in enumerate(previous)if row['anchor']in line];ordinal=positions.index(row['line']);newpositions=[i+1 for i,line in enumerate(current)if row['anchor']in line];row['line']=newpositions[ordinal];row['sha256']=sha(row['path'])
for p in changed:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for p in new:a['sourceSnapshot'][p]=sha(p)
for e in a['evidenceRegistry'].values():
 for p in changed:
  if p in e['sourceSha256']:assert sha(r/'before'/p)==e['sourceSha256'][p];e['sourceSha256'][p]=sha(p)
paths=code+new+[contract];a['evidenceRegistry']['agent-phase-ui']={'kind':'closed-ui-phase-labels-and-rendered-fixture-delivery','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
compiled={p:sha(p)for p in old['compiledSha256']};delta={p:{'before':h,'after':compiled[p]}for p,h in old['compiledSha256'].items()if compiled[p]!=h};(r/'compiled-current.json').write_text(json.dumps(compiled,indent=2)+'\n');(r/'compiled-delta.json').write_text(json.dumps({'changed':delta,'nativeBinaryUnchanged':sha('target/release/oyvyo-agent')==old['candidateSha256'],'packageRenewed':False},indent=2)+'\n')
print(json.dumps({'updatedAudit':True,'compiledChanged':list(delta),'progressUnchanged':True}))
