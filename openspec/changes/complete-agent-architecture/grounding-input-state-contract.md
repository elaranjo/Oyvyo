# Estado de entrada na proveniência do grounding — 3.4 parcial

O grafo privado do grounding já vinculava identidade e geometria dos nós. Ainda aceitava uma referência quando o alvo perdia visibilidade ou recepção do ponteiro, ou mudava de empilhamento sem alterar o retângulo. A leitura exata posterior podia admitir o elemento de fundo como novo receptor. Isso não preservava o alvo da imagem original.

`nodeInputState` acrescenta ao grafo dez números por elemento: presença de display, visibilidade, opacidade, recepção do ponteiro, inert, disabled nativo, aria-disabled, readonly nativo e indicação/valor de z-index. São lidos no mundo isolado admitido. Nenhum texto, valor de formulário ou string CSS é devolvido; o host conserva somente o digest no lease opaco existente. Estado indisponível ou malformado recusa a captura. Comparar o grafo novamente antes e depois da aquisição do receptor impede converter essas mudanças em autorização para clicar outro elemento.

A regra não transforma readonly em disabled: um campo já readonly no frame original continua clicável, enquanto uma alteração posterior invalida a referência anterior. A guarda tardia do receptor permanece necessária; não foi removida nem substituída pelo grafo.

## Prova

`verify_grounding_input_state.cjs` usa Chromium, BrowserManager, ActionAgent, HumanInteraction e entrada CDP reais em perfil temporário próprio. Não usa modelos, Rust ou chat/UI. Todos os casos conservam exatamente o retângulo do alvo. Dois controles positivos clicam no alvo original; onze mudanças devem invalidar o grafo e resultar em zero pressões e zero cliques, incluindo Shadow DOM aberto, iframe acessível, regra CSSOM e getComputedStyle falsificado no mundo principal.

O candidato anterior falhou nos onze negativos. Oito chegaram a clicar em `decoy`; os outros três já eram barrados pela guarda do receptor, mas ainda conservavam indevidamente a referência de origem. Fonte e compilado anteriores e o resultado negativo são preservados em `docs/evidence/complete-agent-architecture/grounding-input-state`. Os testes de contrato também cobrem validação dos números, troca de estado sem mudança de identidade/geometria e ausência de leitura de valores/texto/janela da página.

## Limites e continuação

Este incremento não fecha toda 3.4. O vetor descreve os estados enumerados, não equivalência visual universal: não cobre toda propriedade de pintura, clip-path/máscara, pixels internos de canvas, conteúdo de Shadow fechado ou frames inacessíveis. Não prova qual objeto semântico o modelo pretendia, mudança de handlers no mesmo nó, nem atomicidade entre consulta e Input.dispatch. Referências devem ser reobservadas quando a evidência disponível não sustenta o alvo atual, sem fallback inventado.

Ainda é necessário conferir a matriz integral de alvos/ações/AX/texto/teclado, unicidade, gerações, troca de aba e compatibilidade imediatamente antes do despacho, além dos gates independentes de intervenção, qualidade real e distribuição. Nenhuma tarefa ou classificação de origem é promovida por este incremento. Permanecem 29/55, 26 abertas; 18 implementadas/32 parciais/13 sem prova; aceite `not-attested`. Somente Qwen0.5B.
