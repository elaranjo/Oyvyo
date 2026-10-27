## Purpose

Fornece um ciclo de vida seguro, persistente e controlável para downloads iniciados por páginas, com feedback claro e acesso validado aos arquivos resultantes.

## ADDED Requirements

### Requirement: Acompanhamento do ciclo de vida
O navegador SHALL representar cada download web com identidade estável, origem, nome, destino, bytes recebidos, tamanho quando conhecido, velocidade estimada, timestamps e estado. Estados observáveis MUST distinguir aguardando, em andamento, pausado, concluído, cancelado, interrompido, bloqueado e falho.

#### Scenario: Download iniciado
- **WHEN** uma página inicia um download permitido
- **THEN** o item aparece imediatamente na interface com origem, nome e estado em andamento

#### Scenario: Progresso recebido
- **WHEN** novos bytes são recebidos
- **THEN** progresso, tamanho disponível e velocidade são atualizados sem criar outro item

#### Scenario: Download concluído
- **WHEN** o arquivo é finalizado e existe no destino esperado
- **THEN** o item passa para concluído e oferece ações válidas de abrir e mostrar na pasta

#### Scenario: Download interrompido
- **WHEN** transferência, rede ou aplicação termina antes da conclusão
- **THEN** o item não é marcado como concluído e informa estado recuperável ou falho conforme a capacidade real

### Requirement: Controles de transferência
O usuário SHALL poder pausar, retomar e cancelar downloads quando a operação for compatível com o estado atual. Comandos inválidos MUST ser rejeitados sem corromper o item ou arquivo parcial.

#### Scenario: Pausar download ativo
- **WHEN** o usuário pausa um download em andamento que suporta pausa
- **THEN** a transferência para, o progresso é preservado e o estado muda para pausado

#### Scenario: Retomar download pausado
- **WHEN** o usuário retoma um download pausado ainda recuperável
- **THEN** a transferência continua a partir do progresso preservado

#### Scenario: Cancelar download
- **WHEN** o usuário cancela um item não terminal
- **THEN** a transferência é encerrada, o estado muda para cancelado e o arquivo parcial é removido ou claramente identificado como incompleto

#### Scenario: Comando incompatível
- **WHEN** o usuário tenta pausar, retomar ou cancelar um item em estado incompatível
- **THEN** a operação falha de forma explícita e o estado permanece consistente

### Requirement: Repetição e acesso ao resultado
O usuário SHALL poder repetir um download elegível e, após conclusão, abrir o arquivo ou mostrá-lo na pasta. O navegador MUST validar estado, existência e caminho registrado antes de delegar qualquer ação ao sistema operacional.

#### Scenario: Repetir download
- **WHEN** o usuário repete um item cancelado, falho ou cujo arquivo não existe e a URL continua elegível
- **THEN** uma nova tentativa é criada com identidade própria e vínculo ao item anterior

#### Scenario: Abrir arquivo concluído
- **WHEN** o usuário solicita abrir um download concluído cujo arquivo ainda existe
- **THEN** o navegador delega a abertura exata desse arquivo ao sistema operacional

#### Scenario: Arquivo removido externamente
- **WHEN** o usuário tenta abrir ou localizar um item cujo arquivo não existe mais
- **THEN** o navegador informa a ausência e não executa um caminho alternativo

### Requirement: Política de destino e colisão
O gerenciador SHALL consumir do `browser-default-settings` o diretório e a preferência de confirmação já validados para o `ProfileContext` confiável, e SHALL resolver colisões sem sobrescrever arquivos existentes silenciosamente. Esta capability MUST NOT possuir ou persistir um schema de preferência paralelo.

#### Scenario: Salvamento automático
- **WHEN** confirmação de destino está desabilitada e um download permitido começa
- **THEN** um nome sanitizado e não conflitante é reservado no diretório configurado

#### Scenario: Confirmação de destino
- **WHEN** confirmação está habilitada
- **THEN** o usuário pode escolher ou cancelar o destino antes da gravação

#### Scenario: Nome já existe
- **WHEN** o destino proposto colide com arquivo existente
- **THEN** o navegador escolhe nome alternativo ou solicita decisão explícita sem sobrescrever silenciosamente

### Requirement: Histórico persistente de downloads
Itens de download comuns SHALL permanecer consultáveis no store fornecido pelo `ProfileContext` após reinício, com metadados suficientes para reconhecer resultado e origem, sem persistir segredos de autenticação. O usuário SHALL poder remover um item do histórico sem apagar o arquivo e limpar o histórico conforme confirmação. Itens privados MUST NOT ser gravados nesse store.

