## Context

Consulte [proposal.md](proposal.md) para a motivação e as specs desta change para o contrato observável. O projeto já possui loop Rust, adaptadores de navegador/modelo em TypeScript, grounding visual local, Laya e contratos de recuperação em changes relacionadas. Parte do trabalho está em andamento; a implementação precisa primeiro localizar esses caminhos ativos e consolidá-los, não introduzir um segundo loop.

O limite arquitetural é importante: o adaptador sabe o que foi despachado e observado; o planejador propõe o que fazer; somente o runtime pode decidir se houve progresso, se a tarefa acabou ou se ajuda é elegível. Uma ação de ferramenta concluída e uma mudança na página são evidências de execução/observação, não uma decisão de sucesso.

O mapeamento de arquivos, responsabilidades e trabalho das changes relacionadas está em [implementation-map.md](implementation-map.md). Ele distingue a autoridade de estado Rust da coleta/orquestração de evidências em Electron: o sidecar valida efeitos e conclusão; o adaptador pode capturar, solicitar triagem/raciocínio e reportar resultados, mas não substitui a decisão validada pelo sidecar.

```text
Objetivo original + checkpoint
              │
              ▼
       Planejar expectativa
              │
              ▼
     Autorizar e executar ação
              │
              ▼
       Observar página atual
              │
              ▼
  Verificar efeito e impacto ── imagem necessária? ──► modelo de raciocínio visual
              │                                            ▲
              ▼                                            │
    Reconciliar objetivo                          local sem resolução
       ┌──────┼────────┐                                    │
       ▼      ▼        ▼                                    └──► externo maior configurado
    complete pending  uncertain
                │        │
                ▼        └──► investigar/escalar
          próximo passo             │
                                    ▼
                 só runtime decide assistência ou suspensão retomável
```

## Goals / Non-Goals

**Goals:**

- Ter uma única autoridade para ciclo de tarefa, verificação, recuperação, escalonamento, assistência e retomada.
- Preservar identidade e checkpoint entre ações, inferências, intervenção humana e escalonamento.
- Manter separados execução operacional, efeito observado e cumprimento do objetivo original.
- Transformar erros e tentativas sem progresso em contexto útil para a próxima decisão, sem repetir uma hipótese inalterada.
- Garantir que julgamentos de imagem cheguem ao modelo de raciocínio correto e que a falha local possa escalar para o modelo maior configurado.
- Tornar cada transição reconstruível por evidência correlacionada, com logs sanitizados.

**Non-Goals:**

- Classificar sites, campos, autocompletes ou sequências de interação específicas no código de produção.
- Tratar convenções de HTML, acessibilidade ou mudanças de URL como prova suficiente de resultado.
- Treinar ou alterar pesos de modelo online. “Aprender com erros” significa usar a tentativa e seu resultado no raciocínio da tarefa atual e, quando já houver memória adequada, armazenar experiência sanitizada e verificada como hipótese contextual.
- Permitir que Laya, ShowUI, o planejador, o adaptador de navegador ou a UI encerrem a tarefa ou solicitem ajuda fora da política do runtime.

## Decisions

### 1. Runtime único mantém a máquina de estados da tarefa

O runtime Rust conserva o objetivo, identidade da tarefa, revisão do objetivo, aba/perfil, geração da observação, expectativa ativa, resultados, avaliações, hipóteses tentadas, contadores e estado de intervenção. Adaptadores TypeScript enviam observações e resultados tipados; modelos devolvem propostas e evidências; nenhum desses componentes altera diretamente o estado final.

Estados de alto nível devem distinguir tarefa ativa, investigação/recuperação, escalonamento, espera por contribuição humana, suspensão retomável, conclusão comprovada, falha irrecuperável e cancelamento explícito. Limites operacionais não transformam um estado em sucesso. Um teto global preserva contexto e termina em assistência elegível ou suspensão retomável, nunca em abandono silencioso.

**Alternativa rejeitada:** deixar o planejador declarar `finish` ou pedir ajuda diretamente. Isso mistura proposta e autoridade e reproduz o problema de parar depois de uma ação parcial.

