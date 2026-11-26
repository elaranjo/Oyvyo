# Guarda final da escrita no clipboard — 8.2/2.6/9.2 parciais

O caminho compartilhado de copiar URL verificava a origem por callback assíncrono e, ao receber `true`, iniciava `clipboard.writeText` sem conferir novamente o lease. Um cancelamento ou troca do documento entre a resolução dessa verificação e a continuação do caller ainda permitia iniciar a mutação. O resultado posterior ficava não confirmado, mas isso não impedia a escrita já iniciada.

`copyVerifiedNativeUrl` recebe agora uma asserção síncrona opcional imediatamente antes da escrita, depois das verificações assíncronas de privacidade/escopo. O dispatcher, único consumidor de produção, sempre fornece a asserção do lease nativo e da origem física capturada. Não há `await` entre essa asserção e a chamada nativa. Lease aposentado, documento/geração, perfil/partition, view, aba ou janela incompatíveis impedem o início da cópia. A compatibilidade do helper com fixtures antigas de três/quatro argumentos permanece; esses callers não ganham automaticamente uma garantia nova.

A asserção que falha devolve `unconfirmed/written:false`, sem ler nem escrever o clipboard e sem refletir exceção privada. Quando a escrita já foi iniciada, a semântica anterior é preservada: aguardar seu settlement, manter o slot ocupado, conferir novamente e registrar `written:true` se não for possível confirmar. Não há promessa de desfazer dados já copiados, repetição automática ou autorização nova. O guard síncrono não cria transação com o servidor de clipboard nem exclui concorrência externa do SO.

## Evidência

Nove casos TS novos: cancelamento, geração alterada e exceção da asserção entre a verificação assíncrona e o despacho; ordem imediata guarda→write; aposentadoria real de `NativeExportCapture`; e quatro recusas pelo dispatcher após cancelamento, geração, partition ou view mudarem. O componente anterior falha nos cinco casos iniciais e nas quatro recusas do dispatcher. Os 82 testes focados finais passam.

`verify_native_clipboard_dispatch_guard.cjs` usa Electron, Chromium servido por HTTP loopback, perfis/abas/janelas e dispatcher/lease reais. A autoridade e o witness isolado são fixtures; o clipboard inteiro é um adaptador em memória. Não há leitura nem alteração do clipboard do SO. O modo anterior injeta somente o par de funções copy/readback preservadas, sem alegar replay do produto inteiro. Uma execução reproduz quatro chamadas indevidas à escrita após cancelamento, início de reload observado, destruição de WebContents e fechamento da janela. Três processos atuais repetem esses quatro casos com zero escritas e mantêm o controle positivo de cópia/readback. O pai exige saída normal e remove somente o perfil próprio depois do processo terminal.

Os negativos intermediários ficam preservados: o leitor da fixture inicialmente não compartilhava o WeakMap do writer antigo; fechar a última janela encerrava o ensaio antes do final; e a tentativa inicial de fechar aba passava pela proteção manual de busy, que corretamente recusava o fechamento. O produtor final espera o evento real de início de navegação/destruição antes de devolver a antiga resposta de escopo. Não relaxa o bloqueio manual nem afirma que um pedido de navegação ainda não observado já constitui mudança concluída.

## Limites e próximo gate

O CUA verificou que o Mac está bloqueado; foi solicitada intervenção manual para os diálogos nativos. Um preflight somente de formatos do clipboard não emitiu resultado e expirou após20s; o processo foi encerrado pelo pai e sua ausência foi conferida antes de limpar o perfil. A causa desse timeout não foi demonstrada nem atribuída ao bloqueio. Esse preflight não é prova de leitura, escrita ou restauração real do clipboard.

Continuam pendentes os diálogos OS de salvar/cancelar, a prova do clipboard real preservando os dados anteriores, a entrega integral das ferramentas e os demais critérios de8.2/2.6/9. Progresso33/55,22abertas;20/30/13 origens;124cenários/63critérios;aceite `not-attested`. O incremento não renova modelos reais, UI, pacote ou outras plataformas, não muda os modelos fixados e não cria commit/publicação.
