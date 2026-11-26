# Guardas finais das exportações nativas

Correção parcial de 2.6/8.2/9.2. A change mantém 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova, 124 cenários/63 origens e aceite `not-attested`. O contrato de expectativa segue aguardando decisão.

## Falha reproduzida

`writeVerifiedNativeFile` aguardava a validação de contexto antes de submeter `fs.rename`. A resolução desse await deixava uma janela de microtask na qual o lease ou a origem podiam ser aposentados. O arquivo selecionado podia ser substituído; a verificação posterior reportava contexto alterado/efeito incerto, sem impedir a nova escrita.

`saveVerifiedNativePage` tinha a mesma janela antes de chamar a captura Chromium e antes de publicar o diretório de recursos. A publicação do documento delegava ao writer de arquivo, mantendo a janela no commit. Foram reproduzidas sete falhas antes da correção, com arquivos reais temporários e aposentadoria no intervalo final: cancelamento/geração/guarda rejeitada, adjacência à chamada de rename, captura de página, recursos e documento após publicação de recursos.

## Alteração

O writer de arquivo recebe uma guarda síncrona opcional do proprietário e a executa depois da última validação assíncrona, imediatamente antes de submeter o rename. Rejeição retorna `context_changed` com `committed:false` e limpa o staging sem tocar o destino. Callers internos sem lease mutável mantêm compatibilidade; os caminhos de produto PDF/página agora transmitem a guarda.

O serviço de página usa a mesma guarda antes da captura, antes de publicar recursos e no writer que publica o documento. O dispatcher fornece funções síncronas que conferem lease, sinal de cancelamento e origem congelada: documento/geração/URL, view, perfil, partição, janela/lifecycle e revisão de controle manual quando aplicável. Também faz essa conferência imediatamente antes de `printToPDF` e do início do salvamento. As verificações assíncronas de política, autorização e finalidade continuam necessárias e não são substituídas pela guarda de origem.

Não há await entre a guarda e a submissão de cada efeito em JavaScript. Isso não cancela um pedido já submetido ao OS: se a invalidação vier depois, continuam valendo `committed`, `assetsPublished` e a indicação de entrega incerta. Recursos já publicados não são apagados para simular rollback; o teste do commit de HTML verifica preservação dos recursos e do documento anterior quando a origem se aposenta nesse intervalo.

## Evidência

São 17 testes novos: sete de helpers, com filesystem real e fault injection explícita, e dez de transmissão da guarda pelo dispatcher PDF/página para geração, cancelamento, perfil, janela e substituição de view. O conjunto dirigido tem 174 casos. Fixtures do dispatcher usam recibos/políticas/capturas controlados; não equivalem a execução com modelo real.

`verify_native_export_dispatch_guard.cjs` executa Electron, tabs, janela, lease, serviço compartilhado, captura PDF e filesystem reais. Injeta invalidação depois de observar o fechamento do arquivo de staging e de obter o snapshot assíncrono válido, antes da submissão do rename. Cancelamento usa sinal real; recarga e fechamentos usam o lifecycle real de Electron.

Um processo com **somente o writer antigo injetado** no dispatcher atual reproduziu as quatro substituições indevidas do PDF (cancelar, recarregar, fechar aba, fechar janela). Três processos independentes atuais recusaram as quatro substituições em cada rodada, preservando o arquivo `ORIGINAL`. Em cada processo, PDF positivo e Chromium `savePage` para HTMLOnly/HTMLComplete/MHTML entregaram bytes e readback atuais. São 24 casos nativos aceitos do código atual; a rodada antiga é evidência de regressão reproduzida, não um app antigo completo.

Picker, autorização de tarefa e witness de documento são fixtures declaradas nesse instrumento. Não houve diálogo OS operado, chat, planner/modelo ou pacote instalado neste incremento. A primeira tentativa do instrumento completou os cinco casos PDF, mas falhou na conferência da página porque consultou `sha256` em vez do campo real `document_sha256`. Foi preservada em `before-readback-field-fix`; o erro era do verificador. As quatro rodadas completas subsequentes passaram. O parent confirmou saída do app e de todos os descendentes observados antes de remover cada perfil, sem encerramento forçado.

## Proveniência e limites

Fontes anteriores e três módulos JS anteriores estão preservados em `before/`; `increment.diff` separa este incremento da worktree herdada. Recompilação alterou somente `dist/tools/native_file_delivery.js`, `native_page_delivery.js` e `page_tools_dispatcher.js` entre os 88 sujeitos acompanhados. Rust, SDK e modelos não mudaram. As evidências e bundles anteriores permanecem históricos nos seus bytes; não se alega que o pacote anterior já contém esta correção.

Evidências: `docs/evidence/complete-agent-architecture/native-export-final-dispatch-guard/`. Restam a cobertura completa de finalidade/minimização, julgamento e planejamento reais, os demais caminhos de ferramentas e os gates de distribuição. A guarda cobre a aposentadoria síncrona disponível no host, sem transformar uma política assíncrona em transação atômica com o OS nem atribuir reversão a efeitos já despachados. Nenhuma tarefa inteira foi fechada por estes casos.