### 2. Separar efeito da ação de reconciliação do objetivo

Uma avaliação verifica se a ação produziu a expectativa. Outra reconcilia o objetivo original e determina `complete`, `pending` ou `uncertain`. Uma chamada pode combinar os dois julgamentos quando o contrato suportar, mas os campos, evidências e decisões permanecem distintos.

Após qualquer transição relevante, o runtime obtém observação atual e verifica a expectativa antes de avançar. A conclusão é reavaliada por evidência atual após efeito válido e não espera uma proposta `finish`. Uma ação intermediária bem-sucedida pode deixar trabalho pendente. Por exemplo, digitar é diferente de executar a operação seguinte que produziria o resultado solicitado; o agente precisa reconhecer essa fronteira a partir do objetivo e da observação, não de uma regra de busca.

**Alternativas rejeitadas:** usar a execução do comando como verificação; usar a mudança da URL/DOM como verificação; ou inferir conclusão por palavras-chave e heurísticas específicas do site. Todas podem declarar progresso sem prova da entrega pretendida.

### 3. Registrar evidência e hipóteses por tentativa, sem bloquear tentativas legítimas

Antes de executar, o runtime verifica se a proposta repete uma ação e hipótese sobre a mesma evidência material. Uma repetição sem nova condição é bloqueada e encaminhada para diagnóstico. O modelo recebe o objetivo, o que tentou, o que esperava, o que observou e por que o resultado não correspondeu. Pode escolher outra estratégia, pedir uma observação nova ou propor a mesma operação novamente se demonstrar qual condição relevante mudou.

Essa comparação usa identidade/generação da observação e descrição normalizada da proposta onde disponível, não um detector de widget. Evidência nova pode ser textual, estrutural, visual ou temporal e precisa ter a mesma proveniência da tarefa.

Experiências guardadas entre tarefas são sanitizadas, incluem contexto/proveniência e resultado verificado, e voltam ao planejador como hipóteses. Valores de formulário, screenshots, páginas e consultas brutas não são gravados na memória de recuperação.

**Alternativa rejeitada:** bloquear qualquer segunda tentativa no mesmo elemento ou permitir número ilimitado de retries idênticos. O primeiro impede recuperação legítima após mudança de condição; o segundo cria loops.

### 4. Separar triagem, grounding e julgamento visual

Laya pode triar observações estruturadas e indicar se há evidência suficiente ou se é necessário raciocínio adicional. ShowUI e outras ferramentas de percepção podem localizar alvos e apoiar o grounding de ação. Se a decisão sobre efeito/objetivo depender da imagem, o runtime envia a imagem original e a expectativa ao modelo local ou externo com entrada visual efetiva e capacidade de raciocínio. A saída auxiliar não confirma por si só o efeito.

A capacidade é resolvida pelo contrato ativo/configuração validada do modelo, não pelo nome do provider. Falha de carregamento, limite de imagem, resposta inválida ou capacidade ausente produzem estado tipado inconclusivo. Frames são correlacionados à aba e geração, limitados por dimensão/bytes e mantidos apenas durante a avaliação; logs e memória registram referências/metadados sanitizados, nunca base64.

**Alternativas rejeitadas:** confiar em nome de modelo, provider ou rótulo “vision”; usar descrição de imagem fornecida por um modelo auxiliar como substituto do julgamento; ou degradar silenciosamente uma verificação visual para análise textual.

### 5. Escalar antes de pedir ajuda e centralizar a assistência

O primeiro avaliador pode ser o modelo local adequado. Se falhar, produzir saída inválida, continuar incerto sem investigação útil ou não encontrar próximo passo fundamentado, o runtime usa o modelo de raciocínio maior configurado, preservando o checkpoint. Para imagens, o destino precisa aceitar a imagem original e raciocinar sobre ela. Providers indisponíveis retornam erro à mesma política, sem retries ilimitados.

