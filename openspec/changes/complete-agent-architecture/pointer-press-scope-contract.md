# Último movimento e escopo do press — 3.4 parcial

## Falhas e mudanças

HumanInteraction.click fazia outro mouseMoved depois da última checagem do ActionAgent. Mudança de nó/cobertura durante esse movimento não era revalidada. Também consultava o getter de cliente para cada evento: uma troca podia enviar press/release para outro cliente.

O clique agora captura um cliente antes de qualquer await, usa-o em todos os eventos e recebe callback beforePress executado depois do seu último movimento. Mudança de cliente durante movimento, notificação do cursor ou guarda recusa press. Se o cliente muda depois de press, release permanece no cliente capturado para liberar o botão; não envia release a outro cliente. Exceção não repete a mutação. Callback antes de press é checagem de admissão, não prova de efeito/entrega.

ActionAgent fornece a guarda de percepção com operação/observação congelada para click/clickId, foco de texto e foco de select com ID. Sem verificador de ID, recusa o pedido em vez de pular checagem. Para coordenadas com BrowserManager, captura a referência privada de documento/cliente antes de cursor/movimento e confere isAgentDocumentCurrent na fronteira do press. Não escolhe outro ID nem converte pixels/unidades. Componentes manuais sem BrowserManager não ganham uma identidade de documento por esse mecanismo.

setProfileContext incrementa a revisão quando muda o objeto de contexto. Um desvio para outro perfil e restauração do original não recupera leases antigas; set do mesmo objeto é idempotente. Os demais caminhos de attach/disconnect já incrementavam a revisão. A guarda continua sujeita a um intervalo não atômico entre consulta e dispatch. Coordenada ainda não prova que layout/pixels correspondem ao frame original de planejamento.

## Provas

Treze regressões novas: troca de cliente no movimento/guarda/notificação; guarda depois do último movimento sem retry; release no cliente original após mudança; clickId/click/text/select com alvo alterado no movimento final; coordenada com lease inválida apesar de cliente igual; ID sem verificador; revisão de perfil com desvio/restauração e set idempotente. Fixtures antigos agora declaram verificador/contexto e esperam a passagem da guarda; não foi adicionado fallback de produção para satisfazê-los.

O smoke Electron/Chromium/CDP real usa injetor controlado na fronteira nativa para cobrir/substituir o nó real ou navegar imediatamente antes do último mouseMoved. No caso de coordenada também usa o setter real de contexto para desvio/restauração sem trocar cliente. Os quatro casos precisam registrar exatamente dois movimentos e nenhum press/release. São injeções de harness, não prova de isolamento completo de um perfil privado físico. O mundo isolado e os seis casos AX de foco/edição anteriores são repetidos; fontes executadas via ts-node, página sintética pública, sem modelo/provider/main/chat UI.

O primeiro injetor atribuía dispatchMouseEvent no proxy de domínio, cuja leitura dinâmica ignorava essa propriedade; o cenário não foi exercitado e falhou por falta de rejeição. Script/log/resultado foram preservados. O injetor final substitui o domínio somente no harness, mantém os métodos nativos originais e exige os eventos realmente observados. Uma execução intermediária passou três casos; a final acrescenta o desvio de perfil e tem hashes próprios.

## Limites

3.4 segue aberta para o vínculo de layout/frame de coordenadas, captura/gerações, todos os adaptadores e escopos, intervenção, frames/OOPIF e matriz nativa completa. Não há atomicidade com Input.dispatch, contenção de efeitos disparados por hover nem conferência do layout original pelo simples lease de documento. Seleção/teclado e outros intervalos restantes não são declarados seguros por extensão desta prova. Cada tarefa conserva seus critérios integrais.21/55 concluídas,34 abertas,124 cenários/63 origens,12/38/13 e not-attested. Qualidade0.5B permanece reprovada e benchmark1.5B depende da decisão pendente. Planejamento/modelos/prompts/flags e relatórios históricos preservados.
