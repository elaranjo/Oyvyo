# internal-page-registry Specification

## Purpose
Fornece uma fundação única e restritiva para páginas internas do navegador, evitando que cada feature invente scheme, roteamento, CSP ou privilégios próprios.

## Requirements

### Requirement: Scheme interno registrado antes da inicialização
O navegador SHALL registrar um scheme interno privilegiado antes de criar sessões ou conteúdo web e SHALL distinguir suas origens de páginas HTTP, HTTPS, arquivos locais e conteúdo não confiável.

#### Scenario: Página interna conhecida
- **WHEN** uma aba navega para uma rota interna registrada
- **THEN** o navegador serve somente o recurso empacotado associado sob a origem interna esperada

#### Scenario: Scheme não registrado a tempo
- **WHEN** a inicialização não consegue registrar o scheme interno antes da criação de conteúdo
- **THEN** a aplicação falha de forma segura ou desabilita páginas internas sem recorrer a `file://` ou servidor local

### Requirement: Roteamento fechado por identificador
O registro SHALL aceitar somente páginas e rotas declaradas em uma allowlist do processo principal. Rotas desconhecidas, traversal, parâmetros de arquivo ou tentativas de mapear caminhos arbitrários MUST ser rejeitados.

#### Scenario: Rota permitida
- **WHEN** uma URL interna usa identificador e parâmetros validados de uma página registrada
- **THEN** o roteador entrega o entrypoint empacotado correspondente

#### Scenario: Rota desconhecida ou traversal
- **WHEN** uma URL interna contém página desconhecida, segmento `..` ou caminho de arquivo arbitrário
- **THEN** o roteador retorna falha interna segura sem ler recursos fora da allowlist

### Requirement: Política de segurança por página
Cada página registrada SHALL declarar CSP estrita, permissões de navegação, capacidades de rede e política de abertura externa. Scripts inline não autorizados, execução remota e navegação privilegiada implícita MUST ser bloqueados.

#### Scenario: Documento interno carregado
- **WHEN** uma página interna registrada é servida
- **THEN** sua resposta aplica a CSP declarada e somente assets empacotados permitidos podem executar

#### Scenario: Conteúdo tenta executar script não permitido
- **WHEN** dados exibidos em erro TLS, reader mode ou nova aba contêm markup ou script não confiável
- **THEN** o conteúdo é tratado como dados e não obtém execução no contexto interno

### Requirement: Preload allowlist e API mínima
O registro SHALL associar cada página interna a nenhum preload ou a um preload dedicado allowlisted com API específica. Uma página interna MUST NOT herdar a ponte geral do navegador nem escolher seu próprio preload.

#### Scenario: Página sem privilégios
- **WHEN** uma página registrada não declara capacidades privilegiadas
- **THEN** ela carrega sem preload e sem acesso a Node.js, Electron ou IPC

#### Scenario: Página com preload dedicado
- **WHEN** uma página registrada declara um preload allowlisted
- **THEN** somente os métodos enumerados para aquela página ficam disponíveis e o main process valida origem e remetente

### Requirement: Consumidores compartilhados do registro
Erros TLS SHALL usar o registro nesta mudança, e as implementações de nova aba e reader mode SHALL registrar suas páginas pela mesma fundação em vez de criar schemes ou roteadores paralelos.

#### Scenario: Erro TLS renderizado
- **WHEN** uma navegação é bloqueada por certificado inválido
- **THEN** a superfície de erro é aberta como página interna registrada com CSP e preload dedicados

#### Scenario: Feature registra nova página
- **WHEN** nova aba ou reader mode adiciona sua superfície interna
- **THEN** a página declara rota, CSP, preload e política de navegação no registro comum
