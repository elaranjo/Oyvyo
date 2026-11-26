# Consentimento de envio em contexto protegido — incremento de2.6

## Fronteira tipada

agent.protected-data.v1 negocia protected_data opcional booleano na operação agent_observe existente de protocol.v2; continuam17 operações. O SDK recusa tipo inválido antes do transporte, exige a capacidade para true e omite false para um serviço antigo que não a anunciou. O runtime exige a capacidade antes de iniciar com entradas privadas e antes de observar um contexto privado. Nenhum retorno ao loop antigo é permitido.

O host calcula o indicador antes de truncar os campos enviados: dados removidos de campos, texto, título, URL ou estrutura atual conservam a proteção mesmo se o campo estiver fora do recorte do modelo. O bloqueio de imagem isolado não é usado como prova de campo presente. O indicador expressa redação conhecida, não detector universal nem comprovação de ausência de dados privados quando falso.

O serviço Rust incorpora a proteção à observação aceita e ao fingerprint; revisão/geração/escopo e aprovações continuam sujeitos às guardas existentes. Recusa de observação obsoleta não muda a proteção corrente. Valores/nós com marcador de redação também elevam a proteção, inclusive em pedido legado: false explícito não rebaixa essa evidência. Uma observação nova sem redação pode remover o indicador corrente; isso não reutiliza aprovação anterior.

## Autorização de finalidade e destino

A política nativa combina a decisão contextual existente com o indicador protegido. Deny continua prioritário. Clique em controle de formulário sem destino de link, ou Enter com form_action, exige Sensitive/Ask para a ação corrente, mesmo sob allow genérico e mesmo na mesma origem. O comando não chega ao executor com negativa, cancelamento ou consentimento obsoleto. O pedido de UI conserva finalidade form_submission, origem efetiva, ID da ação e geração. Um link com destino próprio continua sujeito à política de navegação, sem ser confundido com submissão.

A proteção é por observação da página, não uma atribuição perfeita de cada dado ao formulário. Pode pedir confirmação para outro formulário da mesma página enquanto houver redação conhecida; não presume que texto redigido seja dado público. Busca sem dados privados mantém a política anterior. A mesma função nativa é usada na seleção de investigação de baixo risco, impedindo apresentar envio protegido como investigação reversível.

## Enter: despacho não era efeito

A prova nativa encontrou um defeito operacional anterior: keyDown/keyUp confiáveis sem o payload de carriage return não geravam keypress nem submissão implícita no formulário Chromium. Houve zero POST no servidor de teste e a reconciliação permaneceu pendente/suspensa; tool success não foi aceito como entrega. pressEnter e o dispatcher CDP agora enviam text/unmodifiedText carriage return no keyDown apropriado, sem conteúdo no keyUp ou execução de JavaScript de submissão. A prova exige keydown/keypress/keyup trusted e exatamente um POST autorizado. O teste antigo só verificava formato das chamadas simuladas e foi corrigido para o comportamento observado.

## Provas e limites

Core: envio protegido por clique/Enter exige ask sobre allow, deny prevalece, busca pública e link preservados. Protocolo: ausência/true/false aceitos, formatos de autoridade/tipos inválidos recusados. Serviço: fingerprint, proteção corrente, campo redigido não rebaixável e observação obsoleta recusada. SDK: negociação, wire booleano, omissão compatível e recusa antes do transporte. Runtime: campo privado depois do limite do recorte ainda propaga true, e capacidade ausente impede planejamento/despacho.

O smoke Chromium/CDP/Rust estendido mantém campo genérico/eco privado de tarefa anterior e executa quatro casos: clique negado/aprovado e Enter negado/aprovado. Cada ação pede consentimento apesar do allow genérico; só as duas aprovadas geram POST na origem consentida, com o valor sintético exato conferido no receiver. Os canais de modelo/protocolo/feedback inspecionados não contêm o valor. O percurso é repetido com valor contendo sintaxe de referência. Planner/avaliações são sintéticos; o registro de perfis do main é substituído pela fixture e o host é TypeScript de fonte, não app instalado.

Não fecha2.6: fronteiras restantes de navegação/clipboard/arquivo/compartilhamento/exports e dados legados, reconhecimento/associação geral e efeitos arbitrários de JavaScript ainda requerem critérios próprios. Os scripts da origem que já recebeu um valor não são neutralizados por esta política de comandos. Não há prova de modelo/provider real, journal ou distribuição por plataforma. Mantidos17/55 e classificações10/40/13; aceite not-attested.
