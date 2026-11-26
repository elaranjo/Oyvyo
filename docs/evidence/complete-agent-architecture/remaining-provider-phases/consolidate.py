from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();read=lambda p:json.loads(Path(p).read_text())
f=read(r/'frozen-before.json');old=read(f['previousValidation']);changed=list(f['sourceSha256']);contract=b/'remaining-provider-phases-contract.md'
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
contract.write_text('''# Fases dos demais provedores do host — 8.3/7.1/9.2 parciais

Todos os pontos de planWithProvider no runtime passam pelo mesmo emissor de escalonamento: efeito/conclusão já protegidos, macroplanejamento inicial, impacto histórico de recuperação e avaliação terminal. A fase indica tentativa admitida pelo host, não recepção do transporte ou julgamento aceito. Sem campos novos, conteúdo de provider, prompts ou imagens no evento.

A guarda é verificada antes e depois do callback de escalation, depois de settlement e depois do callback de restauração. Avaliações correntes mantêm sua guarda original; os outros caminhos capturam revisão, geração e sequência. Macroplanejamento e impacto histórico também exigem aba/perfil atuais e ausência de atividade humana nova/hold; recuperação mantém sua concessão e proteção de dados. Resposta obsoleta não atualiza estratégia nem aceita efeito. O macroplano restaura planning; impacto histórico restaura recovery; efeito/conclusão terminal restauram verification somente em contexto válido. No caminho terminal a janela pode já estar destruída: a guarda usa a identidade capturada e o sinal da proteção do recibo, sem tentar ler uma página após seu fechamento.

O SDK controla timeout/cancelamento e settlement da consulta externa histórica. Foi removido o Promise.race externo dessa chamada para que não se abandone sua espera primeiro. O conjunto de chamadas de recuperação continua retendo o owner até a promessa real se aposentar. Cancelamento/invalidação não permite phase restoration tardia ou commit do efeito obsoleto. Não se alteram prompts, decisões Rust, orçamentos, consentimento ou política de habilitação física.

Treze novos casos entram pelo runBrowserTask: quatro de macroplanejamento (cancelamento/atividade/aba antes do despacho e resposta aposentada no callback de restauração), quatro de recuperação histórica (cancelamento/destino/atividade antes do despacho e revogação com provider em voo, sem liberar owner antes do settlement), cinco de reconciliação terminal (ordem das duas avaliações e efeito/meta × cancelamento/proteção no callback, sem chamada indevida nem finalização). A fixture terminal produz um recibo físico simulado, não fecha janela real nem habilita o serviço do main. A primeira tabela de macroplanejamento repetia a intervenção em consultas posteriores; worker esgotou heap. A execução seguinte foi interrompida; logs e fonte da fixture preservados. Corrigida para intervenção única com conteúdo atual. Uma expectativa de ordem terminal inicialmente omitia a fase de verificação inicial da tarefa; passou a exigir a sequência completa, sem retirar a verificação.

A prova deste incremento é determinística de contrato/runtime. Não renova o ensaio CUA anterior, o pacote instalado, qualidade do Qwen0.5B ou provedor real. Rust/binário e catálogo/traduções/UI permanecem os mesmos. Checkboxes permanecem 32/55,23 abertas;18 implementados/32 parciais/13 sem prova;124 cenários/63 origens;not-attested. O fechamento físico terminal permanece desabilitado no main. Ver validation.json em docs/evidence/complete-agent-architecture/remaining-provider-phases após os checks finais.
''')
summary='remaining-provider-phases:8.3/7.1/9.2 parciais. Macroplano, impacto histórico e reconciliação terminal publicam escalation com guarda antes/depois do callback e do settlement/restauração. Contexto capturado impede despacho/resposta obsoletos; histórico aguarda a promessa real do SDK.13 casos novos no runtime,recibos/provedores fixture;fechamento físico permanece desabilitado. Sem renovação de CUA/pacote/modelo.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 with(b/name).open('a')as out:out.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for row in a['activePath']:
 if row['path']in changed:
  previous=(r/'before'/row['path']).read_text().splitlines();current=Path(row['path']).read_text().splitlines();assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in previous[row['line']-1]
  ordinal=[i+1 for i,line in enumerate(previous)if row['anchor']in line].index(row['line']);row['line']=[i+1 for i,line in enumerate(current)if row['anchor']in line][ordinal];row['sha256']=sha(row['path'])
for p in changed:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for e in a['evidenceRegistry'].values():
 for p in changed:
  if p in e['sourceSha256']:assert sha(r/'before'/p)==e['sourceSha256'][p];e['sourceSha256'][p]=sha(p)
paths=changed[:2]+[str(contract)];a['evidenceRegistry']['remaining-provider-phases']={'kind':'guarded-host-external-phase-runtime-tests','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
compiled={p:sha(p)for p in old['compiledSha256']};delta={p:{'before':h,'after':compiled[p]}for p,h in old['compiledSha256'].items()if compiled[p]!=h}
for p in delta:assert sha(r/'before'/p)==delta[p]['before'],p
(r/'compiled-current.json').write_text(json.dumps(compiled,indent=2)+'\n');(r/'compiled-delta.json').write_text(json.dumps({'changed':delta,'added':[],'nativeBinaryUnchanged':sha('target/release/oyvyo-agent')==old['candidateSha256'],'packageRenewed':False},indent=2)+'\n')
print(json.dumps({'updatedAudit':True,'compiledChanged':list(delta),'compiledSubjects':len(compiled)}))
