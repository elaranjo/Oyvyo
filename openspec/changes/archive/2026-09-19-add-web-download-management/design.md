## Context

Downloads iniciados por conteúdo web pertencem ao ciclo de vida da sessão Electron, mas a aplicação não possui modelo, persistência, API privilegiada ou UI para acompanhá-los. `add-browser-profiles-default-settings` fornece `ProfileContext`, factory de stores e preferências validadas de pasta/perguntar-destino; esta capability as consome. O desenho cruza main process, armazenamento, preload, renderer e ciclo privado, impedindo que caminhos da UI se tornem uma primitive de filesystem. Veja `proposal.md` e `specs/download-management/spec.md`.

## Goals / Non-Goals

**Goals:**

- Capturar todos os downloads das sessões gerenciadas e normalizá-los em uma máquina de estados única.
- Oferecer progresso e comandos consistentes mesmo quando capacidades variam por plataforma ou servidor.
- Persistir histórico seguro e separar remoção de metadados de exclusão do arquivo.
- Garantir que somente caminhos criados e registrados pelo main process sejam usados em operações do SO.
- Manter downloads privados funcionais sem persistir seu histórico ou apagar arquivos concluídos.

**Non-Goals:**

- Implementar sincronização de arquivos, antivírus próprio ou reputação remota proprietária.
- Prometer retomada quando servidor ou runtime não oferecem suporte.
- Gerenciar downloads de modelos internos pelo mesmo contrato nesta primeira versão.
- Excluir arquivos baixados como efeito implícito de limpar histórico.
- Criar `ProfileContext`, factory/schema comum de stores ou preferências/UI de downloads.

## Decisions

### Um coordenador no main process será a fonte de verdade

Cada sessão registrará seu evento de início de download em um coordenador único. Ele derivará `ProfileContext` ou contexto privado da sessão confiável, criará IDs opacos, anexará listeners e publicará snapshots serializáveis à UI autorizada. A máquina de estados manterá referência runtime separada do registro persistível.

Gerenciar itens no renderer foi rejeitado porque referências de download e operações de arquivo são privilegiadas e o renderer pode reiniciar independentemente.

### A máquina de estados distinguirá resultado, interrupção e bloqueio

Estados terminais e transitórios serão explícitos. Conclusão exigirá evento de sucesso e existência do arquivo final. Encerramento da aplicação converterá itens não terminais em interrompidos durante o próximo carregamento; retomada só aparecerá quando o runtime indicar capacidade real.

Um campo booleano `completed` foi rejeitado porque não representa pausa, cancelamento, risco, falha recuperável e arquivo ausente.

### Destinos serão reservados pelo processo principal

O coordenador receberá do serviço `browser-default-settings` a preferência já resolvida para o perfil, calculará um nome sanitizado dentro do diretório configurado e resolverá colisões. Quando `ask-before-saving` estiver ativo, usará diálogo nativo. O renderer receberá apenas apresentação do caminho, nunca autoridade para substituí-lo. Nenhuma preferência será persistida neste domínio.

Aceitar caminho arbitrário da UI foi rejeitado por permitir travessia e abertura de arquivos fora do escopo.

### Histórico persistirá metadados mínimos e relações entre tentativas

Para contexto comum, um store de domínio criado pela factory do `ProfileContext` conterá ID, URL sanitizada, origem, nome, caminho final, tamanhos, horários, estado terminal e tentativa anterior. Referências runtime, headers e cookies não serão persistidos. No boot, a existência dos arquivos será verificada sob demanda. Para contexto privado, os mesmos dados existem somente em memória e nunca entram na factory/store.

Persistir somente itens concluídos foi rejeitado porque elimina diagnóstico e repetição de falhas; persistir headers foi rejeitado pelo risco de credenciais.

### Downloads privados sobrevivem ao fechamento somente por host transitório

O arquivo é um artefato explicitamente salvo pelo usuário e não será apagado quando o ciclo privado termina. Em contrapartida, origem, URL, item e histórico nunca serão persistidos. Se a última janela privada fechar com transferências ativas, uma chrome prompt exige cancelar ou continuar. Continuar retém a partição e coordenador em um host privado transitório sem navegação; ao último item terminal, listeners, partição e metadados em memória são destruídos. Cancelar encerra itens e aplica a política de parciais antes do teardown.

Destruir a partição imediatamente foi rejeitado por cancelar silenciosamente; persistir itens para continuar em background foi rejeitado por violar o contrato privado.

### A API IPC aceitará comandos enumerados por ID

Listagem será paginada e atualizações serão eventos por item. Comandos `pause`, `resume`, `cancel`, `retry`, `open`, `show`, `remove-history` e `clear-history` passarão por validação de estado no main. `open` e `show` resolverão exclusivamente o caminho registrado. O resultado será estruturado para que a UI reverta otimismos quando necessário.

Uma API genérica de filesystem foi rejeitada por ampliar desnecessariamente a superfície do preload.

### Segurança ocorrerá antes da promoção ao estado concluído

Esquemas, origem, nome e tipo serão avaliados no início; sinais de risco do runtime serão incorporados quando disponíveis. Itens bloqueados não serão promovidos automaticamente. Confirmações de risco serão separadas de confirmação de destino e mostrarão origem real. O desenho permite plugar reputação futura sem torná-la requisito inicial.

Bloquear toda extensão executável sem opção foi rejeitado por ser incompatível com casos legítimos; permitir silenciosamente também foi rejeitado.

## Risks / Trade-offs

- [Eventos podem chegar fora de ordem] → Serializar atualizações por item e aceitar apenas transições válidas/idempotentes.
- [Velocidade estimada oscila] → Usar janela móvel e apresentar valor como estimativa, omitindo quando insuficiente.
- [Retomada varia por servidor e plataforma] → Expor ação somente a partir da capacidade reportada e manter retry como alternativa distinta.
- [Arquivo muda fora do navegador] → Revalidar existência no momento de `open`/`show` e atualizar o estado de disponibilidade.
- [Classificação local não detecta todo malware] → Mensagem honesta, integração com mecanismos do sistema quando disponíveis e arquitetura extensível.
- [Muitos eventos sobrecarregam a UI] → Agregar/throttlear progresso mantendo transições de estado imediatas.
- [Host privado transitório prolonga a vida da partição] → Restringi-lo a itens já iniciados, sem navegação ou novas solicitações, e destruí-lo automaticamente no último estado terminal.
- [Arquivo privado preservado pode surpreender] → Explicar no prompt que privacidade remove rastros do navegador, não o arquivo salvo no sistema.

## Migration Plan

1. Confirmar `ProfileContext`, factory de stores e preferências de download de `add-browser-profiles-default-settings`.
2. Introduzir coordenador, máquina de estados e testes com itens simulados.
3. Integrar sessões e política de destino resolvida com UI mínima de progresso, sem persistência.
4. Adicionar IPC por ID e controles pause/resume/cancel com testes de estados inválidos.
5. Adicionar store de domínio por perfil, reload e reconciliação de arquivos.
6. Integrar contexto privado, prompt de fechamento e host transitório sem persistência.
7. Entregar painel completo, retry e open/show; settings continuam na capability proprietária.
8. Ativar avaliações de risco e testes de colisão, leak privado e encerramento forçado.

Rollback: remover listeners e ocultar a UI preservando o store versionado. Downloads nativos não devem ser deixados em estado invisível; a release anterior deve ser reinstalada apenas após cancelar ou concluir transferências ativas.
