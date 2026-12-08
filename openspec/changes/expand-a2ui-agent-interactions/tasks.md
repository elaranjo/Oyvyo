## 1. Perguntas compostas e resposta única

- [x] 1.1 Estender o contrato do catálogo e do IPC para campos tipados e opções identificáveis. Verificar composição válida, componente desconhecido, valor fora das opções e evento de outra conversa.
- [x] 1.2 Renderizar texto editável, checkbox e seleção única ou múltipla com o design system do Oyvyo. Testar no painel que é possível marcar terça e quinta, desmarcar terça e trocar o turno único antes de enviar.
- [x] 1.3 Renderizar data, hora, número e faixa com alternativa digitável. Testar valores-limite, horário local e um campo obrigatório inválido, conferindo o erro associado e a preservação dos demais valores.
- [x] 1.4 Incorporar o envio estruturado ou por linguagem natural à tarefa vigente. Testar correção de resposta incompleta, envio concorrente por dois controles, revisão vencida e uma única transição para a resposta aceita.

## 2. Pedidos de ajuda e retomada

- [x] 2.1 Produzir o motivo da espera e as alternativas executáveis segundo a elegibilidade existente. Testar fonte indispensável, fonte opcional e dado disponível na própria página.
- [x] 2.2 Apresentar os caminhos e vincular cada resposta à sua continuação. Testar reobservação após login bem-sucedido e após tentativa que continua bloqueada, conferindo a identidade e o orçamento da tarefa.
- [x] 2.3 Executar os caminhos de fontes públicas e de pular uma fonte. Verificar na entrega a limitação de cobertura, os critérios preservados e a rejeição de uma escolha já consumida.

## 3. Resultados parciais e exploração

- [x] 3.1 Agregar eventos em contagens observadas por fonte. Testar ordem variável, evento duplicado, total conhecido e investigação aberta sem denominador.
- [x] 3.2 Implementar linhas, cartões, listas e abas de resumo, diferenças e fontes. Verificar que a terceira leitura preserva o foco, a aba e a seleção, e que cada evidência abre a origem correta.
- [x] 3.3 Ligar orientação e consulta de progresso aos resultados parciais. Verificar que o usuário consegue corrigir um critério antes da última leitura e que a atualização não sobrescreve a pergunta nem o histórico.

## 4. Evidência multimídia

- [x] 4.1 Resolver referências de mídia pela origem e pelo escopo da tarefa. Testar recurso observado, perfil alheio, URL ou redirecionamento sem autorização e revogação posterior, verificando ausência de acesso indevido.
- [x] 4.2 Implementar imagem e recorte com origem e descrição pública. Testar a evidência correta, imagem indisponível e captura com conteúdo privado, conferindo a alternativa em texto.
- [x] 4.3 Implementar áudio e vídeo sob demanda. Testar reproduzir e pausar por teclado, falha de carregamento e interrupção ao perder o acesso ou fechar a superfície.

## 5. Revisão de diferenças e autorização

- [x] 5.1 Projetar antes e depois a partir dos campos e do destino observados. Verificar primeira revisão, edição, adição, remoção, reordenação e ocultação dos dois valores de um campo privado.
- [x] 5.2 Vincular a revisão ao pedido de consentimento atual. Testar correção e mudança de destino antes da aprovação, rejeitar a autorização atrasada e conferir no site um único envio após a nova aprovação nativa.

## 6. Aceitação no Oyvyo

- [x] 6.1 Executar no Electron uma busca em páginas locais com formulário de preferências e fonte bloqueada. Registrar a resposta por controles e repetir por texto livre com o renderer indisponível; conferir retomada, resultados parciais, exploração da mídia e recibo final.
- [x] 6.2 Validar com teclado o painel estreito nos temas claro e escuro. Registrar capturas do formulário em repouso, foco e erro, dos resultados e da revisão, e conferir a leitura dos turnos antigos e o isolamento do perfil privado.
