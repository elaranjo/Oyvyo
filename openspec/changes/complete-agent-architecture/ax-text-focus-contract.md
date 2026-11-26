# Receptor AX vinculado até a escrita — 3.4 parcial

## Falha e correção

O caminho de texto AX validava o backend antes de pressionar o mouse, mas em seguida aceitava qualquer controle editável focado por ensureEditableFocus sem parâmetros. assertTextTargetCurrent não tinha ID visual nesse caminho e retornava sem conferir o receptor. Uma página que desviasse o foco para outro campo podia receber texto fora do alvo observado.

ActionAgent agora preserva cliente, backend AX e a referência privada de documento produzidos por resolveAxTarget. Após o clique, antes/depois das esperas e nas fases de seleção, Backspace, inserção e Enter, uma guarda exige o mesmo backend focado e editável no documento/escopo ainda válidos. O caminho não volta à escolha genérica de foco nem a coordenadas alternativas. Nenhum texto é inserido quando o foco foi recebido por outro campo editável.

BrowserManager usa a mesma checagem AX/DOM, resolveNode em contexto isolado, lease privada e objectGroup transitório, acrescentando focusedControl === nó original. Antes da mutação própria, valor e semântica AX precisam coincidir com o snapshot. Após Backspace/inserção própria, o valor pode mudar; backend, foco, role/nome, documento, actionability e demais guardas continuam obrigatórios. Essa permissão local para mudança de valor não é conclusão de efeito/entrega, autorização nova ou tolerância para outro alvo.

HumanInteraction recebe uma guarda opcional de fase, verifica antes da seleção, novamente antes de apagar, antes da inserção e antes de Enter. O cliente capturado precisa continuar idêntico após a espera. Enter usa esse cliente para keyDown/keyUp em vez de consultar um getter de conexão a cada evento. Seleção inválida/falha continua sem fallback. Caminhos manuais sem guarda não passam a ter identidade AX por isso; a tarefa3.4 integral permanece aberta.

## Provas

Dez testes novos: ActionAgent type/replace recusam foco genérico mesmo com outro editável disponível; HumanInteraction recusa perda da guarda após seleção ou após Backspace, confirma ordem de fases na substituição válida e recusa type/Enter antes da entrada; troca de cliente durante a guarda bloqueia replace/type/Enter nos dois clientes. O caso após Backspace conserva efeito parcial no campo original, sem inserção compensatória nem repetição automática.

O smoke_agent_world ampliado executa Electron/Chromium, BrowserManager, AX/CDP, ActionAgent e HumanInteraction reais usando fontes TypeScript via ts-node. São seis cenários novos: type/replace válidos, desvio de foco no clique para cada operação, desvio após apagar e desvio antes de Enter. Página, campos e listeners são fixtures públicas, sem modelo/provider/main/chat UI. Asserções conferem valor do campo original, decoy intacto, nenhuma tecla Enter indevida e exclusão parcial explícita quando aplicável. O smoke também repete isolamento de mundo/registro, main-world traps, readonly, Shadow DOM/contenteditable e AX coberto/substituído/ambíguo já existentes.

A primeira execução nativa falhou porque o alvo já estava focado no começo do cenário e não gerou novo evento focus; script/log/resultado foram preservados. Cada cenário agora começa em outro campo, exercitando o redirecionamento físico declarado. Só o relatório aprovado com os hashes correspondentes comprova a execução; não é uma prova do pacote instalado.

## Pendências

A guarda reduz os intervalos sem checagem, mas não torna consulta CDP e Input.dispatch atômicos. Dados podem mudar após a última resposta. Ainda faltam vínculo de layout/frame de pontos visuais, seleção/escopo em todos os adaptadores, AX/OOPIF/frames sem prova, coordenação com intervenção e matrizes nativas completas. Mudança de valor após própria mutação não é detecção infalível de alteração externa intercalada. Não marca3.4 integral, não promove layout/captura/observação nem conclui efeito/entrega por input recebido.21/55 concluídas,34 abertas,124 cenários/63 origens,12/38/13 e not-attested. Qualidade real, recuperação/UI e plataformas permanecem obrigatórias; planejamento pendente não aplicado, modelos/prompts/flags preservados.
