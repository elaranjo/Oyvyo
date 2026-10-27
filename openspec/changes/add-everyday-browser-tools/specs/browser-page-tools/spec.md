## Purpose

Disponibiliza ferramentas cotidianas de leitura e produtividade sobre a página ativa, com comandos consistentes entre toolbar, menus contextuais e atalhos.

## ADDED Requirements

### Requirement: Busca de texto na página
O navegador SHALL permitir localizar texto no documento da aba ativa, mostrar a posição e o total de correspondências, avançar ou retroceder entre elas, alternar sensibilidade a maiúsculas e encerrar a busca por Escape.

#### Scenario: Consulta com resultados
- **WHEN** o usuário informa texto presente na página
- **THEN** a primeira correspondência é destacada e a interface mostra sua posição e o total

#### Scenario: Próxima correspondência
- **WHEN** o usuário avança além da última correspondência
- **THEN** a seleção volta à primeira correspondência da mesma consulta

#### Scenario: Consulta sem resultado
- **WHEN** nenhum trecho corresponde à consulta e à opção de maiúsculas selecionada
- **THEN** a interface mostra zero resultados sem alterar o conteúdo da página

#### Scenario: Troca de aba com busca aberta
- **WHEN** o usuário troca de aba durante uma busca
- **THEN** os destaques são removidos da aba anterior e a busca passa a se referir somente à aba ativa

#### Scenario: Fechar com Escape
- **WHEN** o usuário pressiona Escape com a busca aberta
- **THEN** a interface e os destaques são fechados e o foco retorna ao conteúdo da página

### Requirement: Zoom controlado por perfil e origem
O navegador SHALL oferecer aumentar, diminuir e remover o override de zoom dentro de limites seguros, mostrar o percentual efetivo atual e resolver a preferência pela origem dentro do `ProfileContext`, com fallback para o zoom padrão efetivo desse perfil.

#### Scenario: Ajustar zoom
- **WHEN** o usuário aumenta ou diminui o zoom da página ativa
- **THEN** a página é renderizada no próximo nível permitido e o percentual atualizado é informado

#### Scenario: Redefinir zoom
- **WHEN** o usuário aciona `Ctrl/Cmd+0`
- **THEN** o override da origem atual é removido e a página passa a usar o zoom padrão efetivo do perfil, mesmo quando ele não é 100%

#### Scenario: Limite alcançado
- **WHEN** o usuário tenta ultrapassar o zoom mínimo ou máximo
- **THEN** o valor permanece no limite e a interface não anuncia um percentual inexistente

#### Scenario: Nova navegação na mesma origem
- **WHEN** o usuário navega para outra página da mesma origem após ajustar o zoom
- **THEN** o nível definido para essa origem continua aplicado

#### Scenario: Isolamento de override entre perfis
- **WHEN** dois perfis abrem a mesma origem e somente um deles define um override de zoom
- **THEN** o outro perfil continua usando seu próprio zoom padrão efetivo

#### Scenario: Padrão do perfil muda sem override
- **WHEN** `browser-default-settings` altera o zoom padrão de um perfil para uma origem sem override
- **THEN** a próxima resolução de zoom nessa origem usa o novo padrão efetivo

### Requirement: Impressão e exportação para PDF
O navegador SHALL permitir imprimir a página ativa e salvá-la como PDF, distinguindo conclusão, cancelamento e erro sem bloquear a navegação após o término.

#### Scenario: Abrir impressão
- **WHEN** o usuário solicita imprimir uma página elegível
- **THEN** o diálogo de impressão é aberto com a página ativa como fonte

#### Scenario: Salvar PDF
- **WHEN** o usuário escolhe um destino válido e confirma salvar como PDF
- **THEN** um arquivo PDF é criado e o navegador informa sucesso e localização

#### Scenario: Operação cancelada
- **WHEN** o usuário cancela o diálogo de impressão ou seleção de arquivo
- **THEN** nenhum arquivo é confirmado e o cancelamento não é reportado como erro

#### Scenario: Página indisponível
- **WHEN** a aba é fechada ou destruída antes da captura para impressão
- **THEN** a operação falha de forma segura e informa que a página não está mais disponível

### Requirement: Menu contextual específico e seguro
O navegador SHALL construir o menu contextual a partir do alvo real, oferecendo somente ações aplicáveis para página, seleção, link, imagem, mídia ou campo editável e validando URLs antes de agir.

#### Scenario: Menu de link
- **WHEN** o usuário abre o menu sobre um link HTTP ou HTTPS válido
- **THEN** são oferecidas ações para abrir, abrir em nova aba ou aba de fundo e copiar o endereço

#### Scenario: Menu de imagem
- **WHEN** o usuário abre o menu sobre uma imagem válida
- **THEN** são oferecidas ações aplicáveis à imagem sem ocultar ações gerais da página

#### Scenario: Campo editável
- **WHEN** o menu é aberto em um campo editável
- **THEN** ações de edição refletem seleção, permissões e capacidade atual de desfazer ou refazer

#### Scenario: Destino não permitido
- **WHEN** uma ação contextual referencia esquema ou URL não permitido
- **THEN** o navegador não abre nem copia o destino como se fosse confiável e informa o bloqueio quando necessário

### Requirement: Salvar, copiar e compartilhar a página
O navegador SHALL permitir copiar a URL confirmada, salvar a página quando suportado e compartilhar por integração nativa somente quando disponível, sempre usando a aba ativa validada no momento da confirmação.

#### Scenario: Copiar URL
- **WHEN** o usuário solicita copiar o endereço da página ativa
- **THEN** a URL confirmada atual é colocada na área de transferência

#### Scenario: Salvar página
- **WHEN** o usuário escolhe destino e formato suportados para salvar a página
- **THEN** o navegador conclui a operação ou informa falha sem declarar sucesso antecipadamente

#### Scenario: Compartilhamento indisponível
- **WHEN** o sistema não oferece integração de compartilhamento compatível
- **THEN** a ação não é exibida ou aparece indisponível com explicação, sem quebrar as demais ações

### Requirement: Comandos têm execução única e escopo correto
Toolbar, menus e atalhos SHALL acionar uma fonte comum de comandos sobre a aba ativa e SHALL impedir dupla execução quando o mesmo atalho também chega ao conteúdo web ou à interface do navegador.

#### Scenario: Atalho com foco na página
- **WHEN** um atalho reservado para find, zoom, impressão ou salvar é pressionado com foco no conteúdo web
- **THEN** o comando correspondente é executado exatamente uma vez na aba ativa

#### Scenario: Mudança de aba antes da confirmação
- **WHEN** uma ação iniciada em uma aba exige confirmação e o usuário troca de aba antes de confirmar
- **THEN** o navegador valida novamente o alvo e não aplica silenciosamente a ação à aba errada

#### Scenario: Navegador bloqueado pelo agente
- **WHEN** uma ferramenta incompatível é acionada enquanto o modo de controle impede interação humana
- **THEN** o comando é recusado de forma consistente e a interface explica que o navegador está temporariamente bloqueado
