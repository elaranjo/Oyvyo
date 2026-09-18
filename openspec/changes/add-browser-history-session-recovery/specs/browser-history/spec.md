## Purpose

Oferece um registro local, pesquisável e controlável das navegações do usuário, com importação idempotente, retenção limitada e exclusão verificável.

## ADDED Requirements

### Requirement: Registro de visitas confirmadas
O navegador SHALL registrar uma visita somente após uma navegação principal confirmada, associando-a ao `ProfileContext` confiável da janela e incluindo URL canônica, título disponível, primeiro e último horário de visita, contagem e origem de transição. O navegador MUST NOT aceitar profile ID fornecido pelo renderer nem registrar esquemas internos, páginas de erro, credenciais embutidas em URL ou contextos privados.

#### Scenario: Navegação principal concluída
- **WHEN** uma página HTTP ou HTTPS conclui uma navegação no frame principal fora de contexto privado
- **THEN** o histórico registra ou atualiza a visita com URL, título, horário, contagem e transição

#### Scenario: Redirecionamento concluído
- **WHEN** uma cadeia de redirecionamentos termina em uma página válida
- **THEN** o histórico registra a URL final confirmada sem criar entradas intermediárias enganosas

#### Scenario: Navegação excluída
- **WHEN** a navegação usa esquema interno, falha antes de confirmar ou ocorre em contexto privado
- **THEN** nenhuma entrada persistente é criada

#### Scenario: Dois perfis visitam a mesma origem
- **WHEN** janelas de `ProfileContext`s distintos concluem navegação para a mesma URL
- **THEN** cada visita é persistida somente no store do perfil proprietário

### Requirement: Consulta e pesquisa de histórico
O navegador SHALL apresentar somente o histórico do `ProfileContext` derivado do remetente, em ordem cronológica, agrupável por período e pesquisável por URL e título, com paginação ou carregamento incremental para volumes grandes.

#### Scenario: Abrir histórico
- **WHEN** o usuário abre a superfície de histórico
- **THEN** as visitas mais recentes são exibidas primeiro com título, origem e horário compreensível

#### Scenario: Pesquisar histórico
- **WHEN** o usuário informa texto de pesquisa
- **THEN** são exibidas somente entradas cujo título ou URL correspondem ao texto, sem bloquear a interface

#### Scenario: Histórico vazio
- **WHEN** não existem entradas que correspondam à consulta
- **THEN** a interface apresenta estado vazio e não exibe dados obsoletos

### Requirement: Exclusão controlada de histórico
O usuário SHALL poder excluir uma entrada, um intervalo temporal ou todo o histórico. Após confirmação, itens excluídos MUST desaparecer das consultas e sugestões derivadas e não podem reaparecer por restauração de sessão.

#### Scenario: Excluir item individual
- **WHEN** o usuário remove uma visita específica
- **THEN** essa visita deixa de aparecer no histórico e em sugestões derivadas

#### Scenario: Limpar intervalo
- **WHEN** o usuário confirma a limpeza de um intervalo temporal
- **THEN** somente visitas dentro do intervalo são removidas

#### Scenario: Limpar todo o histórico
- **WHEN** o usuário confirma a limpeza total
- **THEN** nenhuma visita persistente permanece disponível para consulta

### Requirement: Retenção e limites
O histórico SHALL aplicar uma política configurada de retenção temporal e volume, removendo primeiro dados mais antigos sem impedir novas navegações quando manutenção ou persistência falhar.

#### Scenario: Limite de retenção excedido
- **WHEN** o histórico ultrapassa o limite temporal ou de volume configurado
- **THEN** as entradas mais antigas fora da política são removidas e as mais recentes permanecem consultáveis

#### Scenario: Falha ao persistir visita
- **WHEN** o armazenamento não consegue gravar uma visita
- **THEN** a navegação continua e o navegador registra diagnóstico sem conteúdo sensível

### Requirement: Importação idempotente de histórico
O navegador SHALL mesclar históricos importados com os dados locais por identidade normalizada e período, preservando contagens e horários úteis sem duplicar as mesmas visitas em importações repetidas.

#### Scenario: Primeira importação
- **WHEN** o usuário importa histórico compatível de outro navegador
- **THEN** entradas válidas são incorporadas e o resultado informa quantas foram adicionadas, mescladas e ignoradas

#### Scenario: Repetição da mesma importação
- **WHEN** o mesmo conjunto de histórico é importado novamente
- **THEN** o total de visitas não cresce por duplicação das mesmas entradas

#### Scenario: Entrada importada inválida
- **WHEN** uma entrada não possui URL válida ou horário interpretável
- **THEN** ela é ignorada e contabilizada no resultado sem abortar as demais
