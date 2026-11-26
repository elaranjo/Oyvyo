# Comparação de instruções do ator tipado — variante reprovada

A variante explicitou critérios gerais para navegação, estado de controle e texto documental, sem regras por site. Três processos com o Qwen0.5B e os mesmos três cenários públicos de desenvolvimento resultaram em zero de nove referências. Os três cenários suspenderam em todas as rodadas, com cinco, nove e cinco chamadas de planejamento, respectivamente: 57 chamadas no total. Nenhuma ação foi despachada.

Na baseline anterior, o mesmo conjunto também resultou em zero de nove referências; a navegação foi admitida com predicado inadequado. A amostra não demonstra melhora da variante. O código foi restaurado à baseline anterior; o diff candidato e os resultados estão preservados em docs/evidence/complete-agent-architecture/typed-actor-prompt/. A execução da terceira rodada terminou depois da interrupção, conforme log e ausência de processo remanescente.

A comparação usa cenários conhecidos e não é avaliação holdout, navegador, entrega ou release. O Qwen0.5B permanece escolhido e a capacidade tipada pública continua desabilitada.