O runtime decide ajuda apenas após avaliar se há uma observação, ação segura, recuperação ou escalonamento disponível. Dependências exclusivamente humanas podem pedir assistência imediatamente. Nos demais casos, incerteza isolada, erro recuperável e limites suaves não bastam. Quando o ciclo chega ao teto global, o usuário recebe estado explícito e checkpoint retomável; se sua contribuição puder destravar, o runtime formula a pergunta com o bloqueio e as tentativas relevantes.

**Alternativa rejeitada:** interpretar limite local, baixa confiança ou ausência de proposta como necessidade humana. Isso cria o pedido prematuro observado.

### 6. Tratar intervenção humana como entrada do loop, não como recuperação opcional

O runtime recebe eventos de origem de atividade (agente, pessoa ou desconhecida). Atividade humana interrompe novas mutações, invalida plano e avaliações incompatíveis e solicita uma observação depois que a página estabilizar. A tarefa continua com a mesma identidade, objetivo, checkpoint, ledger e orçamento global de ações. Orientação humana pode iniciar uma nova rodada **limitada** de recuperação, zerando somente os contadores locais dessa rodada; contadores históricos de inferência e tentativas nunca são apagados. A retomada não depende de pedido prévio de ajuda nem de nova mensagem do usuário. Alterações de origem desconhecida são reconciliadas sem atribuição falsa.

**Alternativa rejeitada:** detectar intervenção apenas quando o agente está esperando uma resposta humana. O usuário pode intervir para destravar uma tarefa sem que o agente tenha pedido ajuda.

### 7. Fazer integração incremental sem manter contratos concorrentes

Antes de codificar, mapear as mudanças `unify-agent-verification-and-recovery` e `agent-proactive-task-completion` com os requisitos e artefatos existentes, incluindo tarefas já concluídas. Reaproveitar estruturas, testes e componentes válidos; mover/ajustar a responsabilidade de cada comportamento para o runtime autoritativo e registrar tarefas duplicadas como absorvidas ou substituídas na documentação aplicável. Não criar outro loop, verificador visual, detector de ajuda ou memória paralela.

Evoluções do protocolo devem ser aditivas e negociadas, mantendo campos legados opcionais até os dois lados serem compatíveis. Testes unitários cobrem transições e contratos; testes de integração cobrem a entrada real de chat e navegador; avaliações de modelos verificam se o modelo segue as decisões sem transformar um despacho em sucesso. A ativação de produção depende desses gates e de um rollback que preserve checkpoints.

### 8. Usar transições explícitas para o ciclo integrado

| Situação observada | Dono da transição | Próximo estado permitido |
| --- | --- | --- |
| Nova tarefa ou etapa pendente | Sidecar Rust planeja com a observação atual | Ação proposta, investigação ou conclusão candidata |
| Proposta | Sidecar valida alvo, escopo, permissão e dependência do efeito | Aprovada para execução, aguardando consentimento ou rejeitada para reparo |
| Ação despachada | Adaptador informa resultado e observação correlacionada; sidecar valida a associação | Verificação do efeito, recuperação em caso de resultado incerto |
| Efeito ausente, contraditório ou incerto | Sidecar Rust decide; raciocinadores fornecem avaliação e hipóteses | Investigação segura, replanejamento local ou escalonamento externo |
| Efeito confirmado | Sidecar reconcilia a entrega contra o objetivo original | Próxima etapa pendente, conclusão comprovada ou avaliação incerta |
| Saída local sem resolução | Sidecar aplica orçamento e política de recuperação | Modelo maior configurado, estratégia alternativa ou assistência elegível |
| Atividade humana na aba | Adaptador pausa mutações e reporta origem; sidecar invalida propostas antigas | Nova observação e retomada da mesma tarefa após estabilização |
| Teto global | Sidecar preserva checkpoint e escolhe suspensão explícita ou assistência elegível | Retomável, sem sucesso inventado nem encerramento silencioso |
| Cancelamento explícito | Runtime registra cancelamento e bloqueia novas ações | Terminal `cancelled` e UI desbloqueada |

