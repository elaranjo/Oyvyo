## Purpose

Dar a quem mantém e a quem clona o Oyvyo uma forma verificável de reconhecer a revisão preparada para colaboração pública e reproduzir suas verificações.

## ADDED Requirements

### Requirement: Conteúdo e histórico do candidato público

O candidato SHALL identificar as referências Git destinadas à abertura e permitir a revisão dos arquivos alcançáveis por elas. Evidências públicas SHALL ter finalidade declarada, origem revisada e consumidor identificável. Perfis completos, armazenamento de sessões, caches de execução, executáveis de diagnóstico e credenciais reais SHALL ficar fora do conteúdo público.

#### Scenario: Evidência preservada
- **WHEN** uma evidência é exigida por um teste ou documento vigente
- **THEN** um clone contém uma fixture sintética revisada ou um resumo rastreável e instruções para reproduzir a verificação sem dados privados.

#### Scenario: Arquivo removido do topo mas alcançável por uma tag ou commit
- **WHEN** a inspeção encontra material excluído ainda alcançável por uma referência candidata
- **THEN** o candidato permanece pendente até que o conjunto efetivamente destinado à abertura passe pela mesma inspeção.

### Requirement: Entrada de um colaborador

A documentação pública SHALL descrever a configuração de modelos aceita pelo código distribuído, as ferramentas e verificações de desenvolvimento, o fluxo de contribuição e um canal privado de segurança confirmado pelo mantenedor.

#### Scenario: Primeiro clone
- **WHEN** um colaborador segue o caminho documentado com as ferramentas suportadas
- **THEN** consegue instalar, compilar e encontrar os comandos de testes, sem preparar um runtime rejeitado pelo empacotador.

#### Scenario: Primeiro relato de segurança
- **WHEN** o colaborador consulta as instruções de segurança
- **THEN** encontra um destino privado válido e orientação para omitir dados sensíveis de issues públicas.

### Requirement: Aceite de uma revisão identificada

O aceite de abertura SHALL vincular uma revisão e as referências revisadas a evidências de instalação, compilação, tipagem, lint e suítes TypeScript e Rust. O fluxo de contribuição SHALL acionar as verificações obrigatórias nas branches e nos destinos de PR documentados.

#### Scenario: Falha intermitente ou evidência de outra revisão
- **WHEN** uma verificação obrigatória falha ou a evidência corresponde a outra revisão
- **THEN** o registro informa a pendência. Uma repetição verde isolada não qualifica o candidato que falhou.

#### Scenario: Candidato qualificado
- **WHEN** o conteúdo e o histórico passaram por revisão e os comandos obrigatórios tiveram sucesso em clone limpo do mesmo commit
- **THEN** o mantenedor recebe SHA, referências, ambiente, resultados, testes ignorados e alcance das verificações de CI para decidir sobre a abertura independentemente das refatorações posteriores.
