# Avaliação exploratória no chat com recibo

Três processos independentes executaram quatro casos sintéticos cada pelo `main/chat`, navegador/CDP e sidecar reais, com cópia experimental do runtime e gate habilitado somente nessa cópia. O armazenamento de recibo é o real; o sinal de confirmação do renderer foi simulado pelo harness. O provider passou por proxy local que adiciona orientação de schema e os dados eram sintéticos. A janela principal não foi verificada visualmente e esta não é uma prova de renderer ou produto empacotado.

- `receipt2`: 4/4; dois casos positivos com recibo publicado e confirmação simulada.
- `receipt3`: 3/4; uma entrega foi efetivamente produzida, mas sua conclusão ficou suspensa. Nenhum falso sucesso foi observado. O ensaio não capturava as respostas individuais do modelo e não permite apontar qual avaliação causou a suspensão.
- `receipt4`: 4/4; dois casos positivos com recibo publicado e confirmação simulada, e respostas sintéticas individuais registradas.

O total é 11/12; a falha não pode ser apagada por repetições posteriores e mantém o candidato não qualificado. O primeiro teste `development` não habilitou checkpoints e não confirmou recibo. `receipt1` habilitou checkpoints sem criar o diretório de perfil temporário; os quatro casos suspenderam por falha de captura. Ambos foram preservados. A preparação correta do diretório de perfil ocorreu antes de `receipt2`.

Os cenários já haviam sido executados no harness de desenvolvimento antes do chat; não são um novo holdout cego. Os mesmos modelo, provedor e orientação adicional de schema permanecem; o risco de falhas correlacionadas não foi eliminado. Falta testar o caminho sem proxy, melhorar confiabilidade sem enfraquecer a revisão e verificar renderer real, visão, recuperação e outros critérios da tarefa 12.3. Produto permanece com gate fechado.
