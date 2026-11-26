# Objetivo e cobertura na revisão de assistência — 3.2 parcial

## Correção

assistance_review::prompt aplicava source(goal), que limita o texto a2200bytes após escaping JSON. Uma restrição final do objetivo autorizado podia desaparecer da revisão independente. O limite não estava declarado no campo. O caminho também fornecia texto de página já reduzido e não transferia os metadados de virtualização/inacessibilidade à revisão.

O objetivo autorizado agora é serializado integralmente em authorized_goal como dado JSON. A admissão continua limitada a16384bytes UTF-8 e o estado Rust/revisão continuam sendo a autoridade. Não se introduz outro papel/mensagem a partir de aspas ou conteúdo do objetivo. O campo não passa por um prefixo de evidência não confiável.

Os quatro campos consultivos current_evidence/current_controls/pending_delivery/untrusted_assistance_proposal conservam seus limites existentes de2200bytes após escaping, com partial explícito para cada projeção. A função recebe o texto de página já sanitizado do host antes do corte adicional, e o validador continua comparando a quote somente com o mesmo trecho que foi efetivamente fornecido. Metadados context_coverage.schema_version=1 declaram objetivo completo, cortes adicionais, limitações da captura, campos omitidos e status/limitações da estrutura. Ausência do contrato de cobertura é unknown, nunca página completa vazia. Só códigos/contagens/status do contrato validado são transferidos, sem texto antigo da estrutura.

A política orienta o revisor a preservar incerteza ou investigar com base atual quando uma limitação afeta a dependência/estratégia. Frame/controle ausente do contexto não prova dependência humana. O objeto é contexto interno do prompt; schemas de resposta, protocolo privado, consentimento, capacidades, orçamento e controlador não mudam. Preservar a string no pedido não prova retenção pelo tokenizer nem julgamento correto por modelo.

## Validação

O teste inicial de objetivo com mais de2200bytes, Unicode e tentativa textual de campo role reprova no código anterior. Três testes novos conferem objetivo inteiro/JSON, cortes de todos os campos e limitações validadas, e texto curto/legacy com cobertura unknown. O teste existente de revisão percorre seis desfechos por HTTP/envelope Rust com objetivo longo e confere igualdade do authorized_goal no pedido recebido. A suíte completa passa537testes Rust(423sidecar+114core),8ignorados; build release atual e fontes exatas são registrados no selo final.

Três processos sdk-final-1..3 executam SDK compilado/binário Rust reais, com objetivo público de2371bytes e servidor loopback de planejador/revisor simulados. Cada revisão recebe a string inteira e metadata provided de text_limit/inaccessible_frames/possible_virtualization, fornecida como fixture tipada no pedido observe. O corte adicional do pending_delivery também aparece declarado. A revisão propõe investigação wait atual, sem browser/ação/visão/inferência real. Há duas chamadas por processo e consulta posterior sem trace, preservando o opt-in. Esses metadados não são detecção de um navegador nessa fixture.

Três processos native-current-1..3 executam chat/main/Chromium/CDP/executor/SDK/Rust e arquivo sanitizado reais. A página contém iframe sandbox inacessível, container com scroll e apiToken sintético em input sem type=password. Com objetivo curto de105bytes, a revisão recebe limitações reais inaccessible_frames/possible_virtualization e limitações da estrutura/redação. A cadeia preenche, redireciona ajuda prematura, aplica orientação, submete uma vez e verifica; só replaceText/clickId são operações físicas. Nenhum token/consulta/orientação/recibo/endpoint bruto aparece no diagnóstico. Planejador, revisão, consentimento e orientação são fixtures. Sem prova de painel renderizado ou qualidade real.

## Falhas preservadas e gap restante

native-before usa objetivo de2822bytes e binário predecessor. A tarefa suspende antes do primeiro provider/ação com o guarda de contexto, sem comprovar a revisão em si. native-before-review usa2248bytes: o planejador não recebe os rótulos esperados na projeção e a revisão antiga corta a restrição final; o harness ainda exigia o controle de submissão cedo demais. Ambos são negativos, não baseline de sucesso.

O harness passou a exigir só o alvo correspondente à etapa: o input na primeira proposta e submissão na proposta de clique. A execução native-current-long com binário atual e objetivo2248 permanece reprovada: authorized_goal agora está inteiro e a cobertura chega à revisão, mas o input exigido para preencher não está no recorte de controles. Nenhuma operação física ocorre; as etapas seguintes recusam o preenchimento não realizado. Não se atribui essa falha apenas ao harness nem se promove o cenário por o IPC aceitar a mensagem. A correção de revisão não resolveu a distribuição do orçamento do planejador principal.

remaining-planning-context-gap.json registra esse próximo critério de3.2: reproduzir a reserva completa de ferramentas nativas e o contexto de controles atual, corrigir a alocação/prioridade com omissões explícitas, preservando objetivo e contratos, sem aumentar/burlar7000bytes para obter verde. O cenário continua obrigatório. As provas SDK-long e main-short são distintas e não substituem o caso longo completo. Para preservar proveniência, native-final-1..3 são intermediários anteriores à correção de exigência do alvo do harness; snapshots de cada versão ficam no diretório e apenas native-current-1..3 representam o harness final.

## Estado

27/55tarefas,28abertas;16origens implementadas/34parciais/13sem prova;124cenários/63origens,not-attested. Nenhum checkbox ou classificação é promovido.3.2, qualidade semântica real, UI e demais gates de recursos/privacidade/distribuição continuam abertos. A presença de um estado público suficiente pode permitir uma investigação mesmo numa página parcial; a fixture não demonstra preservação semântica universal da incerteza.

O binário Rust muda; TypeScript de produto e seus compilados permanecem iguais. Checks atuais constam do selo validation.json e evidência anterior não é renovada por rehash. Somente Qwen0.5B: sem modelo alternativo, download, conta, commit, publicação ou habilitação de fechamento físico padrão.
