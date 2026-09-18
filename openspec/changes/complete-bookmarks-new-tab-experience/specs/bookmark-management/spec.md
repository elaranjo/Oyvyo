## Purpose

Fornece uma experiência persistente e acessível para salvar, localizar, organizar, importar, exportar e abrir favoritos em toda a interface do navegador.

## ADDED Requirements

### Requirement: Favoritar a página atual pela omnibox
O navegador SHALL permitir criar, editar e remover o favorito correspondente à URL confirmada da aba ativa, com estado visual consistente e operação idempotente.

#### Scenario: Salvar página atual
- **WHEN** o usuário aciona a estrela em uma página ainda não favoritada e confirma título e pasta
- **THEN** um único favorito é salvo e a estrela passa ao estado ativo

#### Scenario: Editar favorito existente
- **WHEN** o usuário aciona a estrela de uma página já favoritada e altera título ou pasta
- **THEN** o favorito existente é atualizado sem criar duplicata

#### Scenario: Remover pela estrela
- **WHEN** o usuário escolhe remover no editor de um favorito existente
- **THEN** o item é removido e a estrela volta ao estado inativo

#### Scenario: Página não favorável
- **WHEN** a aba ativa não possui uma URL persistível, como uma página de erro transitória
- **THEN** a ação de favoritar fica indisponível e nenhum item é criado

### Requirement: Gerenciamento completo de favoritos
O navegador SHALL oferecer uma interface para pesquisar, criar, renomear, mover, reordenar e excluir favoritos e pastas hierárquicas, preservando a ordem definida pelo usuário.

#### Scenario: Pesquisa de favoritos
- **WHEN** o usuário pesquisa por parte do título ou URL
- **THEN** são exibidos os favoritos correspondentes independentemente da pasta em que estejam

#### Scenario: Mover para pasta aninhada
- **WHEN** o usuário move um favorito para uma pasta válida em qualquer nível suportado
- **THEN** o item aparece somente no novo local e mantém seus demais metadados

#### Scenario: Reordenar itens
- **WHEN** o usuário reordena favoritos ou pastas dentro de um contêiner
- **THEN** a nova ordem é persistida e reaparece após reiniciar o navegador

#### Scenario: Excluir pasta não vazia
- **WHEN** o usuário solicita excluir uma pasta que contém itens
- **THEN** o navegador exige confirmação explícita e informa que os descendentes também serão removidos

### Requirement: Barra de favoritos sincronizada e acessível
A barra de favoritos SHALL refletir alterações do store em tempo real, oferecer overflow navegável, suportar reordenação e operações de contexto, e permanecer utilizável por teclado.

#### Scenario: Atualização em outra superfície
- **WHEN** um favorito visível é editado no gerenciador ou pela estrela
- **THEN** a barra atualiza o item sem exigir recarregar a aplicação

#### Scenario: Espaço insuficiente
- **WHEN** os itens não cabem na largura disponível
- **THEN** os excedentes ficam disponíveis em um menu de overflow que preserva pastas e ordem

#### Scenario: Reordenação por arraste
- **WHEN** o usuário arrasta um item para uma posição válida na barra
- **THEN** a nova posição é persistida e anunciada pela interface

#### Scenario: Operação por teclado
- **WHEN** o foco está na barra e o usuário navega ou abre um item pelo teclado
- **THEN** foco, seleção e ativação seguem uma ordem previsível sem exigir mouse

### Requirement: Persistência versionada e migração idempotente
Favoritos e preferências da barra SHALL ser mantidos em um store versionado isolado pelo `ProfileContext` da janela, e dados legados válidos SHALL ser migrados uma única vez para o perfil inicial correto sem perda, duplicação ou leitura cruzada.

#### Scenario: Primeira inicialização com dados legados
- **WHEN** o store versionado ainda não foi inicializado e existem favoritos válidos no armazenamento legado
- **THEN** os dados são migrados, preservando título, URL, pasta e data quando disponíveis

#### Scenario: Migração repetida
- **WHEN** o navegador inicia novamente após uma migração concluída
- **THEN** os mesmos itens não são importados outra vez

#### Scenario: Registro legado inválido
- **WHEN** parte do armazenamento legado está malformada
- **THEN** os registros válidos são preservados, os inválidos são ignorados com relatório e o navegador continua utilizável

#### Scenario: Falha de persistência
- **WHEN** uma mutação não pode ser gravada de forma durável
- **THEN** a interface informa a falha e não confirma um estado que seria perdido ao reiniciar

#### Scenario: Perfis com a mesma URL
- **WHEN** dois perfis distintos salvam favoritos para a mesma URL com títulos diferentes
- **THEN** cada perfil consulta e altera somente sua própria coleção

### Requirement: Importação e exportação portáveis
O gerenciador SHALL importar coleções suportadas com relatório de resultados e deduplicação consistente, e SHALL exportar a hierarquia de favoritos para um formato interoperável.

#### Scenario: Importação com duplicatas
- **WHEN** uma importação contém destinos já armazenados e itens novos
- **THEN** os novos são adicionados, duplicatas equivalentes são ignoradas e as contagens são apresentadas ao usuário

#### Scenario: Exportação bem-sucedida
- **WHEN** o usuário escolhe um destino válido para exportar
- **THEN** o navegador grava um arquivo que preserva títulos, URLs, pastas e ordem da coleção

#### Scenario: Importação cancelada
- **WHEN** o usuário cancela a seleção do arquivo ou perfil
- **THEN** nenhum favorito é alterado e o cancelamento não é reportado como erro
