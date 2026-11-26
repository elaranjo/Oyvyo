# Habilitação/visibilidade do receptor por coordenadas — 3.4 parcial

readExactPointerHit agora resolve o Element exato e verifica sua elegibilidade de clique antes de obter/aceitar sua identidade. A mesma função isolada roda nas duas resoluções existentes, portanto volta a conferir o estado na leitura tardia antes da pressão. Não acrescenta roundtrip CDP, muda coordenadas ou procura outro controle.

O predicado recusa nó desconectado, :disabled em controle nativo, aria-disabled=true (com normalização), inert, display:none, visibility diferente de visible ou opacity0, incluindo ancestrais DOM e hosts Shadow abertos. Os iframes encontrados pelo hit são passados explicitamente para a mesma checagem: não se descobre essa cadeia por frameElement de Window fornecido pela página. O cálculo de estilo usa getComputedStyle do contexto isolado admitido, inclusive para elementos de documentos acessíveis. Não chama getComputedStyle de outro Window. Frame transformado/inacessível continua indisponível; não há fallback ao mundo principal.

Readonly continua compatível com clique: o predicado não lê valor, texto ou readOnly. Campo readonly não vira autorização para inserir texto; as guardas de escrita existentes permanecem. O disabled de FIELDSET não é generalizado para todos os descendentes: :disabled do controle nativo decide a exceção da primeira legend; links e outros receptores não form-control não são desabilitados apenas pelo contêiner. A travessia inteira tem limite128 de ancestrais; estado indisponível, ciclo ou excesso recusam o hit.

O predicado retorna somente Element elegível ou nenhum hit. Valores de atributos/estilos usados para elegibilidade não entram no retorno, modelo, journal ou metadata retida. A descrição CDP existente ainda pode devolver atributos transitoriamente ao host; somente backend/frame/quad são conservados, com tentativa de liberar objectGroup em finally, inclusive na recusa. Não é alegação de que o host nunca leu atributo nem de liberação de heap provada.

## Provas

18 testes novos do predicado verificam habilitado, readonly sem ler valores/texto/estado readonly, disabled/aria/inert/visibilidade/opacity, desconexão/view ausente, ancestrais DOM/Shadow/frame, fieldset, ciclo e uso de resolução isolada em vez de métodos da janela. Os6 testes anteriores de leitura exata preservam contexto explícito, coordenada fracionária, metadata minimizada, troca de receptor e liberação do objectGroup.

O smoke de ponteiro mantém21 casos e acrescenta15: disabled, aria-disabled, opacity0, descendente de botão disabled, host Shadow/frame com aria-disabled; controles positivos readonly e primeira legend de FIELDSET disabled; e alterações tardias disabled/aria/opacity/inert/visibility no mouseover, além de getComputedStyle falsificado no mundo principal em raiz e iframe acessível. Os13 negativos novos exigem zero mousePressed e zero eventos de press/click na página; os2 positivos exigem um clique no receptor original. Mouseover/movimento anterior pode ter alterado a página: zero press não significa ausência universal de efeitos.

BrowserManager/AgentWorld/ActionAgent/HumanInteraction/CDP/Electron são reais no harness, sem modelo, Rust ou chat/UI. O smoke amplo tem Qwen/ShowUI/CDP/SDK/Rust reais, com planner/avaliadores externos e host de fixture, e não atesta qualidade semântica visual. O primeiro build/typecheck recusou inferência circular do tipo Window; anotação explícita corrigiu antes dos checks finais. O native anterior de34 casos usa o predicado intermediário; script/log/relatório ficam preservados, sem renovação para o candidato final de36 casos.

## Limites

A guarda confere o receptor atual retornado pelo hit. Não infere qual controle o modelo pretendia no screenshot. Se uma mudança de estilo/layout antes da admissão altera o receptor que o browser retorna (por exemplo, para um elemento de fundo), o vínculo de geometria/pixels com o alvo original continua pendente. A árvore de identidades não inclui atributos/estilos; árvore igual não prova habilitação do alvo original.

Não confirma efeito/entrega, compatibilidade de toda ação de texto/teclado, pixels internos de canvas, handlers do mesmo nó, Shadow fechado, frames inacessíveis, atomicidade consulta→evento ou ausência de efeito parcial após movimento.3.4 e os gates integrais de privacidade, recursos/lifecycle, intervenção/recuperação/UI, qualidade real, distribuição e desempenho continuam abertos. O limite128 é recusa de disponibilidade, não prova de cobertura ou latência de toda profundidade possível.

24/55 concluídas,31 abertas;124 cenários/63 origens;13 implementadas/37 parciais/13 sem prova;not-attested. Sem alteração de modelos/contexto/flags/orçamentos/critério normativo, conta, download, commit ou publicação.
