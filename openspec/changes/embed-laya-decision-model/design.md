## Context

O runtime atual usa `models.controller` por meio de `ModelClient` para produzir o plano e os comandos estruturados. O Qwen2-VL 2B embarcado atua como scout/critic visual, e `PageUnderstandingService`, o executor e a política de permissões fornecem evidências e limites determinísticos. O campo `models.planning` não representa hoje uma chamada autônoma de planejamento.

Laya é um encoder não autoregressivo para perguntas fechadas; ele não produz texto, screenshots interpretados, planos ou comandos. Os checkpoints atuais possuem janelas pequenas (512 ou 1024 tokens), e os próprios materiais do projeto alertam que a qualidade zero-shot varia por domínio. A integração precisa, portanto, ser curta, opcional, mensurável e removível do caminho crítico.

## Goals / Non-Goals

**Goals:**

- Acrescentar um runtime local de decisão sem alterar os papéis do controlador e do Qwen2-VL.
- Isolar o protocolo tipado e o backend de inferência do restante do agente.
- Usar o Laya em bifurcações fechadas e verificáveis, com timeout, thresholds e fallback previsível.
- Permitir rollout em shadow mode antes de qualquer influência sobre ações reais.
- Manter download, cache, memória, diagnóstico e telemetria sob controle do usuário.

**Non-Goals:**

- Substituir o modelo controlador, criar um novo planejador ou alterar pesos/prompts do Qwen2-VL.
- Permitir que Laya gere, reescreva ou autorize `ActionCommand`.
- Usar a confiança do modelo como evidência de sucesso ou como permissão de segurança.
- Fazer fine-tuning do Laya nesta change; o design deixa o adaptador preparado para trocar de checkpoint posteriormente.
- Enviar estados do Laya a serviços remotos.

## Decisions

### 1. Contrato `DecisionClient` separado de `ModelClient`

Será criado um contrato assíncrono específico para `choice`, `score` e `noul`, com tipos normalizados para opções, probabilidades, confiança, modelo, versão e duração. Um `DecisionGate` transforma o estado do loop em perguntas fechadas, aplica timeout/threshold e converte qualquer falha em `defer`.

Isso evita fingir que Laya suporta `chat()` ou `generate()` e mantém provedores generativos intactos. A alternativa de encaixá-lo em `ModelClient` foi rejeitada porque exigiria respostas textuais artificiais e parsing desnecessário.

### 2. Inferência Node/ONNX in-process atrás de adaptador substituível

A primeira implementação usará runtime ONNX compatível com Node 20 no processo principal, com carregamento assíncrono e execução serializada. O adaptador deverá fixar versões e integridade dos artefatos, expor o mesmo contrato independentemente da biblioteca concreta e evitar dependência de Python/PyTorch na instalação final.

O checkpoint inicial será o bundle ONNX publicado na raiz de `receptron/laya-onnx` (English, 512 tokens), pois é o artefato Node verificável disponível. O contrato exige `instructionLanguage: 'en'` e o gate fornece instruções operacionais canônicas em inglês; uma instrução não inglesa é rejeitada antes da inferência. O estado pode conter texto sanitizado da página/objetivo, mas nunca substitui as instruções canônicas. Um checkpoint multilíngue só poderá substituir o default depois de existir um bundle ONNX verificável e passar pelo mesmo benchmark. A variante typed-decisions só poderá substituir o default depois de benchmark específico do navegador, pois seu fine-tuning publicado cobre outros workflows.

Alternativas consideradas:

- SDK Python oficial em sidecar: oferece máxima proximidade com a referência, mas aumenta tamanho, lifecycle, superfície de distribuição e custo de empacotar Python/PyTorch.
- Serviço HTTP externo: simplifica o processo Electron, mas contradiz o requisito local/offline e amplia exposição de dados.
- Pacote Node comunitário sem camada própria: acelera o protótipo, mas acopla tipos, cache e supply chain do produto a um pacote recém-publicado. Ele pode ser usado internamente pelo adaptador somente após auditoria, pin de versão/licença e testes de equivalência.

### 3. Estados compactos e perguntas estáveis

O gate não receberá o prompt inteiro. Um snapshot canônico e versionado conterá apenas: objetivo resumido, etapa atual, descrição sanitizada da ação proposta, tipo/risco da ação, resumo da observação, status/evidência da última execução, contadores de retry/repetição e ramos válidos. Dados sensíveis serão substituídos antes da tokenização, e o builder respeitará o orçamento do checkpoint.

