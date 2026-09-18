## Purpose

Define uma omnibox confiável que reúne entrada de endereços, pesquisa, recuperação de páginas e feedback completo sobre o estado da navegação ativa.

## ADDED Requirements

### Requirement: Resolução segura de endereços e pesquisas
O navegador SHALL normalizar entradas de URL explícitas e SHALL encaminhar texto de pesquisa ao motor configurado, sem interpretar esquemas desconhecidos ou templates inválidos como navegação confiável.

#### Scenario: Endereço sem esquema
- **WHEN** o usuário confirma um nome de host reconhecível sem esquema
- **THEN** o navegador tenta navegar para o endereço usando HTTPS

#### Scenario: Consulta de pesquisa
- **WHEN** o usuário confirma texto que não representa um endereço ou comando suportado
- **THEN** o navegador abre a URL produzida pelo template validado do motor de busca selecionado

#### Scenario: Entrada vazia
- **WHEN** o usuário confirma uma entrada vazia ou composta somente por espaços
- **THEN** nenhuma navegação é iniciada e a aba ativa permanece inalterada

#### Scenario: Esquema não suportado
- **WHEN** o usuário confirma uma entrada com esquema que o navegador não permite abrir diretamente
- **THEN** o navegador bloqueia a navegação e apresenta uma explicação acionável

### Requirement: Consumo seguro do motor de busca do perfil
A omnibox SHALL consumir o motor de busca efetivo resolvido por `browser-default-settings` para o `ProfileContext` da janela e SHALL validar novamente que o template recebido contém um placeholder de consulta em uma URL HTTPS válida antes de navegar, sem manter schema ou persistência próprios.

#### Scenario: Alteração do motor padrão
- **WHEN** `browser-default-settings` publica outro motor de busca válido para o perfil atual
- **THEN** novas pesquisas da omnibox usam esse motor sem alterar URLs já abertas ou preferências de outro perfil

#### Scenario: Template inválido recebido no limite de navegação
- **WHEN** a omnibox recebe uma resolução de preferência sem placeholder de consulta ou sem URL HTTPS válida
- **THEN** a pesquisa é recusada, nenhum store é alterado e a interface informa que a preferência do perfil precisa ser corrigida

#### Scenario: Isolamento entre perfis
- **WHEN** duas janelas com `ProfileContext`s distintos submetem a mesma consulta e possuem motores efetivos diferentes
- **THEN** cada janela usa exclusivamente o motor resolvido para seu próprio perfil

### Requirement: Sugestões locais combinadas e determinísticas
Enquanto o usuário edita, a omnibox SHALL combinar correspondências de abas abertas, favoritos e histórico local com uma opção de pesquisa, deduplicar destinos equivalentes e ordenar resultados de modo determinístico por relevância, recência e tipo.

#### Scenario: Resultados de múltiplas fontes
- **WHEN** a entrada corresponde a uma aba aberta, um favorito e páginas do histórico
- **THEN** a lista identifica a origem de cada resultado, elimina URLs duplicadas e mantém ordenação estável para a mesma entrada e os mesmos dados

#### Scenario: Seleção de aba existente
- **WHEN** o usuário confirma uma sugestão que representa uma aba aberta
- **THEN** o navegador ativa essa aba em vez de abrir uma navegação duplicada

#### Scenario: Histórico indisponível
- **WHEN** a fonte de histórico não está disponível
- **THEN** a omnibox continua oferecendo favoritos, abas abertas e pesquisa sem exibir resultados inventados

#### Scenario: Consulta local não confirmada
- **WHEN** o usuário apenas digita sem confirmar uma sugestão
- **THEN** o navegador não envia o texto digitado a um provedor de pesquisa

### Requirement: Operação completa por teclado
A omnibox e sua lista de sugestões SHALL ser operáveis por teclado, com foco via `Ctrl/Cmd+L`, seleção por setas, confirmação por Enter, fechamento por Escape e indicação acessível do item ativo.

