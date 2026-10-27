## 1. Progresso genérico e recuperação

- [x] 1.1 Definir o contrato por etapa para expectativa, observação, resultado confirmado, falha e estado inconclusivo; verificar que uma ação enviada não conclui uma etapa sem evidência do efeito esperado.
- [x] 1.2 Substituir detecção de repetição apenas consecutiva por detecção limitada de estagnação e oscilação associada ao objetivo pendente; verificar que ciclos de estratégias alternadas não reiniciam o progresso sem evidência nova.
- [x] 1.3 Fornecer ao modelo um resumo fiel de resultados e estratégias já tentadas; verificar que a recuperação recebe causas possíveis e evidências de falha, sem repetir a mesma estratégia sem justificativa nova.
- [x] 1.4 Implementar limite de tentativas locais por etapa e transição explícita de recuperação; verificar que o limite preserva objetivo, observações e histórico ao sair do loop normal.

## 2. Escalonamento e assistência

- [x] 2.1 Ligar os sinais de falta de progresso ao roteamento de um modelo externo maior já configurado; verificar que a solicitação leva o estado e as tentativas da mesma tarefa e que a proposta retorna ao executor com validações intactas.
- [x] 2.2 Tratar provider indisponível ou recuperação externa sem resultado verificável; verificar que o agente preserva a tarefa e solicita ajuda em vez de declarar sucesso ou repetir indefinidamente.
- [x] 2.3 Expor estado e motivo da espera por ajuda ao usuário; verificar que espera por ajuda, cancelamento, falha, conclusão e autorização permanecem estados distintos.

## 3. Memória de experiências

- [x] 3.1 Definir persistência minimizada de episódios verificados com tokens de objetivo em hash, classes de ação, efeitos em categorias amplas, proveniência, domínio opcional e hash da evidência de conclusão; verificar que texto bruto de página, objetivo e diagnóstico do modelo não são persistidos.
- [x] 3.2 Recuperar experiências pela semelhança do objetivo e do comportamento observado, usando domínio somente como pista; verificar que uma página sem sinais semânticos compartilhados ainda pode aproveitar uma experiência relevante.
- [x] 3.3 Registrar estratégias como bem-sucedidas somente após evidência de conclusão; verificar que resultados incompletos ou incertos não são promovidos como conhecimento validado.
- [x] 3.4 Incorporar à memória experiências assistidas pelo usuário e atualizar sua confirmação após observar o efeito; verificar que ações com proveniência incerta não são atribuídas ao usuário.

## 4. Intervenção e retomada automática

- [x] 4.1 Observar eventos relevantes na aba da tarefa e registrar sua origem quando determinável; verificar que eventos humanos e do agente são distinguidos e que casos incertos permanecem sem atribuição.
- [x] 4.2 Suspender ações quando o usuário intervém, invalidar decisões baseadas em observação antiga e aceitar orientação no chat durante tarefa ativa; verificar que a orientação reinicia o ciclo de recuperação sem apagar o histórico da mesma tarefa.
- [x] 4.3 Conciliar cada intervenção com o objetivo pendente, preservar alterações feitas pelo usuário e pedir esclarecimento apenas quando o próximo passo continuar ambíguo; verificar o plano retoma do estado atual da página.
- [x] 4.4 Retomar automaticamente após confirmar que a intervenção resolveu a etapa e que o usuário não continua atuando; verificar que não é necessária uma mensagem explícita de devolução e que nova atividade humana invalida a ação preparada.
- [x] 4.5 Pedir ajuda específica antes de abandonar tarefas recuperáveis; verificar que o pedido informa o bloqueio, mantém o contexto acessível e permite retomar a mesma tarefa após orientação ou demonstração.

## 5. Integração e validação da proposta

- [x] 5.1 Integrar contratos, eventos e transições entre sidecar Rust, adaptador do navegador, providers, memória e interface de chat; verificar que o estado da tarefa permanece coerente durante recuperação, escalonamento, intervenção e retomada.
- [x] 5.2 Validar recuperação em páginas de teste com controles não semânticos, estados que oscilam, ações sem efeito e intervenção humana; verificar que os cenários funcionam sem regras codificadas para widget, site ou sequência específica.
- [x] 5.3 Executar validação OpenSpec estrita e verificações de integração do runtime; verificar que requisitos, cenários e contratos de implementação possuem cobertura rastreável.
