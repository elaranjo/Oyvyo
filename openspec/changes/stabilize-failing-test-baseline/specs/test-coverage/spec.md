## ADDED Requirements

### Requirement: Reconciliação rastreável da baseline de testes
A baseline de testes SHALL identificar revisão, ambiente, comandos, falhas e resolução de cada caso observado, distinguindo regressão, teste ou fixture desatualizada, instabilidade e ambiente. Uma falha SHALL NOT ser encerrada apenas porque desapareceu sem reprodução ou explicação adequada; uma causa inconclusiva SHALL permanecer explícita.

#### Scenario: Contrato alterado
- **WHEN** uma asserção diverge do contrato vigente
- **THEN** a resolução verifica o contrato e preserva as verificações de comportamento subsequentes em vez de remover cobertura apenas para obter aprovação

#### Scenario: Teste instável
- **WHEN** um teste falha na suíte e passa isoladamente
- **THEN** a investigação verifica ordem, concorrência e recursos compartilhados e demonstra estabilidade sob a configuração pertinente antes de encerrá-lo

### Requirement: Garantias críticas preservadas na estabilização
As verificações de autorização, cancelamento, privacidade, atualização de observação, evidência visual, revisão independente, recuperação e proveniência SHALL exercitar o caminho e a consequência pretendidos. Fixtures sintéticas SHALL satisfazer os contratos atuais sem representar uma validação real de provider, assinatura ou release.

#### Scenario: Revisão independente antecede recuperação
- **WHEN** um cenário de recuperação requer revisão independente
- **THEN** sua fixture fornece respostas coerentes com os contratos de revisão e o teste verifica a consequência específica de recuperação, entrega ou retenção

#### Scenario: Evidência visual temporária
- **WHEN** uma imagem é enviada e posteriormente eliminada da memória transitória
- **THEN** o teste verifica o conteúdo no momento do envio e também a eliminação, sem exigir retenção indevida após a chamada

#### Scenario: Auditoria e proveniência
- **WHEN** referências de baseline ou evidência de candidato são validadas
- **THEN** os vínculos e conteúdo são conferidos e um hash atualizado por si só não é considerado prova de integridade ou autorização de publicação

### Requirement: Execução completa verificável
O projeto SHALL executar a suíte Vitest completa com a versão de Node fixada e os testes Rust do workspace com lockfile, registrando resultados e testes ignorados. Uma falha SHALL manter a baseline não concluída; aprovação local SHALL NOT ser apresentada como aceitação de produção ou comprovação multiplataforma.

#### Scenario: Falha após correção
- **WHEN** qualquer teste obrigatório da suíte executada falha
- **THEN** a baseline permanece pendente e o resultado e causa conhecida são registrados

#### Scenario: Suítes locais aprovadas
- **WHEN** as suítes obrigatórias terminam sem falhas
- **THEN** a evidência registra revisão, versões, comandos, totais e ignorados e limita a conclusão ao ambiente executado
