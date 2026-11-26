# Correlação de alvo entre observações — incremento de 6.1/3.4

## Identidade privada e escopo

A percepção cria uma identidade opaca de 128 bits por Element em WeakMap no AgentWorld, sem atributo DOM, seletor, valor ou identificador fornecido pela página. Coletas posteriores do mesmo objeto preservam essa identidade ao mudar valor, foco, rótulo, geometria ou estado. Elemento substituído recebe nova identidade. A identidade não mantém a chave viva por si; não se apresenta isso como medição de GC/RSS.

O runtime monta node_id como agent-element-v1:document_nonce:element_nonce, usando o documento da janela de aquisição consistente. O SDK e o Rust conferem formato, documento atual e ausência de duplicatas antes de aceitar observação. Namespace reservado malformado, inclusive variação de caixa, não pode virar identificador legado silenciosamente. Identificadores legados fora do namespace continuam aceitos para compatibilidade, com correlação semântica conservadora.

agent.target-identity.v1 anuncia suporte; o runtime ativo exige essa capacidade. A percepção estrita recusa ausência, duplicidade ou formato inválido de identidade. O SDK recusa envio de identidades escopadas a sidecar sem capacidade. O protocolo mantém suas operações/campos: node_id ganha um formato reservado de correlação; target_id numérico continua efêmero por observação.

O nonce é uma afirmação do host que fez captura isolada, com vínculo estrutural ao documento; não é autenticação independente do DOM pelo Rust. Perfil/aba/grafo/geração/fingerprint e identidade privada de documento continuam sob os contratos de aquisição existentes. A página não concede autoridade por escrever o mesmo texto num id HTML.

## Dois vínculos para diagnóstico, nenhum para despacho

O gate mantém chave semântica e alias da identidade privada. A mesma operação pode ser correlacionada por qualquer dos dois, sempre dentro da revisão da tarefa. A chave privada não depende do estado atual do elemento; troca de rótulo, foco, valor ou geometria não reinicia o histórico da mesma operação. A chave semântica conserva associação de substituições equivalentes mesmo quando o DOM recebe outro objeto/nonce.

A chave semântica usa papel/nome normalizados, geometria e características estáveis de destino/formulário. Valor atual, editabilidade/desabilitação, foco, estado expandido e lista dinâmica de campos permanecem evidência material, não uma nova identidade de operação. Tipo/parâmetros efetivos do comando continuam na chave; parâmetros diferentes não são fundidos. Metadata mutável completa e identidade do elemento entram no estado material, preservando a detecção de substituição.

Estado inalterado bloqueia antes da inferência. Havendo mudança, a associação encontra a tentativa anterior e exige a avaliação de justificativa descrita em retry-justification-contract.md. Identidade estável não autoriza repetição nem dispensa avaliação causal.

Nenhum nonce é uma referência de execução: a ação continua usando o ID numérico atual, envelope autorizado, perfil/aba/geração, proposta original e actionability antes do despacho. Não há fallback de coordenadas ou recuperação de alvo por esse alias. Limpeza remove o mapa de referências de execução no contexto isolado e o cache host; as identidades fracas dos elementos ainda conectados podem continuar para uma nova captura.

## Provas e limites

SDK/protocolo/serviço cobrem formato, capacidade ausente, documento estrangeiro, namespace reservado, duplicidade e compatibilidade. Regressões do gate cobrem mesmo elemento com metadata diferente, substituição semanticamente equivalente e separação de parâmetros. O teste do serviço faz uma observação escopada, mantém identidade ao renomear o alvo e prova que a proposta repetida passa pela avaliação; uma negativa conduz à investigação alternativa. Observação de documento estrangeiro conserva o estado anterior.

Chromium real verifica estabilidade em mudanças de valor/foco/estado, identidade nova após clone/substituição e remoção das referências de execução na limpeza. O caminho ativo de runBrowserTask transmite identidades escopadas aceitas pelo release Rust, preservando o despacho numérico e as regressões CDP existentes. Modelos externos do smoke continuam sintéticos.

A relação semântica não é identidade universal de intenção: substituições que mudam simultaneamente papel/nome/posição/destino ainda podem não ser reconhecidas como equivalentes. Matching conservador também pode exigir avaliação de operações distintas com apresentação parecida. Visão, equivalência integral, relevância/qualidade real e recursos continuam com seus gates originais. Isso avança 6.1/3.4 sem fechar seus critérios amplos ou os 124 cenários congelados.

Estado posterior: o mecanismo de 6.1 foi concluído com a revisão visual v2. Consulte `repetition-gate-closure-review.md`; as limitações de qualidade real e distribuição acima continuam nos gates próprios.