#### Scenario: Foco pelo atalho padrão
- **WHEN** o usuário pressiona `Ctrl/Cmd+L`
- **THEN** a omnibox recebe foco e seleciona o endereço exibido para substituição

#### Scenario: Navegação pelas sugestões
- **WHEN** a lista está aberta e o usuário pressiona as setas para cima ou para baixo
- **THEN** a seleção percorre os resultados sem iniciar navegação

#### Scenario: Cancelamento da edição
- **WHEN** o usuário pressiona Escape durante a edição
- **THEN** as sugestões são fechadas e a omnibox volta a exibir a URL confirmada da aba ativa

### Requirement: Estado editado separado do estado confirmado
A omnibox SHALL preservar o texto em edição até confirmação, cancelamento, troca de aba ou navegação iniciada externamente, e SHALL refletir a URL final confirmada após navegações e redirects.

#### Scenario: Atualização não relacionada durante edição
- **WHEN** título, favicon ou progresso da aba muda enquanto o usuário edita a omnibox
- **THEN** o texto em edição não é sobrescrito

#### Scenario: Redirect após confirmação
- **WHEN** uma navegação confirmada termina em uma URL diferente por redirect
- **THEN** a omnibox passa a exibir a URL final confirmada

#### Scenario: Troca de aba durante edição
- **WHEN** o usuário troca de aba enquanto há texto não confirmado
- **THEN** a edição é encerrada e a omnibox exibe a URL confirmada da nova aba ativa

### Requirement: Controles e atalhos refletem a navegação ativa
Os controles voltar, avançar, recarregar/parar e home SHALL operar somente sobre a aba ativa, SHALL refletir sua disponibilidade atual e SHALL compartilhar os mesmos comandos dos atalhos equivalentes sem dupla execução.

#### Scenario: Histórico indisponível
- **WHEN** a aba ativa não pode voltar ou avançar
- **THEN** o controle correspondente fica indisponível e sua ativação não altera a página

#### Scenario: Parar carregamento
- **WHEN** a aba ativa está carregando e o usuário aciona o controle de parar
- **THEN** o carregamento atual é interrompido e o controle retorna ao estado de recarregar

#### Scenario: Página inicial
- **WHEN** o usuário aciona home
- **THEN** a aba ativa navega para o destino inicial configurado

#### Scenario: Atalho capturado em conteúdo web
- **WHEN** um atalho reservado de navegação é pressionado com foco no conteúdo da página
- **THEN** o navegador executa a ação exatamente uma vez

### Requirement: Identidade e segurança da origem
A omnibox SHALL distinguir páginas HTTPS, páginas sem transporte seguro, páginas internas e estados de certificado inválido, exibindo a origem efetiva sem afirmar segurança apenas pela aparência do texto.

#### Scenario: Página HTTPS válida
- **WHEN** a aba ativa conclui navegação HTTPS sem erro de certificado
- **THEN** a omnibox apresenta a origem como conexão segura

#### Scenario: Certificado inválido
- **WHEN** a navegação encontra um erro de certificado não aprovado
- **THEN** a omnibox apresenta o estado de certificado inválido e não mostra a página como segura

#### Scenario: Página interna
- **WHEN** a aba ativa exibe uma página interna do navegador
- **THEN** a omnibox identifica o contexto interno sem simulá-lo como origem web

### Requirement: Falhas de navegação são estados explícitos
Falhas de DNS, rede, offline, timeout e TLS SHALL produzir um estado de erro associado à tentativa que falhou, com opção de tentar novamente, sem manter indicador de carregamento ou sugerir sucesso.

#### Scenario: Falha no documento principal
- **WHEN** a navegação do frame principal falha
- **THEN** a aba exibe um erro apropriado, a omnibox preserva o destino tentado e o estado de loading termina

#### Scenario: Falha de subrecurso
- **WHEN** somente um subrecurso da página falha
- **THEN** o navegador não substitui o documento principal por uma página de erro

#### Scenario: Tentar novamente
- **WHEN** o usuário aciona tentar novamente em um erro de navegação
- **THEN** o navegador repete a tentativa para o destino original na mesma aba
