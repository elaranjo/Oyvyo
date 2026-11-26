# Receptor independente dentro do alvo — 3.4 parcial

A contenção DOM não concede autorização para um controle filho. O predicado anterior aceitava o centro de um alvo observado mesmo quando ali existia outro botão, campo, link ou controle semântico. O evento atingia o filho e também podia propagar para o alvo pai.

`targetIsActionable` agora resolve descendentes de Shadow DOM aberto no ponto autorizado e percorre o caminho composto até o alvo observado. Um descendente com controle nativo, papel ARIA interativo, declaração de foco, onclick ou contenteditable impede usar a referência do pai. O código não escolhe outra coordenada nem outro controle: é necessária uma referência atual própria. Spans e SVGs decorativos sem essas declarações continuam válidos dentro do controle original. O predicado é compartilhado pelas validações DOM e AX já existentes.

A resolução possui teto de 32 raízes Shadow e 128 ancestrais; falta de caminho comprovado recusa o hit. Não lê texto ou valores de formulário nessa etapa. A verificação de identidade, geometria, habilitação, foco, documento, revisão e escopo continua independente.

## Provas

O harness `verify_nested_target_actionability.cjs` executa Chromium, VisualPerceptionLayer, ActionAgent, HumanInteraction e CDP reais. Os onze casos incluem oito controles internos independentes e três controles positivos decorativos: span, SVG e span em Shadow aberto. O código anterior despachou uma pressão e um clique com o controle filho no caminho do evento em todos os oito negativos. As fontes/compilado e esse resultado estão preservados em `docs/evidence/complete-agent-architecture/nested-target-actionability`.

Os negativos finais exigem predicado falso, zero pressões e zero cliques. Os positivos exigem uma pressão e ativação do alvo original. Testes de contrato incluem papel ARIA com múltiplos tokens, editabilidade explícita, foco e a travessia de Shadow aberto. Os smokes de texto, select, teclado, mundo isolado e entrada de chat verificam regressões nos caminhos compartilhados; chat usa respostas semânticas/consentimento controlados e flags de agendamento da fixture oculta, sem atestar modelo real ou painel renderizado.

## Limites

Este predicado reconhece declarações genéricas de controle; não infere a intenção de handlers arbitrários registrados apenas por addEventListener em um descendente sem qualquer semântica. Shadow fechado, frames inacessíveis, pixels internos de canvas/imagens/vídeo e handlers do mesmo nó não recebem uma promessa de equivalência visual ou semântica. Não há atomicidade entre consulta e evento. Eventuais efeitos de movimento/hover não são excluídos por zero pressões.

A tarefa3.4 continua aberta para sua conferência integral; qualidade real, intervenção, recursos e distribuição conservam seus próprios gates. Nenhuma tarefa/origem promovida:29/55,26 abertas;18 implementadas/32 parciais/13 sem prova;aceite `not-attested`. Somente Qwen0.5B.


A primeira versão recusou indevidamente um campo autorizado dentro de Shadow DOM ao validar o host externo: o smoke de texto reprovou em positive-shadow-type depois de dois positivos de raiz. A correção limita a resolução de novos descendentes à fase do controle original; os hosts/frames ancestrais somente confirmam o caminho já validado. Três positivos intermediários do harness de controles aninhados não cobriam esse caso e não substituem o candidato final. Fontes/compilados intermediários, resultado de texto reprovado e a fixture unitária inicialmente incompleta (host sem ownerDocument) são preservados. A fixture final exige o percurso completo.
