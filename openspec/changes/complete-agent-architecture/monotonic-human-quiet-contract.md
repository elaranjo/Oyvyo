# Janelas de atividade em tempo monotônico — 7.1 parcial

A quietude de800ms usava Date.now menos o timestamp da última entrada. O marcador de entrada própria do ponteiro também expirava por Date.now após1s. Um ajuste de relógio podia encurtar/alongar essas janelas, sem representar atividade nova. O ensaio anterior reproduziu espera ainda pendente após2,5s com timestamp futuro e retomada em≈101ms após liberação com avanço de relógio. Também reproduziu um evento nativo ignorado como próprio depois de≈1102ms e um evento esperado tratado como intervenção em≈102ms.

## Implementação

O coletor do main mantém lastAt como timestamp de parede para compatibilidade e registro. Um tick performance.now privado é atualizado no mesmo ponto para atividade registrada e liberação de tecla/botão. O snapshot acrescenta idleForMs opcional, calculado no coletor; não exporta tick absoluto, identidade de tecla/botão, valor ou conteúdo. Holds, overflow, origem e sequência continuam com a mesma política; destruir a view retira seu estado existente. A duração não concede consentimento nem autoridade de ação.

HumanQuietWindow avalia a duração monotônica e mantém espera enquanto isInteracting. Um evento novo ou release reinicia a espera apropriada. Para consumidores antigos sem idleForMs, um timestamp diferente de zero é somente marcador de atividade: aplica-se uma janela local conservadora de800ms após observar a última mudança, sem subtrair relógios de parede. Zero sem hold conserva o sentinel antigo. Release de hold observado espera a janela mesmo se o caller antigo não atualizar o timestamp. Metadados não finitos/negativos não declaram quietude. O main fornece duração real e não recebe essa espera conservadora adicional quando já está quieto.

O runtime reutiliza esse helper na espera, na publicação do estado de UI e nas transições de aba que consultavam tempo recente. Cancelamento continua conferido em cada poll150ms, e o processo permanece na mesma tarefa; identidade/histórico/orçamento não são reiniciados por esse helper. O marcador de ponteiro passa a usar performance.now para seu prazo1s. Coordenadas/tipo/botão exatos, consumo uma vez, identidade de cleanup e linha de escopo não mudam.

Não há campo novo no protocolo Rust/checkpoint ou exigência de relógio comum entre processos: idleForMs é duração transitória, não timestamp compartilhado. Não se altera política de foco, classificação humana/desconhecida ou duração nominal das janelas. Outros deadlines/capturas/serviços não ganham garantia geral contra ajuste de relógio por esta alteração.

## Provas

O produtor Electron carrega o módulo realmente compilado e acrescenta somente um export de teste para a função privada waitForHumanQuietBase; não substitui seu corpo, retorno ou cancelamento. O coletor de teclado/mouse, tabs, registry e WebContentsView são reais. Date.now é alterado somente no processo do ensaio, não no OS. Entradas são sendInputEvent de fixture, não um operador humano manual. As flags para renderer oculto são declaradas e conferidas por app.commandLine.hasSwitch.

O primeiro setup usou canvas y80, recusado pelo host; log/rascunho preservados e excluídos como negativo do produto. O baseline correto usa y124. Antes da correção de quietude, normal passou; backward permaneceu pendente no limite de observação e foi explicitamente cancelado pelo probe; forward retornou cedo. Isso é observação limitada seguida de cancelamento cooperativo, não prova de thread morta ou timeout como conclusão.

Depois da quietude, um ensaio intermediário comprovou os três casos de teclado e reproduziu as duas falhas do marcador antigo de ponteiro. O marcador é armado pelo probe sem envio CDP para modelar um dispatch ainda sem evento: o evento nativo posterior tem campos exatos, verificados. Após corrigir a expiração, três processos finais repetem cinco casos: normal/backward/forward respeitam800ms de idle monotônico; pointer-backward passa a registrar o evento tardio como atividade e pointer-forward conserva o marcador fresco. São15casos finais, não tarefas completas de browser/chat/modelo. A função privada é chamada diretamente; não se alega execução real de runBrowserTask nesse produtor.

Nove testes do helper e dois novos do ponteiro cobrem durations/legacy, holds/releases, colisão de timestamp/atividade nova, valores inválidos, sentinel e alterações de relógio. Um novo teste runBrowserTask verifica pausa, nenhuma proposta antes da janela, mesma tarefa, execução uma vez, retomada e ausência de ajuda/cancelamento com timestamp futuro e idle monotônico; sidecar/modelo/executor são fixtures nesse teste. Os testes dirigidos finais totalizam376. A suíte completa e checks ficam registrados no selo, sem atribuir prova Rust/modelo real a mocks.

Os três processos finais terminaram com código0. Diretórios próprios recriados por cache Electron após o cleanup interno foram removidos pelo pai somente depois do término e consulta lsof sem handles abertos. Resultados e snapshots dos produtores intermediários permanecem preservados.

## Escopo restante

7.1 continua aberta para a matriz integral de intervenção, gestos, foco/OS/diálogos, etapas e retomada sem concorrência; esta alteração corrige janelas temporais específicas.8.3/9.3 mantêm seus critérios de UI/E2E. Não comprova operador manual, modelo/provider real, configuração padrão, Windows/Linux, pacote instalado ou CPU/RSS. Não atualiza o resultado reprovado da revisão semântica Qwen em5.1/9.4.

30/55tarefas,25abertas;18/32/13origens,124cenários/63critérios;not-attested. SomenteQwen0.5B; nenhum download/modelo/conta/cloud/assinatura/publicação/commit. Rust/binário e fontes fora do escopo preservados; inventário renovado não torna evidência histórica atual.

Validação final deste incremento:4167testes TS em221arquivos e376dirigidos; typecheck passa e lint dos arquivos alterados termina com0erros/8avisos de diretivas já presentes, conferidos no snapshot anterior de tabs. Regressão main/chat/Chromium/runtime/SDK/Rust atual passa com replaceText/clickId e duas avaliações de efeito, usando planejador/revisor/orientação/consentimento simulados e flags declaradas de renderer oculto. Seu pai removeu apenas o diretório temporário próprio após término e lsof sem handles. Rust/binário permanecem os mesmos571/9ignorados herdados; não foram repetidos nem se promove qualidade real/UI padrão/distribuição.
