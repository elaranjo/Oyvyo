# Intervenção na interface da janela — 7.1 parcial

O coletor anterior observava apenas o WebContentsView da página. Uma tecla nativa mantida na interface principal não incrementava a sequência da aba nem invalidava a ação em andamento. A liberação na interface não reiniciava a quietude, e blur da página apagava holds mesmo quando a tecla continuava pressionada na mesma janela. O ensaio anterior reproduziu essas falhas com os bytes compilados do predecessor.

## Implementação

Cada owner webContents recebe um único coletor nativo de teclado/mouse. Eventos na interface invalidam as abas da mesma janela, perfil e partição conferidos pelo registry. O coletor só observa: não consome atalhos, não recebe valores do DOM e não chama focus. Não altera autorização nem introduz política de foco global do OS.

WindowInputActivity compartilha holds efêmeros entre a interface e as views da mesma janela. Usa até64identidades de tecla de até64caracteres, três botões e um marcador de overflow limitado. Repetições não acumulam proprietários; overflow desconhecido mantém a pausa até reset seguro. Os snapshots exportam somente isInteracting, lastAt e idleForMs; nenhuma identidade de tecla/botão/source ou tick absoluto é exportada, persistida ou enviada a modelo.

Uma keyUp/mouseUp correspondente em outra superfície da mesma janela libera o hold e reinicia os800ms de quietude monotônica. Blur da página invalida o contexto se houver hold, mas conserva a tecla pressionada. Blur da BrowserWindow retira holds cuja liberação poderá ocorrer fora do aplicativo e registra alteração desconhecida; isto não autoriza disputar foco ou presumir efeito concluído. Destruição/crash retira apenas os holds daquele renderer. O identificador de input é capturado enquanto a view está viva, pois view.webContents pode desaparecer no evento destroyed. Transferência validada de aba retira holds da origem e associa o coletor do destino; rollback restaura a associação.

Entrada própria de ponteiro da página continua sujeita ao marcador exato existente antes de entrar no coletor compartilhado. A interface principal não recebe autoridade de execução. O fence de ação existente, as esperas e a invalidação do runtime consomem a mesma sequência/snapshot: não se cria outro loop, orçamento ou tarefa.

## Provas e limites

O produtor verify_window_chrome_intervention.cjs carrega tabs/registry/fence compilados reais, com duas janelas de perfis distintos (uma privada), duas abas normais e uma privada. Usa sendInputEvent e foco de fixture em renderers ocultos, com as três flags declaradas. Não representa um usuário manual, OS global, chat completo, Rust ou modelos reais.

O baseline preservado registrou: shell keyDown com sequência inalterada/fence ainda válido; ausência de listener owner; liberação sem quietude nova; holds incorretos nas duas direções página/interface; mouse da interface sem pausa. Isolamento privado e ponteiro CDP próprio eram controles positivos. O teste de listener confere também a ausência de duplicação quando há duas abas, não desempenho.

Na primeira versão corrigida, os oito casos passaram mas um callback destroyed leu view.webContents.id depois de sua destruição, abrindo um diálogo de exceção. Esse processo não conta como validação final. Fonte, produtor, relatório e sample foram preservados; o pai do runner foi interrompido para não iniciar outras rodadas. O diálogo foi inspecionado e dispensado via CUA. A correção captura o id antes da destruição e o produtor passa a registrar exceção não tratada/exit1 em vez de deixar um modal sem operador. Somente rodadas terminais posteriores contam como finais.

As rodadas finais, checks e hashes ficam no validation.json. O pai confere término e ausência de handles antes de remover apenas caches temporários próprios recriados após a saída. O relatório escrito antes de app.exit sozinho não prova encerramento; o código de saída do processo também é obrigatório.

Os oito novos testes unitários cobrem liberação entre superfícies, releases não correspondentes, retirada por source, repetição, overflow limitado, reset e privacidade do snapshot. A regressão main/chat usa julgamentos e consentimento controlados; não promove qualidade semântica real. Provas históricas não são renovadas por atualização de hashes do inventário.

7.1 continua aberta para conferência integral do critério de planejamento/ação/avaliação e retomada da mesma tarefa;8.3/9.3 mantêm UI/E2E próprios. Não prova todos os gestos/diálogos/OS, runtime instalado, Windows/Linux, assinatura, recursos ou avaliação real9.4. Mantidos30/55tarefas,18/32/13origens,124cenários/63critérios e not-attested. SomenteQwen0.5B, sem download/modelo alternativo, contas, cloud, publicação ou commit.

A primeira suíte completa registrou6falhas/4169passagens: a fixture antiga compartilhava callbacks e nenhuma identidade distinta entre todas as views, acumulando holds entre testes; duas expectativas também tratavam blur da página como release físico. A fixture passa a ter eventos/id por webContents e reset de janela entre casos; as expectativas exigem conservar o hold entre superfícies e só retirar no blur da janela. Os43testes dirigidos atuais passaram. O log anterior é preservado e não conta como suíte final aprovada.

Validação final deste incremento:4175testes TS/222arquivos,43casos de input atuais e401de regressão anteriores; typecheck/build passam, lint0erros/8avisos de diretivas herdadas. Três processos Electron finais*8casos terminam com0; main/chat/Chromium/runtime/SDK/Rust executa replaceText/clickId e duas avaliações controladas, sem erros de fixture. Pai confere término/lsof e remove somente caches próprios. Primeira suíte com6falhas e primeiro erro de limpeza preservados, corrigidos e excluídos do aceite final. Rust571/9ignorados e binário inalterados, herdados e não repetidos;7.1 continua parcial,30/55,not-attested.
