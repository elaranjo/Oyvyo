## Context

As sessões Electron hospedam conteúdo remoto, mas não existe um serviço central de permissões de site, store de decisões, inventário de dados ou partição privada. As confirmações atuais pertencem ao agente e não podem ser reutilizadas para páginas. A mudança depende das fronteiras de origem, TLS, sandbox e IPC restauradas por `restore-browser-security-boundaries`. Veja `proposal.md` e os deltas de `site-permissions`, `privacy-controls` e `browser-security-hardening`.

## Goals / Non-Goals

**Goals:**

- Aplicar uma política central deny-by-default a permissões de conteúdo, vinculada a origem, partição e capacidade.
- Separar decisões temporárias, duráveis, privadas e permissões do agente.
- Fornecer inventário e limpeza de dados com resultados verificáveis por categoria.
- Criar navegação privada por partição efêmera com bloqueios de persistência em todas as integrações conhecidas.

**Non-Goals:**

- Criar sistema de identidade, perfis sincronizados ou containers persistentes múltiplos.
- Inspecionar ou armazenar conteúdo capturado por câmera, microfone, localização ou clipboard.
- Prometer anonimato de rede, VPN, bloqueio de fingerprinting ou proteção contra o provedor de internet.
- Definir listas remotas de tracking nesta etapa.

## Decisions

### Um broker no main process mediará verificação e solicitação

Cada sessão registrará handlers de check/request que delegam a um broker único. O broker derivará origem efetiva e partição do `webContents`/frame confiável, validará contexto seguro e gesto quando aplicável e consultará regras. Solicitações sem regra serão transformadas em prompts ligados a um request ID, aba e documento; fechamento/navegação invalidará o request.

Permitir que o renderer decida diretamente foi rejeitado porque conteúdo comprometido poderia fabricar origem ou resposta. Handlers ad hoc por permissão foram rejeitados por produzir políticas inconsistentes.

### Decisões usarão chave composta e três durações

A chave será partição + origem canônica + capacidade. Resultados serão `allow-once`, `allow-persistent` ou `block-persistent`; ausência equivale a prompt/deny conforme elegibilidade. `allow-once` ficará vinculado ao request ou documento, não ao site indefinidamente. Partições privadas manterão regras somente em memória.

Conceder por domínio registrável foi rejeitado porque compartilharia acesso entre subdomínios potencialmente independentes. Unificar permissões de site e agente foi rejeitado por misturar sujeitos e expectativas de consentimento.

### Prompts serão chrome UI fora da página

O main process enviará à UI apenas request ID opaco, origem já validada, capacidade e contexto de apresentação. A resposta aceitará opção enumerada e será descartada se request, documento ou aba não forem mais atuais. Apenas origens seguras poderão receber persistência positiva; bloqueios poderão ser persistidos conforme política.

Usar diálogo renderizado dentro da página foi rejeitado por spoofing. Modal global foi rejeitado porque perde associação com aba e prejudica solicitações simultâneas.

### Dados de sites serão operados pelo main process por partição

Um serviço consultará APIs de sessão para construir inventário por origem/categoria. Limpezas receberão origem canônica, período e categorias enumeradas; o serviço traduzirá isso em filtros suportados e retornará sucesso/falha por categoria. Categorias sem granularidade temporal declararão a limitação antes da confirmação.

Expor APIs genéricas de session/storage ao preload foi rejeitado por permitir alcance além da intenção da UI.

### Modo privado será uma partição efêmera por ciclo de sessão privada

Janelas privadas compartilharão uma partição em memória durante um ciclo privado. O contexto será marcado no main process e propagado para histórico, session recovery, downloads e permissions por um identificador não controlado pelo renderer. Sem downloads ativos, fechar a última janela descarta listeners, referências e regras. Com transferências ativas, a chrome exige cancelar ou continuar: continuar converte o contexto em host transitório sem navegação, permissões ou novos downloads; após o último item terminal, a partição e todos os metadados em memória são destruídos. Arquivos concluídos permanecem no destino porque foram explicitamente salvos, mas nunca há registro persistente do download privado.

Usar a partição default e limpar depois foi rejeitado porque uma falha de limpeza causaria vazamento e porque dados comuns poderiam ficar visíveis durante a sessão privada. Criar partição por aba foi rejeitado por quebrar logins entre abas privadas. Cancelar silenciosamente downloads ao fechar ou persistir metadata para continuá-los também foram rejeitados; a escolha explícita com host transitório preserva transferência sem criar histórico.

### Cookies de terceiros começarão como política global explícita

A primeira versão oferecerá allow/block global aplicado no nível da sessão onde o runtime suportar distinção first/third party. A UI explicará que mudar a política não apaga dados existentes. Exceções por site ficam fora desta etapa, mas o modelo de decisão deixará espaço para elas.

### Diagnósticos serão estruturados e redigidos na origem

Eventos conterão categoria, capacidade, resultado e códigos técnicos. URLs completas, valores, coordenadas e conteúdo protegido serão descartados antes do logger. Em modo privado, origem e IDs estáveis não serão registrados.

## Risks / Trade-offs

- [APIs de permissão variam por versão e plataforma] → Tabela explícita de capacidades suportadas e testes por plataforma; desconhecidas sempre negadas.
- [Prompts simultâneos confundem resposta] → IDs opacos, vínculo com documento e fila por aba/capacidade.
- [Revogação nem sempre interrompe stream ativo imediatamente] → Bloquear novas concessões, solicitar encerramento suportado e comunicar limitação quando a plataforma não puder forçar.
- [Limpeza temporal é imprecisa para alguns stores] → Mostrar granularidade real antes da confirmação e nunca declarar precisão inexistente.
- [Partição privada pode vazar por integrações paralelas] → Checklist obrigatório para histórico, sessão, arquivos/metadados de downloads, permissões, logs e import/export, com inspeção dos stores após teardown.
- [Host transitório pode virar sessão privada invisível indefinida] → Proibir navegação/novos itens, expor progresso/cancelamento na chrome e autodestruir no último estado terminal.
- [Bloqueio de cookies terceiros quebra sites] → Preferência reversível, explicação visível e métricas locais sem URL/conteúdo para diagnóstico.

## Migration Plan

1. Depender da conclusão e verificação de `restore-browser-security-boundaries`.
2. Introduzir broker em modo deny-by-default com testes de origem/partição, sem prompts persistentes.
3. Adicionar UI de prompt, store versionado de decisões e painéis de revisão/revogação.
4. Introduzir inventário e limpeza por origem/categoria com resultados estruturados.
5. Adicionar partição privada, integrar bloqueios de persistência e coordenar o fechamento/download transitório com `download-management`.
6. Executar matriz de leak incluindo arquivo preservado versus metadados privados descartados.
7. Ativar preferência de cookies terceiros e executar testes de regressão em sites controlados.

Rollback: desabilitar prompts e modo privado mantendo deny-by-default para capacidades desconhecidas. Preservar o store de decisões versionado, mas não aplicar regras incompatíveis em versões antigas; nunca migrar dados privados para a partição comum.
