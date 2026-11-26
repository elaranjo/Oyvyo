# Espera pela aba da tarefa — 7.1 parcial

## Comportamento

O host oferece isTaskTabActive ligado à seleção real da janela. A troca de seleção registra uma alteração unknown nas abas deixada/selecionada, inclusive dentro de escopo de ação. Selecionar de novo a mesma aba não avança a sequência. Sair e voltar conserva a invalidação; seleção não comprova autoria humana nem cria demonstração/aprendizado humano.

O runtime aguarda a seleção da aba antes de conectar inicialmente e antes de observar/reanexar no ciclo. Para tarefa já admitida, pausa o estado Rust e aguarda sem nova proposta, ação ou consumo de orçamento. A espera não seleciona abas nem pede ajuda, e continua cancelável. Planejamento em voo recebe abort e espera seu recibo SDK; aquisição/avaliações/guarda de despacho também conferem seleção. Ao voltar, atividade é reconciliada por observação nova na mesma tarefa/histórico/orçamento. A recuperação explícita mantém suas regras: seleção perdida invalida a admissão, sem transformar esse caminho em recuperação automática após restart.

Ações autorizadas de troca de aba continuam usando transferência de escopo/recibo existente, distinta de seleção manual. Os registros unknown conservam essa diferença e a matriz de regressão deve conferir os consumidores compartilhados.

## Evidências e limites

Três testes de runtime cobrem espera inicial sem attachment/planejamento e saída da aba durante planejamento com retomada/cancelamento. Um teste de host confere sair/voltar, origem unknown, invalidação de entrada antiga e seleção idempotente. Dois testes anteriores passam a comparar sequência com baseline após seleção, preservando asserção de nenhuma atividade inventada por cancelamento ou troca de documento. As falhas iniciais de fixture (setup fora do describe, entrega considerada para qualquer texto e sequência absoluta pré-seleção) foram preservadas e corrigidas nos testes.

O ensaio novo pelo chat usa createTab/switchTab via preload real e um planner fixture bloqueado. Enquanto outra aba permanece selecionada, o stream antigo fecha e os contadores permanecem em um planejamento/zero efeitos, com orçamento idêntico no SQLite. A fixture volta pela UI à aba da tarefa; há nova observação/decisão, um efeito físico e ACK durável, sem task ID ou teto novo. O compilado anterior já enviava a segunda solicitação durante a seleção de outra aba; negativo e cópia original do probe são preservados, sem atribuir fontes editadas ao compilado histórico.

Esta prova abrange seleção de aba, não perda de foco do app/janela no sistema, foco de diálogos nativos ou uso manual real sob overlay. UI/overlay e demais estados continuam critérios de8.3/7.1; não se declara interface integralmente desbloqueada pela simples espera. Fixtures de modelos/avaliações/consentimento/foco/oclusão e controle de timing não comprovam qualidade real, operador físico ou runtime instalado/cross-platform. Atividade contínua, ferramentas nativas/OS, gestos/proveniência e a matriz integral de foco/mutações mantêm7.1 aberta.26/55,29 abertas,14/36/13,124cenários/63origens e not-attested preservados.
