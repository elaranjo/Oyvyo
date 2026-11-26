# Justificativa visual de repetição — contrato v2

## Proveniência antes de comparação

`agent.recovery-image-pair.v1` negocia `previous` opcional no envelope de recuperação v1. O frame anterior contém somente action_id, generation, observation_fingerprint, image_base64 e image_sha256. Campos desconhecidos são recusados. SDK/protocolo conferem formato, ordenação e limite combinado; o Rust exige uma testemunha privada de tentativa aceita, na mesma tarefa/revisão, com geração, fingerprint, hash original, identidade de pixels decodificados, revisão da política e prova de capacidade exatos. Um ID fornecido pelo host não estabelece essa associação.

A autorização atual, o modelo efetivo, o estado de recuperação, os limites da tarefa e a validade da prova continuam obrigatórios. Ambos os PNGs são decodificados antes de inferência. O limite combinado reserva 256 KiB para os demais campos dentro do payload máximo; dimensões/bytes de cada frame mantêm os limites já existentes. O histórico Rust guarda apenas metadados, nunca o PNG.

O host promove no máximo um frame corrente a anterior, somente depois do reconhecimento correlacionado de falha de grounding antes do despacho. A chave inclui tarefa implícita, perfil/aba, revisão do objetivo, origem, política, planner/modelo e sequência de atividade humana. Orientação humana, mudança de política, incompatibilidade, chamada seguinte e encerramento descartam o cache. Não há encadeamento de pares. O pedido pode reter corrente e anterior durante o transporte; a referência anterior é removida ao liquidar o pedido. Uma imagem de recuperação é descartada antes de preparar imagens de verificação de execução normal. Isso limita referências lógicas, sem prometer RSS ou exclusão do conteúdo já enviado ao provider.

## Avaliação separada e limites de autoridade

O planner inicial recebe somente o frame corrente. Após propor uma operação com histórico e evidência material diferente, o serviço faz uma segunda chamada para avaliar a justificativa. Usa o modelo de recuperação configurado, com prova vigente de entrada de imagem/raciocínio visual, revalidando a autorização no transporte. O avaliador não recebe ferramentas.

Se a tentativa anterior tinha pixels, a avaliação visual exige o par correspondente ao seu action_id e pixels distintos. Sem par correspondente, usa-se a justificativa textual existente; não se inventa um antes. Quando a tentativa anterior não tinha imagem, pode-se usar apenas a imagem atual, declarando ausência do antes e proibindo alegação de mudança de pixels. Estado e pixels inalterados continuam bloqueados antes da avaliação; mudança irrelevante não é justificativa por si só.

A resposta fechada v2 contém correlação nativa, verdict, hashes originais das imagens (anterior nullable obrigatório), region [x,y,width,height], finding e explanation. O Rust valida correlação, ordenação, fontes exatas, região não vazia dentro das dimensões decodificadas e limites de texto; recusa incerteza/negativa/campos extras. Região é referência de evidência, nunca coordenada de execução ou permissão. O julgamento de relevância/causalidade permanece responsabilidade do avaliador e precisa das avaliações reais de 9.x.

A prova aceita guarda hashes de finding/explicação/expectativa/requisito/operação, fontes, pixels, região, capacidade e política; não guarda os textos de finding/explicação nem imagens. Falha, cancelamento ou resposta inválida seguem a recuperação comum; cada revisão conta como inferência, sem consumir o passo bloqueado. A operação ainda passa por autorização, escopo, actionability, execução e verificação de efeito/entrega.

## Evidência e fechamento

O serviço nativo com servidor HTTP sintético comprova imagem atual sozinha e par exato, em pedido distinto do planner, com ordem antes/atual, prova compacta e ausência de PNG no ledger. Negativos cobrem fontes/IDs/geração/política, pixels iguais, região inválida/overflow, autoridade extra e incerteza. SDK e runtime cobrem negociação, formato, promoção do último frame, ausência de cadeia e descarte por política. O prompt adversarial permanece no orçamento de 7.000 bytes com parcialidade explícita.

Essas provas completam o mecanismo genérico de repetição de 6.1 em conjunto com os contratos de identidade, pixels e justificativa textual. Não são prova de qualidade de um avaliador real, de todos os cenários de diagnóstico de 6.2, do ciclo externo completo de 6.4 ou de distribuição. Os 124 cenários e 63 critérios de origem permanecem inalterados.
