# Minimização da observação — incremento de 2.6

## Fronteira aplicada

A coleta CDP é interna ao host de confiança. Valores brutos ficam transitórios nessa fronteira, necessários para identificar ecos e mudanças, e não são o objeto encaminhado ao agente. `readAgentPage` sanitiza cada leitura antes de comparação, contexto de modelo, triagem ou envio ao core. `VisualPerceptionLayer` sanitiza marcas antes de armazenar `currentMarks` e produzir contexto; o runtime repete a sanitização para outros adaptadores de percepção.

A coleta inclui campos do documento, Shadow DOM aberto e iframes acessíveis da mesma origem. Conteúdo de origem inacessível e Shadow DOM fechado não são apresentados como inspecionados. A representação rica e declaração completa de parcialidade continuam em 3.1/3.2.

`agent_context_privacy.ts` reconhece metadados de credenciais/PII em tipo, id, nome, placeholder, aria-label e autocomplete, incluindo português e camelCase. Aplica redação do valor e de seus ecos nos demais metadados, texto e título. Também cobre formatos reconhecíveis de chave, JWT, Bearer, chave privada PEM e atribuições de credenciais. URLs perdem userinfo e parâmetros sensíveis, inclusive quando aparecem como texto; valores conhecidos codificados em parâmetros são tratados após decodificação. Campos usuais de origem/destino e busca permanecem utilizáveis, sem casar a substring `pass` de “Passagens”. Valores curtos usam fronteiras de palavra, para não corromper números/identificadores sem relação.

O resultado informa redação de campos/texto/URL e limitações de privacidade. Esses critérios são conservadores e não identificam toda informação arbitrária ou transformada. Não são uma garantia universal de detecção de segredos.

## Estado e autorização

Um HMAC com chave aleatória apenas em memória distingue estados que exibem a mesma máscara depois de um valor protegido mudar. O token não entra nos envelopes Rust, prompts ou trilha de diagnóstico; ele serve à comparação privada no host. A chave não é persistida e o token não permite reaproveitar aprovação após reinício. Não se alega zeroização imediata de strings pelo garbage collector.

Se a redação oculta a própria origem, o runtime interrompe a automação antes de observar/autorizar ações no core. Uma origem substituta não pode contornar regras deny do host real. A separação completa entre destino privado de execução e referência opaca para raciocínio continua no escopo restante de 2.6.

Marcas com conteúdo ocultado carregam sinal de privacidade, preservando a classificação sensível Rust mesmo quando o texto original não pode entrar no contexto. Uma citação com máscara de redação não pode comprovar a entrega do valor. Notas de privacidade são fornecidas ao avaliador; quando a informação removida é indispensável, ela permanece uma limitação. A verificação tipada da expectativa/entrega continua em 5.1–5.4.

## Frames originais

Consentimento de imagens não transforma dados protegidos em contexto necessário. Campos renderizados/metadados visíveis com dados ocultados, texto privado reconhecido ou URL protegida impedem a captura destinada ao modelo. Não é enviado um frame editado como se fosse o original. A política abrange a captura pré-ação, verificação de efeito/conclusão e grounding, com reobservação e descarte se o estado muda.

Valores de campos hidden ou não renderizados são removidos do contexto, mas sozinhos não bloqueiam screenshots de conteúdo público. A regra é conservadora para campos renderizados fora do recorte e não comprova que imagens arbitrárias sem semântica DOM estejam livres de informação privada. Frames inacessíveis e finalidade da exposição ainda exigem os controles restantes da change.

## Evidência e trabalho restante

Unitários e testes do runtime verificam campos sem type=password, ecos em metadados e corpo, URL/OAuth e padrões de chave, falso marcador de “já sanitizado”, manutenção de estado privado sem vazamento do HMAC, invalidação durante raciocínio, nenhuma captura/envio com campo sensível reconhecido apesar de consentimento e rejeição da máscara como prova de entrega. O smoke Electron exercita coleta real em documento/Shadow DOM/iframe de mesma origem e completa uma tarefa pública sem imagem quando um token sintético está em um campo text. O endpoint de fixture rejeita o valor privado em qualquer payload recebido.

2.6 permanece aberta: faltam guardas gerais de finalidade/destino em navegação, formulário, clipboard, arquivo e compartilhamento; valores privados fornecidos pelo usuário exigem tratamento por referências seguras; é necessário consolidar minimização e retenção em todos os prompts, resultados, erros, logs, memória e artefatos. Este incremento não atesta pacotes instalados, provider remoto real, resistência universal a exfiltração ou conclusão da segurança do navegador.

## Fonte de observação isolada — incremento subsequente

Todas as leituras de `TASK_OBSERVATION` do runtime agora passam por `evaluateAgent` e pela proteção de contexto/documento/escopo de AgentWorld. A entrada real de chat encaminha o método no adaptador de dependências. A ausência da capacidade interrompe a tarefa browser antes de iniciar/retomar estado Rust; indisponibilidade da consulta não provoca fallback para `evaluate` no main world. Conversa direta sem tarefa browser continua independente desse requisito.

A sanitização e o HMAC privado continuam no host, depois da coleta e antes do envelope ao core/modelo. A coleta não confia nos getters/protótipos que scripts da página instalam no main world. No smoke nativo, getters de `innerText` e `HTMLInputElement.value` falsificam sucesso/valor vazio enquanto o DOM real contém um token sintético. A consulta isolada preserva o texto real e detecta o valor protegido; a sanitização remove esse valor e bloqueia a captura original. O teste não transmite esse conteúdo a provider nem imprime o token.

Três testes do runtime cobrem evaluator ausente, indisponível e funcional sem consulta principal ao mesmo script. O teste pela entrada real de chat verifica encaminhamento e ausência de observação no main world; o smoke BrowserManager/CDP real comprova a fronteira nativa. São camadas de evidência distintas, não uma alegação de E2E nativo completo de chat/UI/persistência.

Isto fecha o leitor `TASK_OBSERVATION` entre os pontos identificados no incremento de isolated-target-world. HumanInteraction, leituras operacionais/AX e caminhos coordenados continuam em revisão nas tarefas 2.6/3.1/3.4. Coleta rica, seleção contextual, declaração de recortes/frames inacessíveis e cobertura de toda a árvore permanecem nas tarefas 3.1/3.2. O DOM continua conteúdo não confiável; isolamento dos wrappers não autoriza instruções nele contidas.
