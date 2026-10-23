## Purpose

Estabelecer responsividade observável e uso estável de recursos para sessões comuns do navegador distribuído, com medições reproduzíveis e proteção de dados do usuário.

## ADDED Requirements

### Requirement: Renderer de produção usa artefatos de produção

O instalador SHALL incluir renderer otimizado para produção, sem build de desenvolvimento de bibliotecas, e SHALL distribuir apenas sourcemaps aprovados para diagnóstico, preservando depuração segura fora do pacote público.

#### Scenario: Inspeção do instalador
- **WHEN** o release é extraído para inspeção
- **THEN** seus bundles não contêm React development e seu tamanho e recursos são comparados a um orçamento registrado

### Requirement: Sessões comuns permanecem responsivas e estáveis

O navegador SHALL medir e respeitar orçamentos publicados de inicialização, interação p50/p95, CPU e memória em cargas de 5, 15 e 30 abas, idle, reprodução de vídeo/chamada e uso prolongado, na matriz de hardware/plataforma definida para o release.

#### Scenario: Sessão comum com abas
- **WHEN** a pessoa abre e alterna entre abas de cenários representativos no instalador
- **THEN** a interface responde dentro do orçamento da plataforma e sem interrupções prolongadas atribuíveis ao processo principal

#### Scenario: Fecha abas após uso prolongado
- **WHEN** várias abas são fechadas depois de navegação e mídia
- **THEN** views, capturas e assinaturas que lhes pertenciam deixam de ocupar recursos após janela de estabilização definida

### Requirement: Benchmarks não expõem dados de navegação

Coleta de desempenho SHALL usar fixtures locais ou métricas agregadas sem URLs, conteúdo de página, credenciais, cookies ou dados de perfil e MUST identificar versão, hardware, metodologia e variação.

#### Scenario: Comparação entre versões
- **WHEN** um benchmark detecta regressão acima do limite
- **THEN** o relatório apresenta cenário, p50/p95, memória/CPU, baseline e dispersão sem expor histórico real do usuário
