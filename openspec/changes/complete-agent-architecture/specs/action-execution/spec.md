## MODIFIED Requirements

### Requirement: Verificação pós-ação baseada em mutação do DOM
A execução SHALL coletar evidência atual de atributos, conteúdo e estado relevantes após a ação. Mutação do DOM, mudança de URL ou despacho bem-sucedido SHALL NOT confirmar sozinhos o efeito esperado ou a entrega; a avaliação independente do runtime SHALL usar a expectativa e registrar incerteza quando necessário.

#### Scenario: Verificação de clique em botão toggle ou modal
- **WHEN** um comando de clique é executado em um botão que abre um modal ou expande um accordion
- **THEN** o efeito só é confirmado se evidência atual sustenta essa transição específica, e uma mutação irrelevante permanece insuficiente

## ADDED Requirements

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
