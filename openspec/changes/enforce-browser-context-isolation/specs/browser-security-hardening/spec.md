## ADDED Requirements

### Requirement: Cada sessão de navegação recebe políticas antes de carregar páginas

Toda sessão usada por uma aba, popup ou janela SHALL receber handlers de permissão, cookie, download e navegação aplicáveis ao seu contexto antes da primeira página; sessão sem política completa MUST falhar fechada.

#### Scenario: Aba em perfil separado
- **WHEN** uma aba usa partição persistente diferente da sessão default
- **THEN** solicitações de permissão, downloads e cookies seguem a política desse perfil e não a sessão default

#### Scenario: Partição privada
- **WHEN** uma janela privada carrega a primeira página e solicita capacidade sensível
- **THEN** os handlers já estão ativos e a decisão não é herdada de sessão comum

### Requirement: Fronteira privilegiada deriva autoridade do remetente

Operações privilegiadas SHALL identificar frame principal autorizado, janela, aba, perfil, partição e origem a partir de objetos confiáveis; identificadores e partições no payload MUST ser tratados como referências a validar, nunca como autorização. Falta ou divergência de contexto MUST resultar em rejeição sem efeito colateral ou divulgação de dados.

#### Scenario: ID de outra janela
- **WHEN** renderer de um perfil envia ID válido de aba ou download de outro perfil
- **THEN** a operação é negada sem revelar se esse ID existe

#### Scenario: Subframe ou renderer não registrado
- **WHEN** o canal privilegiado é invocado por frame não autorizado ou por sender destruído
- **THEN** nenhuma mutação, navegação ou leitura de dados protegidos é executada

#### Scenario: Evento direcionado
- **WHEN** um item muda de estado
- **THEN** somente janelas autorizadas de seu perfil/partição recebem detalhes desse item

### Requirement: Logs de navegação não expõem segredos

Diagnósticos do navegador SHALL remover userinfo e parâmetros/fragmentos sensíveis de URLs de autenticação e popup e MUST omitir dados de contexto privado.

#### Scenario: Callback contém token
- **WHEN** uma página de autenticação ou popup usa URL contendo código ou token
- **THEN** o log conserva apenas dados necessários ao diagnóstico, sem código, token, credencial ou URL privada íntegra