Uma resposta do modelo nunca transita diretamente para `completed` ou `waiting_for_help`: deve primeiro passar pelo validador e pela política do sidecar. A matriz define um único dono por decisão, embora coleta de imagem e chamada de provider ocorram fora do processo Rust.

## Risks / Trade-offs

- **Avaliar cada mudança pode aumentar latência e custo** → verificar transições relevantes, deduplicar avaliações pela tarefa, geração e evidência material, e reutilizar resultado enquanto não houver nova observação relevante.
- **Modelos podem citar evidência fraca ou antiga** → validar referências contra a observação correlacionada e manter o estado incerto quando citação, geração ou aba não corresponder.
- **Detecção de ação repetida pode bloquear uma repetição legítima** → exigir nova condição ou justificativa estruturada, sem proibir a operação para sempre.
- **Modelo maior ou multimodal pode estar desconfigurado** → reportar indisponibilidade ao runtime, preservar checkpoint e solicitar assistência somente quando não houver alternativa segura configurada.
- **Detecção de atividade humana pode confundir origens** → atribuir origem com eventos explícitos quando disponíveis; para origem desconhecida, invalidar o plano e reconciliar sem afirmar que o usuário agiu.
- **Changes abertas contêm tarefas sobrepostas e progresso parcial** → mapear cada requisito a código e evidência de teste antes de implementar; a nova change não deve duplicar trabalho concluído nem deixar dois donos do loop.
- **Avaliação real com modelo externo pode expor conteúdo de página** → usar fixtures sem dados pessoais, enviar apenas o necessário ao destino configurado, respeitar a política de privacidade existente e não registrar imagens ou conteúdo bruto.

## Migration Plan

1. Auditar o caminho real de chat até sidecar e browser; mapear os itens concluídos e pendentes das duas changes relacionadas para este contrato, decidindo qual trabalho será reaproveitado, adaptado ou substituído. Não iniciar uma segunda implementação enquanto houver proprietário duplicado.
2. Fechar contratos tipados e compatibilidade de protocolo para expectativa, observação, efeito/impacto, tentativa, geração, capacidade, escalonamento e estado de retomada.
3. Ligar verificação da ação e reconciliação do objetivo ao runtime único; acrescentar diagnóstico de repetição sem progresso, escalonamento e elegibilidade central de ajuda.
4. Integrar eventos de intervenção e retomada automática; conectar raciocínio visual local/externo por capacidade efetiva e manter falhas explícitas.
5. Validar primeiro transições e fixtures determinísticas, depois a entrada de produção de chat/browser, modelos locais e, quando configurado e autorizado, avaliações externas. Habilitar comportamento somente após os gates de aceitação.
6. Fazer rollback apenas da nova ativação/contrato quando necessário, preservando o checkpoint, a observabilidade e a política de segurança já existente; nunca reverter uma tarefa incompleta para status de sucesso.

## Acceptance Gates

- Nenhum caso de aceitação conclui por digitação, dispatch, clique, URL alterada ou mutação de DOM sem evidência de entrega.
- Uma tentativa que falha informa a próxima decisão; diante de estado inalterado, a mesma hipótese não é repetida sem justificativa.
- Um modelo local que não consegue continuar escala ao modelo maior configurado antes de pedir ajuda; uma imagem vai ao avaliador de raciocínio visual real.
- Laya e grounding visual são consultivos e não encerram verificação ou tarefa.
- Intervenção humana não solicitada pausa o agente e a mesma tarefa retoma automaticamente após reconciliação.
- Toda ajuda tem motivo e estado de elegibilidade correlacionados; nenhum caminho de runtime ativo pode pedir ajuda enquanto houver próxima ação fundamentada ou escalonamento configurado disponível.
- Esgotamento de limites preserva a tarefa e produz assistência elegível ou suspensão explícita retomável, sem falso sucesso nem abandono silencioso.
- Fixtures variadas e variantes sem semântica padrão passam sem regras específicas por site/widget; os exemplos de preenchimento, submissão e seleção são somente instâncias dessa matriz.
