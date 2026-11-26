# Transporte privado de expectativa tipada — tarefa 5.1 parcial

O incremento adiciona o campo opcional typed_expectation à resposta Rust de ação e prepara sua validação no SDK. Qwen0.5B e a change permanecem os mesmos. O planejador ainda não produz esse campo; os três caminhos existentes retornam None, omitido pelo serializer. A capacidade agent.typed-effect-expectation.v1 segue sem anúncio. Isto não conclui a seleção do novo planejador, despacho, avaliação posterior ou recuperação.

## Fronteira nativa e transporte

Response é clonável, enquanto BoundExpectation é um vínculo nativo consumível. A tentativa inicial de inseri-lo diretamente no Response reprovou na compilação por ausência de Clone. A solução preserva essa proteção: BoundExpectationReceipt é uma projeção Serialize/Clone, sem Deserialize, obtida por receipt(). Clonar/alterar a projeção não altera o vínculo nativo. A projeção não é aceita pelo parser de propostas como autorização. O teste do core compara sua serialização com a mesma fixture JSON consumida pelo teste TypeScript.

O SDK reconhece somente schema fechado e famílias document/control/native_resource compatíveis com seus predicados. Verifica limites, tipos, booleanos explícitos, texto vazio somente em propriedades textuais, escalares Unicode válidos, controles proibidos, URL HTTP(S) sem credenciais e metadado consistente de referência privada. Não converte thought ou texto livre em predicado. Referência privada bem formada não prova disponibilidade nem finalidade: essas continuam responsabilidade do Host.

O receipt deve coincidir com ação, tarefa, perfil, aba, janela, revisão, geração e fingerprint. Perfil/aba/revisão/observação vêm do contexto da solicitação/sessão; a janela vem do registro nativo conhecido pelo SDK. Receipt ausente com capacidade presente, null explícito, campos extras, schema incompatível, divergência ou receipt recebido sem capacidade são recusados antes de publicar ação, contexto de recuperação ou lifecycle. Finish não recebe expectativa de novo efeito. O SDK devolve cópia própria para impedir retargeting por alteração do payload decodificado.

O registro de janela usado hoje cobre a linhagem normal persistida e a recuperada. Sem registro, o contrato novo recusa; ainda é necessário completar o registro para os demais modos suportados antes da ativação. Não se afirma suporte integral a tarefas privadas ou sem persistência a partir dessas recusas temporárias.

## Verificação e limites

Testes SDK usam o transporte/processo falso existente, start/observe e ACKs de fixture. A associação de janela é uma fixture explícita; não foi adquirida uma janela do sistema. Verificam recepção válida, legado, capacidade ausente, receipt ausente/null, autoridade extra e divergências, preservando atomicidade dos metadados na recusa. Os testes do módulo verificam famílias nativas, flags, limites, Unicode, sujeitos/propriedades e cópia. Não comprovam JSONL nativo positivo desse novo campo, execução de ação, chat/browser, modelo, qualidade semântica ou disponibilidade de recursos privados/nativos.

Os logs preservam a reprovação Clone, três erros de lint por regex de controles e um erro de typecheck de fixture usando import.meta em CommonJS. Foram corrigidos com a projeção de transporte, checagem por code points e caminho de fixture compatível; nenhuma política/validação foi relaxada. Apenas fontes deliberadas deste incremento mudaram; nenhum cargo fmt --all foi executado.

O SDK compilado também inicializou o sidecar release real, confirmou readiness e a capacidade de expectativa desabilitada, e encerrou normalmente. Esse ensaio verifica carregamento/hello somente: não recebe receipt tipado positivo nem executa tarefa/modelo/browser.

Resultados finais, candidato compilado e hashes estão em docs/evidence/complete-agent-architecture/typed-expectation-wire/validation.json. Provas nativas/modelos das etapas anteriores permanecem históricas após recompilar o candidato. Nenhum resultado antigo é promovido a aceite do novo transporte.

## Pendências preservadas

Selecionar parser/schema tipados nos planejadores local/externo com negociação real dos dois pares; vincular o receipt à tentativa pendente no ator/runtime; verificar predicado antes/depois mantendo avaliação independente de efeito/impacto; consumo único, gate de dependência, repetição, histórico sanitizado, recuperação e reentrada privada; registro completo de janelas/recursos; ensaios SDK nativo/chat/browser e Qwen0.5B real. Não anunciar a capacidade antes desses vínculos.

33/55 tarefas, 22 abertas; 21 critérios implementados, 29 parciais, 13 sem prova; 129 cenários/63 origens; not-attested. A tarefa 5.1 permanece aberta. Não houve clipboard, troca/download de modelo, cloud, assinatura, instalação, publicação ou commit.
