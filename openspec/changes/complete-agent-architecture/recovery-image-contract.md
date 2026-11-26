# Imagem atual na recuperação externa — incremento de 6.4/4.7

## Acionamento DOM-first

`agent.recovery-image.v1` permite um `recovery_image` opcional em `agent_next_action`. Na versão original, o host prepara esse frame após falha de grounding antes do despacho, na mesma revisão, com pelo menos dois sinais de falta de progresso e orçamento externo disponível. Não captura por padrão nem torna imagens obrigatórias para tarefas textuais. Ausência de consentimento, capacidade, captura válida ou negociação mantém o planejamento estruturado existente; não concede sucesso nem muda o modelo escolhido.

O modelo efetivo é `recovery_model` ou, quando ausente, `model`. A descoberta de capacidade usa probes sintéticos; só a prova atual de entrada de imagem e raciocínio visual desse modelo/endpoint/perfil/revisão da política permite o envio do frame da tarefa. ShowUI continua grounder; seus erros não o promovem a avaliador geral. Endpoints loopback não comprovam processamento local.

## Envelope transitório e validação nativa

O envelope v1 contém image_base64 (PNG), image_sha256, profile_id, tab_id, objective_revision, generation, observation_fingerprint, capability_proof_id e image_exposure. Campos desconhecidos são rejeitados. Não contém um prompt arbitrário, permissão, resultado operacional ou avaliação. O prompt continua sendo construído pelo Rust com objetivo autorizado, observação/controles, reconciliação, histórico e ledger limitados, mantendo conteúdo observado separado da autoridade do usuário.

O SDK exige contexto aceito correspondente, prova em cache, consentimento atual, hash e PNG canônico. O Rust confere novamente escopo/revisão/geração/fingerprint contra sua observação, estado Planning, falha visual registrada no ledger e orçamento de recuperação. Um frame não pode forçar escalonamento nem retomar tarefa pausada. Antes do transporte verifica a prova para o modelo efetivo, identidade do endpoint e autorização. Decodifica base64, confere SHA-256, cabeçalho e dimensões declaradas no PNG e limites da tarefa de bytes/dimensões/payload. Depois decodifica o PNG dentro de limites e calcula identidade canônica de amostras para repetição. Imagem que não pode ser decodificada é recusada antes de inferência; falha do provider nunca constitui evidência de sucesso.

`visual-pixel-identity-contract.md` detalha a decodificação limitada e a identidade de pixels no gate de repetição. O hash de transporte e o PNG original permanecem preservados; decodificar pixels não constitui avaliação semântica do objetivo.

Somente o ramo externo recebe o frame original via payload nativo do adaptador. O transporte existente preserva autoridade das mensagens, limites e cancelamento. A imagem fica no pedido, sem ser inserida em AgentTask, observação, ledger, memória ou eventos de diagnóstico; ao encerrar a chamada, as referências transitórias podem ser liberadas. Esta prova não mede RSS nem estabelece liberação imediata pelo allocator ou pelo provider.

## Cancelamento e aceitação da proposta

Durante a chamada com imagem, o runtime observa política, contexto de página, perfil/aba, cancelamento e atividade humana. Ele aguarda diretamente a promise do SDK: abort/timeout precisa confirmar o recibo de proposta não entregue antes de permitir outro planejamento. Não usa Promise.race externo que abandone essa barreira. Falha na reconciliação permanece visível e impede retry cego.

Se a decisão já foi entregue e sua imagem perdeu validade, o host descarta a proposta correlacionada antes de executar. A operação de descarte agora também aceita uma proposta de finish atual ainda não avaliada, sem fabricar avaliação, devolver orçamento ou limpar conclusão já avaliada. Geração/ação incompatíveis são recusadas.

## Prova e fronteira restante

Testes de protocolo e serviço usam servidor HTTP sintético que primeiro satisfaz os três probes de pixels e depois recebe o PNG original da tarefa no modelo de recuperação correto. Negativos verificam escopo/revisão/geração/fingerprint, hash, consentimento/revisão de política, prova/modelo, imagem inválida/dimensões, orçamento e pausa antes da inferência. SDK e runtime exercitam captura sob demanda, ausência de autorização/capacidade, retenção da barreira durante revogação e ausência de frames em observações/feedback.

Esse servidor prova transporte e correlação; não prova qualidade de provider real. Os testes de runtime usam browser/sidecar simulados; o smoke Electron/Rust/CDP e modelos locais reais é regressão de integração, não aceite fim a fim do novo repasse visual pela entrada real de chat.

6.4 permanece aberta: faltam completar evidências visuais de recuperação além de grounding indisponível, o contexto necessário diante de recortes e a matriz integral solicitado/proposto/autorizado/executado/verificado/refutado/indisponível no caminho real. 4.7, 3.x e os gates de modelos/providers, recursos, chat real, journal/crash, qualidade e distribuição continuam com seus critérios originais. Não foram alterados os 124 cenários congelados nem os estados das tarefas amplas.

## Par opcional e avaliação de repetição

`visual-retry-review-contract.md` especifica a extensão negociada `agent.recovery-image-pair.v1`: frame anterior vinculado à testemunha nativa, retenção volátil de no máximo um anterior e avaliação visual separada da proposta. O planner inicial continua recebendo somente o corrente. Nenhum dos frames integra estado persistido ou concede autorização.

## Motivos adicionais de recuperação

`recovery-evidence-contract.md` amplia o acionamento por capacidade negociada para efeito/entrega inconclusivos ou avaliação indisponível que já demandou visão. O Rust exige a testemunha de cada motivo; consentimento/capacidade/orçamento e demais guardas continuam obrigatórios. A limitação a grounding descrita no incremento original foi superada; 6.4/4.7 continuam abertas para o escopo restante.

## Tentativa visual executada

`before-frame-witness-contract.md` define a vinculação nativa do PNG anterior efetivamente transportado durante a avaliação de uma tentativa executada. O host só o promove com testemunho e política/prova atuais; esse transporte não confirma efeito nem concede autorização para repetir. A cobertura integrada restante continua explícita.