#### Scenario: Reinício após conclusão
- **WHEN** o navegador reinicia depois de um download concluído
- **THEN** o item continua no histórico e reflete se o arquivo ainda existe

#### Scenario: Reinício durante transferência
- **WHEN** o navegador reinicia após encerrar com download não terminal
- **THEN** o item é marcado interrompido e só oferece retomada se a plataforma confirmar que ela é possível

#### Scenario: Remover do histórico
- **WHEN** o usuário remove um item concluído do histórico
- **THEN** os metadados desaparecem e o arquivo permanece no disco

#### Scenario: Consulta em dois perfis
- **WHEN** perfis distintos possuem downloads comuns registrados
- **THEN** cada painel lista somente itens do `ProfileContext` derivado da janela remetente

### Requirement: Ciclo de vida de downloads privados
Downloads iniciados em contexto privado SHALL permanecer somente em memória. O arquivo que o usuário escolheu salvar ou concluiu SHALL permanecer no destino após o encerramento privado, mas metadados, origem, URL, histórico e referências ao arquivo MUST NOT ser persistidos pelo navegador.

#### Scenario: Download privado concluído
- **WHEN** um download termina em contexto privado
- **THEN** o arquivo permanece no destino escolhido e o item desaparece do navegador ao encerrar o ciclo privado sem criar histórico persistente

#### Scenario: Última janela privada fecha sem download ativo
- **WHEN** a última janela privada fecha e todos os downloads privados estão terminais
- **THEN** os metadados em memória são descartados e os arquivos já concluídos permanecem no disco

#### Scenario: Última janela privada fecha com download ativo
- **WHEN** há download privado em andamento ao solicitar o fechamento da última janela privada
- **THEN** o navegador exige escolher entre cancelar as transferências ou mantê-las em um contexto privado transitório até conclusão ou cancelamento

#### Scenario: Cancelar ao fechar contexto privado
- **WHEN** o usuário escolhe cancelar no prompt de fechamento
- **THEN** as transferências são canceladas, parciais são tratadas pela política de cancelamento e nenhum metadado privado é persistido

#### Scenario: Manter transferências privadas
- **WHEN** o usuário escolhe manter os downloads
- **THEN** um host privado transitório sem superfície de navegação mantém somente as transferências até estado terminal e depois destrói a partição e os metadados em memória

### Requirement: Avaliação de segurança antes da gravação
Downloads com origem inválida, URL insegura, nome perigoso ou classificação de risco SHALL ser bloqueados ou exigir confirmação proporcional antes de serem tratados como seguros. A interface MUST preservar a origem visível e nunca declarar sucesso antes da validação do arquivo final.

#### Scenario: Origem ou URL inválida
- **WHEN** uma solicitação de download não possui origem confiável ou usa esquema não permitido
- **THEN** o download é bloqueado sem criar arquivo utilizável

#### Scenario: Arquivo classificado como perigoso
- **WHEN** tipo, extensão ou avaliação disponível indica risco elevado
- **THEN** o item é bloqueado ou mantido em estado de confirmação explícita com aviso de origem e risco

#### Scenario: Nome contém travessia de diretório
- **WHEN** o nome sugerido contém segmentos de caminho ou caracteres inválidos
- **THEN** o navegador sanitiza o nome e mantém o destino dentro do diretório autorizado

### Requirement: API privilegiada restrita
Operações de downloads expostas à interface SHALL aceitar somente IDs de itens conhecidos e ações enumeradas. A interface MUST NOT poder fornecer caminhos arbitrários para leitura, abertura, revelação ou remoção.

#### Scenario: Ação por item conhecido
- **WHEN** a interface solicita uma ação permitida para um ID existente
- **THEN** o processo privilegiado resolve o caminho registrado internamente e valida a ação

#### Scenario: Caminho arbitrário enviado
- **WHEN** a interface tenta fornecer um caminho de arquivo em vez de ID válido
- **THEN** a solicitação é rejeitada sem tocar no sistema de arquivos

#### Scenario: Janela de outro perfil consulta item
- **WHEN** uma janela solicita ação sobre item pertencente a outro `ProfileContext` ou ciclo privado
- **THEN** a solicitação é rejeitada sem revelar metadados, caminho ou existência do item
