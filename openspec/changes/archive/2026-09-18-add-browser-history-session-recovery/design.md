## Context

O estado de abas reside no processo principal, enquanto o importador já lê histórico Chromium e a UI atualmente conserva apenas bookmarks. `add-browser-profiles-default-settings` é owner do `ProfileContext`, da fábrica de stores por perfil e do schema/resolução das preferências de startup. Esta mudança consome essas fundações para criar os stores de domínio de histórico e sessão, preservando responsividade, isolamento e tolerância a crash. Veja `proposal.md` e os deltas de `browser-history`, `session-recovery`, `browser-import` e `tab-management`.

## Goals / Non-Goals

**Goals:**

- Definir fontes de verdade de histórico e snapshots no processo principal, sempre dentro do store fornecido pelo `ProfileContext`.
- Separar registros de visitas, estado restaurável e abas fechadas, com políticas próprias de retenção.
- Garantir escrita atômica, migração versionada, importação idempotente e fallback seguro.
- Expor à UI consultas e comandos paginados e validados que derivam o perfil do remetente, sem acesso direto ao armazenamento.

**Non-Goals:**

- Sincronizar histórico ou sessões entre dispositivos.
- Persistir o estado interno completo de páginas, formulários ou pilha Chromium de back/forward.
- Definir a implementação de modo privado além dos hooks necessários para nunca persistir seus dados.
- Fazer do histórico um mecanismo de telemetria.
- Criar `ProfileContext`, fábrica de stores, schema de browser settings ou UI de preferência de startup.

## Decisions

### Os serviços usarão a fundação de stores do `ProfileContext`

Histórico e metadados de sessão ficarão em stores de domínio criados pela fábrica do `ProfileContext`. O renderer usará IPC com operações específicas de consulta, exclusão e restauração, e o main derivará o perfil da janela/remetente. Cada domínio terá versão explícita e migrações monotônicas dentro do namespace externo; registros desconhecidos serão rejeitados ou preservados para diagnóstico sanitizado.

Criar um store global paralelo ou aceitar profile ID do renderer foi rejeitado por quebrar a fronteira estabelecida pela fundação de perfis. Persistir em `localStorage` também foi rejeitado porque mistura privilégios e dificulta escrita atômica.

### Session recovery executará, mas não possuirá, a política de startup

`browser-default-settings` fornecerá ao boot uma união validada: `new-tab`, `home-pages[]` com URLs já normalizadas ou `restore`. O orquestrador desta mudança executará o modo para o `ProfileContext`: delega `new-tab` ao destino interno compartilhado, abre as home pages na ordem ou carrega o snapshot. Ausência/incompatibilidade usa `new-tab` em memória e não regrava settings.

Persistir outra cópia da preferência ou construir UI própria foi rejeitado por criar duas fontes de verdade.

### Histórico e sessão usarão modelos separados

Visitas serão entidades agregáveis por URL normalizada e tempo, com índice por data e texto pesquisável. Snapshots terão janelas, abas, ordem, ativa e versão, enquanto abas fechadas formarão um log limitado separado. A separação permite limpar histórico sem corromper uma sessão aberta e aplicar retenções diferentes.

Um único documento contendo tudo foi rejeitado por amplificar escritas, contenção e risco de corrupção.

### A captura de visitas ocorrerá apenas em commits de navegação principal

O pipeline ouvirá navegações confirmadas no main frame, normalizará URLs, eliminará credenciais e classificará transições. Atualizações de título posteriores poderão enriquecer a entrada sem criar nova visita. Esquemas internos, erro, devtools e partições privadas serão filtrados antes da fila de persistência.

Capturar no submit da omnibox foi rejeitado porque registraria falhas, redirecionamentos intermediários e navegações iniciadas por páginas de forma incorreta.

### Snapshots serão debounced e gravados atomicamente

Mudanças relevantes marcarão o estado como dirty. Um debounce curto combinará eventos sucessivos, e encerramento limpo solicitará flush com prazo limitado. Cada gravação produzirá nova versão temporária validada antes de substituir o snapshot anterior; um marcador separado registrará encerramento limpo. No boot, o loader selecionará o snapshot válido mais recente e nunca o substituirá antes da escolha de recuperação.

Gravar sincronicamente a cada evento foi rejeitado pelo custo no main thread. Gravar somente no encerramento foi rejeitado porque não resiste a crash.

### Importação será uma transação lógica idempotente

O importador converterá timestamps e URLs para o modelo canônico e enviará lotes ao store. Uma chave de deduplicação baseada em origem normalizada e janela temporal evitará duplicação; contagens e extremos temporais serão mesclados. O resultado terá adicionados, mesclados, ignorados e erros parciais.

Descartar histórico após retorná-lo à UI foi rejeitado porque mantém a lacuna atual; substituir todo o histórico local também foi rejeitado por destruir navegações próprias.

### APIs de consulta serão paginadas e exclusões invalidarão derivados

Pesquisa e listagem aceitarão cursor, período e texto limitado. Exclusões ocorrerão no main process e invalidarão sugestões/cache derivados. A UI receberá confirmação somente depois do commit. Limpeza total poderá também remover abas fechadas conforme a escolha de dados relacionados, mas não fechará abas abertas.

Carregar todo o histórico no renderer foi rejeitado por consumo de memória e exposição excessiva.

## Risks / Trade-offs

- [Eventos de navegação podem duplicar visitas] → Normalizar no ponto central e testar redirects, reload, SPA e back/forward com regras explícitas.
- [Flush no encerramento pode exceder o tempo disponível] → Manter snapshots incrementais e tratar o flush final como melhoria, não única proteção.
- [Migração ou corrupção impede leitura] → Validar antes de promover, preservar o último snapshot bom e iniciar com fallback seguro.
- [Pesquisa de alto volume degrada a UI] → Índices, paginação e limites de retenção; operações pesadas fora do caminho crítico da navegação.
- [Importação amplia dados sensíveis locais] → Consentimento explícito, resumo antes/depois e integração com exclusão/retention.
- [URLs podem conter tokens] → Sanitizar userinfo e parâmetros conhecidos como sensíveis antes de persistir, com testes de regressão.

## Migration Plan

1. Confirmar a disponibilidade de `ProfileContext`, factory de stores e resolução de startup de `add-browser-profiles-default-settings`.
2. Introduzir stores de domínio vazios, schemas iniciais, validadores e migrações sem ativar captura.
3. Conectar serialização de tabs e snapshots atômicos por perfil; validar restauração sem possuir a preferência.
4. Ativar captura de histórico e APIs paginadas por perfil, mantendo navegação independente de falhas de persistência.
5. Integrar o histórico importado e validar idempotência em perfis de teste.
6. Entregar UI de histórico e exclusão; a UI de startup permanece com `browser-default-settings`.
7. Ativar recuperação de crash e execução dos três modos após testes de corrupção e encerramento forçado.

Rollback: desabilitar captura/restauração e manter arquivos versionados intactos para retorno à versão nova; versões antigas devem ignorar o store desconhecido em vez de sobrescrevê-lo.
