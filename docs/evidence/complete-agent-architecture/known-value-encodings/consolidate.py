from pathlib import Path
import json,hashlib,datetime
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
f=read(r/'frozen-before.json');old=read(f['previousValidation']);assert sha(f['previousValidation'])==f['previousValidationSha256'];changed=list(f['sourceSha256']);contract=b/'known-value-encodings-contract.md'
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in f['sourceSha256'].items():assert sha(r/'before'/p)==h,p
contract.write_text('''# Representações reversíveis de valores privados conhecidos — 2.6/9.2 parciais

Foi reproduzido um caminho de exfiltração no componente host: campo apiToken type=text era reconhecido e seu valor bruto redigido, mas Base64/Base64URL/hex do mesmo valor continuavam no texto/URL e passavam por publicDestinationAllowed/resolveCommand. Com o redator compilado anterior selecionado explicitamente, seis representações chegaram ao receiver loopback pelo ActionAgent/CDP; o contexto sanitizado também as conservou. O restante da aplicação no ensaio é atual, sem política Rust/planner: isso demonstra a lacuna desse componente, não que toda a pilha antiga sempre autorizaria cada navegação.

redactKnownValues inclui representações UTF-8 Base64 padrão e URL-safe, com/sem padding, e hexadecimal lower/upper dos valores já protegidos. Não decodifica blobs arbitrários de página, não cria referência executável nem nova autorização. Mantém o destino original byte por byte ou recusa o despacho; as guardas existentes de formulário/destino/consentimento continuam vigentes. A mesma redação protege texto, observação, componentes URL e o gate de URLcopy; exportação página/PDF sensível continua recusada.

Para evitar multiplicar strings privadas grandes em todo atributo pequeno, cada representação é limitada ao tamanho do texto inspecionado+1, usando prefixos completos de bytes/grupos antes de cortar caracteres. Isso preserva a guarda existente de prefixo privado ao final de trecho truncado (a partir de8caracteres), incluindo Unicode e padding, sem cache global de segredos ou novo estado entre tarefas. Valores com menos de4unidades UTF-16 mantêm somente o tratamento bruto anterior, para não classificar códigos/IDs públicos curtos como hex/Base64 de uma letra privada. Essa limitação e fragmentos/codificações arbitrários impedem tratar2.6 inteira como concluída; não se promete detector universal ou interceptação de toda rede da página.

Doze testes novos: seis variantes reversíveis em texto/URL path/query/nome de parâmetro e percent-encoding composto; observação/campo type=text/URLcopy/exportação; prefixos truncados UTF-8; controles públicos e valor curto; três guardas finais de navegação com approved=true e URI inalterado. Dez negativos do primeiro conjunto falharam antes da correção; o teste adicional de clipping integra a execução final.147 casos direcionados passam. Os dados são sintéticos e públicos no harness, não segredos reais.

verify_known_value_encodings.cjs executa observação Chromium real, redação e guarda host, ActionAgent/CDP e servidor loopback próprio. Um processo seleciona o redator anterior (seis vazamentos esperados e um controle público); três processos atuais executam sete casos cada, bloqueando os seis privados sem contexto codificado nem chegada ao receiver, e admitindo o público. Nenhum URI de comando é reescrito. Não usa Rust/decisão de modelo, egress de provider nem clipboard OS; esses contratos são verificados separadamente. A primeira rodada atual passou funcionalmente, mas o parent detectou recriação do diretório depois da limpeza antecipada. Produtor/logs preservados; o parent passou a aguardar saída terminal, conferir ausência de processos com esse root e somente então remover seu perfil. Os quatro processos finais confirmam essa limpeza posterior, sem kill.

Provas/hashes/checks finais em docs/evidence/complete-agent-architecture/known-value-encodings/validation.json. Mudou somente um módulo JS de produto;86 sujeitos compilados, Rust/binário inalterados. Os ensaios Qwen/UI e pacote anteriores são históricos para os bytes anteriores, sem renovação automática.32/55,23 abertas;18 implementados/32 parciais/13 sem prova;124cenários/63origens;not-attested. Qwen0.5B preservado;sem modelo alternativo,download,cloud,assinatura,commit ou publicação.
''')
summary='known-value-encodings:2.6/9.2 parciais. Redator host minimiza Base64/Base64URL padding opcional e hex lower/upper de valores privados conhecidos>=4unidades,com prefixos limitados e sem cache. Seis vazamentos reproduzidos por ActionAgent/Chromium/receiver anterior;três processos atuais*sete casos bloqueiam privados e preservam público/URI.12novos testes/147dirigidos,limites de valores curtos/transformações arbitrárias explícitos. Correção do parent de limpeza pós-exit separada e falhas preservadas. Produto JS altera;Rust/binário iguais;Qwen/UI/pacote anteriores históricos.32/55,23abertas;18/32/13,124cenários/63origens,not-attested;ver contrato/selo próprios.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 with(b/name).open('a')as out:out.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
for row in a['activePath']:
 if row['path']in changed:
  previous=(r/'before'/row['path']).read_text().splitlines();current=Path(row['path']).read_text().splitlines();assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in previous[row['line']-1]
  ordinal=[i+1 for i,line in enumerate(previous)if row['anchor']in line].index(row['line']);row['line']=[i+1 for i,line in enumerate(current)if row['anchor']in line][ordinal];row['sha256']=sha(row['path'])
for p in changed:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for entry in a['evidenceRegistry'].values():
 for p in changed:
  if p in entry['sourceSha256']:assert sha(r/'before'/p)==entry['sourceSha256'][p];entry['sourceSha256'][p]=sha(p)
new='src/scripts/verify_known_value_encodings.cjs';a['sourceSnapshot'][new]=sha(new);paths=changed[:3]+[new,str(contract)]
a['evidenceRegistry']['known-value-encodings']={'kind':'known-encoding-redaction-and-real-host-navigation-boundary','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
compiled={p:sha(p)for p in old['compiledSha256']};delta={p:{'before':h,'after':compiled[p]}for p,h in old['compiledSha256'].items()if compiled[p]!=h}
for p in delta:assert sha(r/'before'/p)==delta[p]['before'],p
(r/'compiled-current.json').write_text(json.dumps(compiled,indent=2)+'\n');(r/'compiled-delta.json').write_text(json.dumps({'changed':delta,'added':[],'nativeBinaryUnchanged':sha('target/release/oyvyo-agent')==old['candidateSha256'],'packageRenewed':False},indent=2)+'\n');print(json.dumps({'updatedAudit':True,'compiledChanged':list(delta),'compiledSubjects':len(compiled)}))
