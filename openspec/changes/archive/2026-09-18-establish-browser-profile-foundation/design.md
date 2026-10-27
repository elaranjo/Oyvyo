## Context

O runtime atual mantém janela, mapa de abas e settings globais. Changes de histórico, permissões, downloads, credenciais e preferências precisam de isolamento, mas não podem depender entre si para descobrir o perfil. `restore-browser-security-boundaries` é pré-requisito porque partições só são uma fronteira válida com SOP, TLS, sandbox e IPC confiáveis restabelecidos. Veja `proposal.md` e `specs/browser-profile-foundation/spec.md`.

## Goals / Non-Goals

**Goals:**

- Criar um núcleo sem dependências de features de produto.
- Fazer identidade de perfil acompanhar toda criação de contexto confiável.
- Dar a cada feature uma forma única, versionada e testável de persistir por perfil.
- Tornar upgrade de estado global recuperável e idempotente.

**Non-Goals:**

- Implementar seletor, dialogs ou configurações visíveis de perfil.
- Definir schemas de histórico, favoritos, permissões, downloads ou credenciais.
- Sincronizar perfis, criar modo privado ou mesclar dados entre identidades.
- Definir página inicial, busca, downloads ou outras preferências de produto.

## Decisions

### Foundation abaixo das features consumidoras

O módulo exportará somente registry, `ProfileContext`, window-context registry, partition resolver, storage factory e autorização IPC. Features registram seu tipo de store e versão por uma interface, mas a foundation não importa módulos consumidores.

Alternativa considerada: migrar cada domínio diretamente na foundation criaria ciclos e obrigaria o núcleo a mudar sempre que uma feature fosse adicionada.

### IDs opacos como única identidade persistente

O registry global mínimo contém ID aleatório, nome, timestamps, status e versões. Diretórios e partições derivam exclusivamente do ID após validação estrita. O nome é dado de apresentação e pode colidir conforme a política futura da UI sem afetar isolamento.

### ProfileContext originado no processo principal

Uma janela recebe `ProfileContext` imutável na criação. O `webContents` da chrome, views, tabs e popups são registrados sob esse contexto. APIs internas recebem o contexto ou o resolvem a partir de um owner confiável; não consultam um singleton de perfil ativo.

### Partição resolvida por função total e não configurável

Um resolver transforma somente IDs validados em `persist:` namespaces. Nenhuma API pública aceita string de partição. Todo construtor de conteúdo web exige contexto antes de criar `webPreferences`/session.

### Storage factory com manifesto de schemas

Cada consumidor declara `storeKind`, versão atual e função de migração. A factory retorna handle preso ao perfil e usa escrita atômica. Versões futuras demais, arquivos corrompidos e checkpoints incompletos falham explicitamente. O caminho físico não cruza IPC.

### Migração coordenada, lógica de domínio fornecida pelo consumidor

O coordenador cria `Default`, descobre adaptadores registrados, executa cópia e validação por checkpoint e só finaliza quando os domínios obrigatórios disponíveis concluem. Features ausentes não são simuladas; seu legado permanece preservado para migração quando instaladas. Reexecução usa chaves estáveis para evitar duplicação.

### IPC usa sender como principal

Handlers profile-scoped resolvem `event.sender` no window-context registry e fornecem o `ProfileContext` internamente. IDs de perfil em payloads são identificadores de seleção apenas em APIs administrativas autorizadas, nunca autoridade para ler/gravar um store. Erros são uniformes para evitar enumeração.

### Exclusão preparada, não executada pela foundation inicial

O registry suporta status `pending-deletion` e a factory pode fechar handles/listar recursos. A política visível e a orquestração de exclusão pertencem a `add-browser-profiles-default-settings`; a foundation fornece primitives determinísticas para essa change.

## Risks / Trade-offs

- [Um construtor de BrowserView ignora o contexto] → Centralizar factories de conteúdo e adicionar teste que falha ao criar view sem profile/partition.
- [Consumer registra schema tarde demais para migração] → Fase explícita de registro antes do bootstrap de perfis e manifesto verificável em teste.
- [Falha parcial deixa Default incoerente] → Checkpoints por domínio, cópia antes de marcação e bloqueio de uso até validação obrigatória.
- [Sender registry fica obsoleto após destruição] → Remover bindings em eventos de lifecycle e rejeitar `webContents` destruído.
- [Registry global vira novo ponto de corrupção] → Escrita atômica, versão, backup anterior mínimo e validação completa antes de swap.

## Migration Plan

1. Depender de `restore-browser-security-boundaries` e bloquear rollout se seus invariantes não estiverem ativos.
2. Introduzir registry, schemas, partition resolver e storage factory sem mudar UX.
3. Registrar a janela atual no `Default` e fazer novas tabs/views herdarem o contexto.
4. Adaptar IPC e serviços existentes para resolver contexto do owner/sender.
5. Registrar adaptadores dos stores legados presentes e executar migração por cópia/checkpoint.
6. Validar duas janelas/perfis concorrentes antes de liberar features consumidoras.

Rollback: manter leitura do estado legado enquanto a migração não atravessar uma versão validada; desativar múltiplos perfis e abrir `Default` sem recombinar dados. Nunca apagar origem durante rollback.
