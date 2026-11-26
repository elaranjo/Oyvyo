# Intervenção em avaliações — 7.1 parcial

## Comportamento

As avaliações de efeito e conclusão usam um escopo transitório ligado à revisão do objetivo, geração, sequência de atividade, perfil/aba/janela atual, cancelamento e admissão de recuperação. O monitor verifica a cada50ms e a validação se repete antes de iniciar requisição/fallback e antes de aceitar o resultado. Atividade nova aborta chamadas textuais locais/externas e chamadas visuais pelo mesmo sinal. Uma exceção do verificador torna o escopo inválido. O escopo não concede autorização nem apaga orçamento.

O host espera a resolução real das chamadas e recibos SDK, inclusive quando uma guarda de imagem ou prazo para de aguardar primeiro. Nunca aceita um resultado tardio nem libera o proprietário para reobservar enquanto a chamada subjacente rastreada ainda está em andamento. Implementação que ignora cancelamento continua retida até resolver; o monitor não promete matar um backend arbitrário. Os limites de transporte existentes continuam aplicáveis.

Efeito interrompido conserva a ação pendente, libera frames transitórios e volta ao ciclo. Atividade humana/desconhecida é reconciliada depois de cessar, por observação nova; mudança interveniente impede atribuir o efeito à ação antiga. Conclusão interrompida devolve stale, sem sucesso, assistência ou registro de falha de provider por esse motivo. Checks existentes de página/proveniência continuam independentes; a atividade é lida depois das verificações assíncronas antes de encaminhar efeito ao Rust.

## Evidências

Cinco casos do helper cobrem pré-condição, abort em voo com barreira de resolução, mudança no mesmo tick, fallback síncrono e cleanup/falha comum. Oito casos do runtime cobrem efeito/conclusão local/externo, mudança antes do fallback no mesmo tick e barreira do SDK visual. As respostas tardias deliberadamente válidas não concluem o estado antigo.

O harness canônico adiciona quatro variantes pelo chat real: efeito/conclusão bloqueados no servidor fixture, com tecla nativa ou navegação de fragmento de origem desconhecida. O stream fecha após intervenção, a tarefa mantém identidade, orçamento e um único efeito físico; nova observação sustenta a entrega com ACK durável. Origem desconhecida não vira user_assisted nem demonstração humana. Preservam-se os seis casos anteriores de planejamento/entrada e regressões de crash/entrega. Relatórios e hashes em `docs/evidence/complete-agent-architecture/assessment-intervention`.

O relatório old-compiled reproduz stream de efeito que não fecha no compilado anterior. Suas fontes de trabalho e compilados antigos são identificados separadamente. Falhas intermediárias de asserção da fixture (ID de tarefa constante e user_assisted esperado para origem desconhecida) e screenshot ausente no teste de barreira visual foram corrigidas nos testes, sem alterar a política do produto.

Modelos/avaliações/consentimento, input, navegação, foco/oclusão e timing são fixtures declaradas. Não comprovam qualidade real, operador físico, configuração padrão, pacote instalado ou três plataformas. Matching de eventos mantém suas limitações anteriores.7.1 continua aberta por mutações DOM/foco/navegação/ferramentas fora da guarda Input, atividade contínua, gestos e disputa de foco.26/55,29 abertas,14/36/13,124cenários/63origens e not-attested permanecem; nenhum checkbox/spec promovido.
