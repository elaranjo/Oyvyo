## Purpose

Define uma camada local e opcional de decisões tipadas para bifurcações rápidas do agente, com resultados probabilísticos validados, limites de autoridade e fallback compatível com o fluxo existente.

## ADDED Requirements

### Requirement: Instruções operacionais em inglês
O contrato do Laya SHALL exigir que toda instrução operacional enviada nas perguntas declare o idioma `en`. Perguntas sem essa declaração ou com idioma diferente SHALL ser rejeitadas antes da inferência.

#### Scenario: Instrução em inglês
- **WHEN** o gate envia uma pergunta com `instructionLanguage: 'en'`
- **THEN** o adaptador pode encaminhá-la ao checkpoint inglês

#### Scenario: Instrução em português
- **WHEN** uma integração tenta enviar uma instrução operacional com idioma `pt-BR`
- **THEN** a validação rejeita a requisição e nenhum token é enviado ao Laya

### Requirement: Contrato de decisão tipada separado do modelo generativo
O sistema SHALL expor um contrato de decisão que aceite estado textual ou estruturado limitado, uma ou mais perguntas tipadas e opções fechadas, e SHALL retornar respostas `choice`, `score` ou `noul` acompanhadas de probabilidades, confiança, identificação do modelo e duração da inferência. Esse contrato SHALL permanecer separado de `ModelClient` e não SHALL oferecer geração de texto, planejamento ou visão.

#### Scenario: Escolha entre ramos conhecidos
- **WHEN** o runtime envia uma pergunta `choice` com um conjunto fechado de ramos de controle
- **THEN** recebe exatamente uma opção pertencente ao conjunto, a distribuição de probabilidades e a confiança normalizada

#### Scenario: Resposta fora do contrato
- **WHEN** o backend retorna uma opção desconhecida, probabilidade inválida, campos ausentes ou payload incompatível
- **THEN** o sistema rejeita a decisão como inválida e não a converte em comando de navegador

### Requirement: Ativação opcional e lifecycle local
O modelo de decisão SHALL permanecer desativado por padrão até que o usuário o habilite. O sistema SHALL informar disponibilidade, variante, versão, estado de download, inicialização e erro, e SHALL carregar os artefatos somente sob demanda. Downloads SHALL exibir progresso, aceitar cancelamento, usar cache local e verificar integridade antes do carregamento.

#### Scenario: Navegador iniciado sem Laya habilitado
- **WHEN** o usuário inicia o navegador com a integração desativada
- **THEN** nenhum artefato do Laya é carregado e o agente preserva o comportamento anterior

#### Scenario: Primeira ativação
- **WHEN** o usuário habilita o Laya e os artefatos ainda não existem no cache
- **THEN** o sistema solicita ou inicia o download de forma explícita, apresenta progresso e somente marca o backend como disponível após verificar e carregar os artefatos

#### Scenario: Artefato inválido
- **WHEN** a verificação de integridade do artefato falha
- **THEN** o modelo não é carregado, o erro fica visível e o fluxo atual do agente continua disponível

### Requirement: Gating por confiança e fallback compatível
Cada ponto de integração SHALL definir opções permitidas, timeout e limiar mínimo de confiança. Timeout, indisponibilidade, cancelamento, resposta inválida ou confiança abaixo do limiar SHALL produzir `defer`, devolvendo a decisão ao fluxo preexistente sem encerrar a tarefa ou fabricar sucesso.

#### Scenario: Decisão válida e suficientemente confiante
- **WHEN** o modelo retorna uma opção permitida dentro do prazo e acima do limiar configurado
- **THEN** o runtime pode usar a opção como decisão de controle de fluxo antes da validação e autorização normais

#### Scenario: Baixa confiança
- **WHEN** a confiança fica abaixo do limiar do ponto de integração
- **THEN** o resultado efetivo é `defer` e o runtime segue o caminho legado correspondente

#### Scenario: Backend indisponível durante uma tarefa
- **WHEN** o backend falha, é descarregado ou excede o timeout no meio do loop
- **THEN** a rodada continua pelo comportamento anterior e registra o fallback sem repetir automaticamente ações mutáveis

### Requirement: Limites de autoridade e minimização de dados
O modelo de decisão SHALL receber somente o estado mínimo necessário para a pergunta atual e não SHALL receber screenshots, credenciais, valores de campos sensíveis ou o histórico bruto completo. Sua saída não SHALL criar comandos, aprovar permissões, reduzir a classificação de risco, substituir negações determinísticas ou confirmar sucesso sem evidência do runtime.

#### Scenario: Ação sensível selecionada pelo planejador
- **WHEN** uma ação sensível alcança o gate de decisão
- **THEN** qualquer decisão do modelo permanece sujeita à política determinística e à confirmação do usuário

#### Scenario: Estado contém dados sensíveis
- **WHEN** o contexto disponível inclui credenciais ou valores marcados como sensíveis
- **THEN** esses valores são removidos ou substituídos antes da inferência local

#### Scenario: Modelo sugere opção não autorizada
- **WHEN** a saída tenta introduzir um comando ou contornar um ramo proibido
- **THEN** o sistema rejeita a saída e usa `defer`

### Requirement: Operação em shadow mode e observabilidade segura
O sistema SHALL oferecer `off`, `shadow` e `active`. Em `shadow`, decisões SHALL ser calculadas e registradas para avaliação, mas não SHALL alterar o controle de fluxo. Eventos SHALL incluir ponto de decisão, opção escolhida, confiança, duração, variante, resultado efetivo e motivo de fallback, sem persistir estado bruto, conteúdo de página ou dados sensíveis.

#### Scenario: Avaliação em shadow mode
- **WHEN** o modelo está em `shadow`
- **THEN** o runtime executa o caminho legado, compara o resultado do modelo sem aplicá-lo e emite telemetria sanitizada

#### Scenario: Operação ativa
- **WHEN** o modelo está em `active` e produz decisão válida acima do limiar
- **THEN** o runtime aplica o ramo permitido e registra que a decisão teve efeito

#### Scenario: Diagnóstico sem exposição de conteúdo
- **WHEN** o usuário ou os testes consultam o diagnóstico do backend
- **THEN** recebem status, versão, métricas agregadas e códigos de erro sem o texto enviado ao modelo