Os primeiros pontos de decisão serão:

- `pre-execution`: `proceed_to_validation | observe_more | request_replan | defer`;
- `post-observation`: `continue | retry | recover | ask | complete | defer`;
- `loop-recovery`: `observe_more | request_replan | abort | defer`.

`proceed_to_validation` não significa “autorizado”: o comando ainda passa por validação, classificação de risco e confirmação. `complete` só é aceito quando o reconciliador já possui evidência suficiente.

Não serão adicionadas alternativas ao schema do controlador nesta etapa. O Laya decide entre ramos do harness, não entre comandos sequenciais que poderiam ter dependências.

### 4. Máquina de modos `off`, `shadow` e `active`

O default será `off`. Em `shadow`, o gate roda e registra decisão/confiança/latência, mas sempre devolve o caminho legado como resultado efetivo. Em `active`, somente respostas válidas acima do threshold específico do ponto podem influenciar o ramo; todo o resto vira `defer`.

Essa progressão permite construir um corpus de replay e medir cobertura seletiva, discordância, latência e resultados antes de ativar decisões. A alternativa de habilitar o modelo imediatamente foi rejeitada porque confiança publicada não garante calibração no domínio de automação do navegador.

### 5. Fallback preserva semântica, não apenas disponibilidade

Cada chamada terá timeout curto, `AbortSignal` e circuit breaker após falhas consecutivas. Falhas nunca reiniciam uma ação mutável nem avançam um passo. O fallback invoca exatamente a função de decisão já usada naquele ponto antes da integração, permitindo testes A/B de equivalência com `off` e `shadow`.

O Laya não será consultado em autorização, sanitização de URL, confirmação de dados sensíveis ou classificação determinística de risco. Essas decisões permanecem fora do modelo.

### 6. Lifecycle, download e memória seguem o padrão de modelos embarcados

Configurações incluirão modo, checkpoint, threshold por ponto e status. O processo principal possuirá o lifecycle; renderer acessará somente IPC estreito para consultar status, iniciar/cancelar download e habilitar modo. Os pesos não serão incluídos no instalador: serão obtidos sob ação explícita, verificados por tamanho e hash, gravados de forma atômica no diretório de modelos e reutilizados do cache.

Somente uma variante será mantida carregada. O runtime poderá descarregá-la quando desabilitado ou sob pressão de memória. Logs persistentes conterão apenas códigos, variante, latência, confiança e decisão, nunca o estado bruto.

## Risks / Trade-offs

- **Qualidade zero-shot insuficiente no domínio do navegador** → iniciar em shadow, criar fixtures/replays representativos e exigir métricas mínimas por ponto antes de ativar.
- **Confiança mal calibrada para os novos ramos** → thresholds conservadores por pergunta, `defer` explícito e posterior calibração/fine-tuning fora desta change.
- **Peso ONNX e consumo de memória relevantes** → download opcional, uma variante carregada, status visível e unload quando desativado.
- **Bloqueio do event loop ou incompatibilidade nativa do ONNX Runtime/Electron** → executar inferência em worker thread se os testes mostrarem bloqueio e incluir smoke tests nas plataformas suportadas.
- **Supply chain de runtime/modelo recém-publicado** → versões e hashes fixos, licença registrada, auditoria do adaptador e ausência de execução de código baixado.
- **Decisão adicional aumentar latência** → batch das perguntas do mesmo ponto, timeout curto e circuit breaker; falhas retornam imediatamente ao caminho legado.
- **Prompt injection do conteúdo da página influenciar a classificação** → estado rotulado por campos, sanitização, opções fechadas e nenhuma autoridade direta para criar/executar comandos.

## Migration Plan

1. Introduzir contrato, adaptador falso e gate sem ligação com o loop; manter modo `off`.
2. Adicionar runtime/download/configuração e validar inferência contra fixtures conhecidas.
3. Integrar os pontos do loop somente em `shadow`, coletando métricas locais sanitizadas e testes de equivalência.
4. Liberar `active` como opt-in depois que os gates de qualidade, latência e regressão forem aprovados.
5. Para rollback, mudar o modo para `off` ou remover a injeção do `DecisionClient`; o fluxo legado e os modelos existentes permanecem completos.
