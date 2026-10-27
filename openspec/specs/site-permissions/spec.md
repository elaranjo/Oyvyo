# site-permissions Specification

## Purpose

Permite que pessoas decidam, revisem e revoguem capacidades sensíveis solicitadas por sites, com decisões vinculadas à origem e separadas do controle do agente.

## Requirements

### Requirement: Política de permissão deny-by-default
O navegador SHALL avaliar toda solicitação de capacidade sensível por origem, tipo, contexto, segurança da conexão e gesto do usuário quando exigido. Solicitações inválidas, de origem opaca ou sem pré-condições MUST ser negadas sem criar decisão persistente.

#### Scenario: Origem válida solicita capacidade
- **WHEN** uma origem HTTPS válida solicita uma permissão suportada com as pré-condições necessárias
- **THEN** o navegador consulta decisão existente ou apresenta prompt ao usuário

#### Scenario: Origem inválida ou opaca
- **WHEN** uma origem inválida, opaca ou não confiável solicita capacidade sensível
- **THEN** a solicitação é negada e nenhuma regra durável é criada

#### Scenario: Gesto obrigatório ausente
- **WHEN** uma permissão exige gesto recente e o site solicita sem esse gesto
- **THEN** a solicitação é negada sem interromper a navegação

### Requirement: Prompt por origem e capacidade
Quando não houver decisão aplicável, o navegador SHALL mostrar a origem solicitante, a capacidade e as opções permitir uma vez, permitir sempre e bloquear. O prompt MUST permanecer associado à aba e solicitação corretas e não pode ser imitado por conteúdo da página.

#### Scenario: Permitir uma vez
- **WHEN** o usuário escolhe permitir uma vez
- **THEN** a solicitação atual é concedida sem criar permissão durável para nova sessão ou nova solicitação independente

#### Scenario: Permitir sempre
- **WHEN** o usuário escolhe permitir sempre para uma origem elegível
- **THEN** a capacidade é concedida e a decisão durável é aplicada a solicitações futuras da mesma origem

#### Scenario: Bloquear
- **WHEN** o usuário escolhe bloquear
- **THEN** a solicitação é negada e solicitações futuras correspondentes seguem a decisão até sua revogação

#### Scenario: Aba solicitante é fechada
- **WHEN** a aba ou documento que originou um prompt deixa de existir antes da decisão
- **THEN** a solicitação pendente é negada e o prompt é descartado

### Requirement: Escopo estrito de decisões
Decisões SHALL ser indexadas por origem exata, partição, capacidade e contexto de persistência. Uma decisão para um site MUST NOT conceder acesso a subdomínio, porta, esquema, partição ou agente diferente.

#### Scenario: Outra origem solicita a mesma capacidade
- **WHEN** uma origem diferente solicita uma capacidade permitida para o site atual
- **THEN** a decisão existente não é reutilizada

#### Scenario: Permissão do agente existente
- **WHEN** o agente possui autorização para uma ação equivalente
- **THEN** essa autorização não concede permissão à página e não suprime o prompt do site

#### Scenario: Contexto privado
- **WHEN** uma decisão é tomada em janela privada
- **THEN** ela vale no máximo durante o ciclo de vida da partição privada e não é gravada no store durável

### Requirement: Revisão e revogação de permissões
O usuário SHALL poder consultar permissões no painel do site atual e em uma superfície global, alterar ou revogar decisões e ver a alteração aplicada a novas solicitações imediatamente.

#### Scenario: Abrir painel do site
- **WHEN** o usuário abre controles do site atual
- **THEN** vê capacidades concedidas, bloqueadas e temporárias da origem ativa

#### Scenario: Revogar permissão persistente
- **WHEN** o usuário revoga uma capacidade permitida
- **THEN** a regra durável é removida e a próxima solicitação volta à política padrão

#### Scenario: Revogar acesso em uso
- **WHEN** o usuário revoga câmera, microfone ou outra capacidade ativa
- **THEN** o navegador interrompe ou solicita ao conteúdo interromper o acesso conforme suporte da plataforma e impede novas concessões

### Requirement: Cobertura inicial de capacidades
O sistema SHALL tratar no mínimo câmera, microfone, localização, notificações e clipboard pelas mesmas regras de origem, persistência e revogação, respeitando diferenças de gesto e suporte da plataforma.

#### Scenario: Capacidade suportada
- **WHEN** um site solicita uma das capacidades cobertas
- **THEN** a solicitação passa pelo mecanismo central e produz decisão auditável sem registrar conteúdo capturado

#### Scenario: Capacidade desconhecida
- **WHEN** um site solicita uma capacidade não reconhecida
- **THEN** a solicitação é negada por padrão e registrada apenas como diagnóstico não sensível

### Requirement: Diagnóstico sem conteúdo sensível
O navegador SHALL registrar eventos operacionais de solicitação e decisão suficientes para diagnóstico, mas MUST NOT registrar áudio, vídeo, localização precisa, conteúdo do clipboard ou payload da página.

#### Scenario: Decisão registrada
- **WHEN** uma solicitação é permitida ou negada
- **THEN** o diagnóstico contém tipo, resultado, timestamp e origem sanitizada sem o conteúdo protegido
