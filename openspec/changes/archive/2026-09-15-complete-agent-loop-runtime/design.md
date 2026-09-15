## Context

O código atual concentra o loop em `runAssistantInteraction`: recebe uma resposta JSON completa, executa comandos por meio de uma fila serial, verifica URL/DOM e reconsulta o modelo para passos seguintes. O contexto é remontado com histórico limitado e análise visual Set-of-Marks, mas não existe uma fronteira dedicada para autorização, um resultado de ferramenta uniforme, streaming de eventos para a UI ou compactação por orçamento.

## Goals / Non-Goals

**Goals:**

- Tornar cada rodada determinística do ponto de vista do runtime: contexto → decisão → validação → autorização → execução → observação → continuação.
- Criar contratos tipados para eventos, resultados, permissões, limites e contexto compactado.
- Preservar Set-of-Marks como única forma canônica de targeting visual.
- Permitir concorrência somente em operações explicitamente classificadas como leituras independentes.
- Garantir que sucesso global signifique execução autorizada e evidência suficiente, não apenas JSON válido.

**Non-Goals:**

- Não substituir os providers de modelo nem introduzir um novo modelo de visão.
- Não permitir automação arbitrária por JavaScript, selectors CSS ou acesso cross-origin.
- Não transformar o runtime em um sistema de workflow persistente entre sessões.
- Não exigir token streaming de providers que não o suportam.

## Decisions

### 1. Introduzir um `AgentLoopRuntime` acima do executor atual

O runtime será responsável por estado da interação, rounds, limites, contexto, autorização e eventos. O `ActionAgent` continuará responsável por traduzir comandos autorizados em ações CDP/HID; a fila será adaptada para receber unidades de execução e retornar resultados, em vez de ser a dona da política do loop.

Alternativas consideradas: colocar permissões e reconsulta dentro de `ActionAgent` misturaria decisão com transporte; criar um segundo agente duplicaria o pipeline existente.

### 2. Usar resultados tipados e evidências separadas do texto do modelo

Cada execução produzirá `ToolResult` com `status` (`success`, `failed`, `inconclusive`, `denied`, `cancelled`), timestamps, erro opcional e `evidence`. O próximo prompt receberá resultados serializados em uma seção delimitada, enquanto o texto final continuará sendo tratado como resposta ao usuário.

Alternativas consideradas: usar somente logs livres dificultaria replanejamento e testes; usar somente a resposta do modelo permite falso sucesso.

### 3. Política de permissão com deny → allow → ask

A autorização será uma etapa anterior à execução, com classificação determinística por tipo de comando e possibilidade de considerar domínio, destino e dados. A negação terá precedência; a confirmação será uma requisição correlacionada, entregue por IPC, com timeout e resolução única.

Alternativas consideradas: confirmar toda ação seria seguro, porém inviável para leituras e tarefas longas; confiar apenas no prompt do modelo não constitui controle de segurança.

### 4. Concorrência explícita, não implícita

Comandos serão classificados por capacidade de observação/mutação e dependências. Somente leituras sem dependência poderão usar um pool limitado a 10 tarefas; ações mutáveis e qualquer sequência dependente permanecerão serializadas. Falha em uma leitura será associada ao seu próprio resultado e não poderá ser confundida com sucesso das demais.

Alternativas consideradas: paralelizar todos os comandos pode causar cliques fora de ordem e condições de corrida na página; manter tudo serial preserva segurança, mas não atende ao objetivo de throughput.

### 5. Eventos de fase e streaming opcional

O runtime emitirá eventos de ciclo mesmo quando o provider for não-streaming. Quando houver streaming, chunks serão encaminhados apenas como texto/progresso; parsing e execução ocorrerão somente após o evento final e validação do JSON completo.

Alternativas consideradas: expor chunks diretamente ao parser poderia executar JSON incompleto; omitir eventos de fase manteria a UI sem visibilidade durante retries e confirmações.

### 6. Compactação baseada em orçamento

O contexto terá um estimador configurável. Antes de cada chamada, o runtime preservará objetivo atual, plano, estado da página, resultados recentes e evidências de falha; mensagens antigas serão resumidas ou removidas por prioridade. A compactação será observável e falhas serão terminais para aquela interação.

Alternativas consideradas: apenas `slice(-N)` é simples, mas perde contexto relevante e não controla tokens; compactar depois do erro do provider é tarde demais.

### 7. Observação incremental do navegador

Após navegação, scroll ou ação que invalide o viewport, o runtime solicitará nova análise/Set-of-Marks. IDs antigos serão rejeitados. Verificações utilizarão URL, estabilidade, snapshot DOM e sinais específicos do comando; ausência de evidência será inconclusiva, não sucesso automático.

## Risks / Trade-offs

- [Latência adicional de confirmações] → Agrupar comandos da mesma intenção e permitir decisões persistentes com escopo limitado à sessão/domínio.
- [Leituras classificadas incorretamente como mutáveis] → Começar com uma allowlist conservadora e cobrir cada classe com testes de política.
- [Paralelismo em páginas com estado implícito] → Exigir declaração de independência e rebaixar qualquer sequência com dependência para serial.
- [Resumo perder um detalhe necessário] → Preservar sempre objetivo, plano, último estado visual, últimos resultados e falhas; abortar se o resumo exceder o orçamento.
- [Verificação DOM gerar falsos positivos em SPAs] → Preferir sinais específicos e marcar mutações genéricas como `inconclusive` quando não houver critério suficiente.
- [Provider streaming entregar JSON inválido] → Nunca executar durante o streaming; validar schema e comandos antes de autorizar.

## Migration Plan

1. Adicionar contratos e testes sem alterar o caminho existente.
2. Encapsular o caminho atual atrás do runtime em modo compatibilidade, inicialmente com execução serial e sem confirmação para comandos já explicitamente seguros.
3. Ativar resultados estruturados, autorização e eventos por padrão após os testes de integração.
4. Ativar compactação e pool de leituras com métricas de timeout/falha.
5. Remover o caminho legado e corrigir consumidores que dependam do retorno booleano incorreto de `handleChatInput`.

Rollback: desativar a flag de ativação do runtime e voltar ao executor serial compatível; manter os contratos de eventos opcionais para não quebrar providers sem streaming.
