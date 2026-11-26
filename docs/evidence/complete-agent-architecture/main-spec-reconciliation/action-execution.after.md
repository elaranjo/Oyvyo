## Purpose

Consolida as duas estratégias de clique (ActionAgent vs BrowserAgent), remove código morto e garante que o comando `checkCDP` tenha execução real.

## Requirements

### Requirement: Estratégia de clique única
O sistema SHALL usar Set-of-Marks via `clickId` para targeting; IDs SHALL ser renovados após mudanças de página e somente IDs associados ao viewport atual poderão ser executados.

#### Scenario: Estratégia canônica definida
- **WHEN** uma ação de clique é executada
- **THEN** usa a estratégia canônica definida, sem ambiguidade entre `clickId` e selectors

#### Scenario: ID visual renovado
- **WHEN** a submissão da busca muda o conteúdo da página
- **THEN** a próxima ação de clique usa um ID da nova marcação

#### Scenario: ID visual obsoleto
- **WHEN** o ID foi produzido antes de uma navegação, scroll ou nova marcação
- **THEN** o comando é rejeitado como obsoleto e o runtime solicita nova observação

#### Scenario: ID obsoleto
- **WHEN** um clique referencia um ID anterior à nova observação
- **THEN** o comando é rejeitado e uma nova observação é solicitada

### Requirement: Comando checkCDP funcional
O comando `checkCDP` SHALL ter execução real que reporta o estado da conexão, em vez de ser declarado mas sem branch de execução.

#### Scenario: checkCDP executado
- **WHEN** o comando `checkCDP` é emitido
- **THEN** retorna o estado real da conexão CDP sem alterar a página

### Requirement: Código morto removido
Funções sem callers (`LocalModels.planActions`, `VisualPerceptionLayer.findMatchingElements`, `HumanInteraction.pasteText`, `AIControl.typeKey`) SHALL ser removidas ou explicitamente conectadas.

#### Scenario: Código morto eliminado
- **WHEN** o código é auditado
- **THEN** nenhuma função pública sem callers permanece no código de produção

### Requirement: Execução autorizada e observável
Toda ação SHALL passar pela autorização e retornar resultado e evidência verificável; falha de verificação SHALL impedir que o passo seja considerado concluído.

#### Scenario: Leituras independentes em paralelo
- **WHEN** uma rodada contém somente leituras independentes e o limite de concorrência permite
- **THEN** elas podem iniciar em paralelo e seus resultados são associados aos comandos corretos

#### Scenario: Escritas em série
- **WHEN** uma rodada contém comandos mutáveis ou comandos cuja ordem altera o resultado
- **THEN** são executados em série, respeitando autorização e dependências

#### Scenario: Alvo incompatível
- **WHEN** o modelo escolhe um elemento não editável para digitação ou uma referência inválida para clique
- **THEN** o executor rejeita o comando com a evidência do elemento e não escolhe outro alvo automaticamente

#### Scenario: Falha não mascarada
- **WHEN** o executor falha ou a verificação não confirma o critério
- **THEN** o resultado é `failed` ou `inconclusive` e a interação não retorna sucesso global sem uma decisão posterior válida

#### Scenario: Submissão confirmada
- **WHEN** a submissão produz alteração de URL ou DOM compatível com o critério
- **THEN** o resultado inclui evidência e permite avançar o plano

#### Scenario: Evidência insuficiente
- **WHEN** não há alteração observável após uma ação
- **THEN** o resultado é `failed` ou `inconclusive` e o passo permanece pendente

### Requirement: Vocabulário expandido de ações do navegador
O `ActionAgent` SHALL suportar primitivas de interação adicionais: `hover` (disparar eventos de mouseenter/mouseover para revelar submenus), `selectOption` (selecionar valores em elementos `<select>`), `pressKey` com suporte a modificadores (Shift, Ctrl, Alt, Meta, Tab, Escape) e `dragAndDrop`.

#### Scenario: Interação com menus que abrem ao passar o cursor
- **WHEN** o agente emite um comando de `hover` em um item de menu marcado
- **THEN** o cursor é movido para o elemento e os eventos de mouse correspondentes são despachados sem clique, revelando o menu suspenso

#### Scenario: Seleção em dropdown nativo
- **WHEN** o agente emite o comando `selectOption` informando o ID do elemento e o valor
- **THEN** o valor é aplicado no elemento `<select>` e os eventos `change` e `input` são despachados

### Requirement: Verificação pós-ação baseada em mutação do DOM
A execução SHALL coletar evidência atual de atributos, conteúdo e estado relevantes após a ação. Mutação do DOM, mudança de URL ou despacho bem-sucedido SHALL NOT confirmar sozinhos o efeito esperado ou a entrega; a avaliação independente do runtime SHALL usar a expectativa e registrar incerteza quando necessário.

#### Scenario: Verificação de clique em botão toggle ou modal
- **WHEN** um comando de clique é executado em um botão que abre um modal ou expande um accordion
- **THEN** o efeito só é confirmado se evidência atual sustenta essa transição específica, e uma mutação irrelevante permanece insuficiente

### Requirement: Ferramentas nativas com autorização de tarefa
O agente SHALL acessar as ferramentas existentes de abas, busca na página, zoom, salvar página/PDF, copiar URL e compartilhar por contratos tipados, escopo e resultado observável. O uso pelo agente SHALL preservar as mesmas permissões de origem, perfil, janela, arquivo e consentimento humano aplicáveis ao uso manual, sem simular remetentes privilegiados ou desabilitar bloqueios globalmente.

#### Scenario: Salvar ou exportar página
- **WHEN** o usuário solicita salvar página ou PDF e a política permite a operação
- **THEN** o agente utiliza a ferramenta nativa, respeita o destino autorizado e só confirma a entrega após observar o resultado da operação, não apenas abrir o diálogo

#### Scenario: Troca de aba controlada
- **WHEN** a tarefa precisa criar ou ativar outra aba
- **THEN** a mudança de escopo é autorizada pelo runtime e referências da aba anterior não são usadas no novo documento

#### Scenario: Cancelamento ou recurso indisponível
- **WHEN** o usuário cancela o diálogo nativo ou a plataforma não oferece a ferramenta
- **THEN** o resultado distingue cancelamento de indisponibilidade e não anuncia arquivo salvo ou compartilhamento concluído

### Requirement: Ação compatível com o alvo atual
Antes de executar, o agente SHALL conferir alvo único, atual, visível, habilitado, atingível e compatível com a ação; controles de texto SHALL ser editáveis. Mudança relevante durante planejamento, autorização ou grounding SHALL exigir reobservação e nova autorização quando aplicável.

#### Scenario: Alvo coberto ou substituído
- **WHEN** o controle observado é coberto por modal ou substituído antes da execução
- **THEN** o comando não atinge silenciosamente outro controle e o runtime replaneja a partir da observação atual
