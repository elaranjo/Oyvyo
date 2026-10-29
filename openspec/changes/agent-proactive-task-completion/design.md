## Context

Consulte `proposal.md` para a motivação e `specs/agent-loop-runtime/spec.md` para o contrato observável. A mudança complementa `unify-agent-verification-and-recovery`, que define expectativas por ação, verificação de efeito/impacto, recuperação, escalonamento multimodal e elegibilidade central de ajuda. Ela não deve criar um segundo proprietário do loop nem uma implementação concorrente da avaliação visual.

O gap está entre a avaliação do efeito de uma ação e o objetivo completo da tarefa. Mesmo que um clique produza a página de resultados, o runtime ainda precisa decidir se aquilo atende ao pedido e impedir ações repetidas sem evidência nova. A decisão de conclusão hoje pode ficar subordinada à proposta `finish` do modelo; esta mudança torna a reconciliação do objetivo uma fase explícita, acionada pelo runtime.

## Goals / Non-Goals

**Goals:**

- Reavaliar o objetivo original com evidências atuais após resultados verificados e transições relevantes.
- Parar quando a entrega estiver demonstrada e manter a tarefa ativa quando o pedido ainda não estiver satisfeito.
- Interromper repetições sem progresso antes da próxima execução e conduzi-las à investigação, recuperação e escalonamento previstos.
- Preservar as decisões de interpretação visual, intervenção humana e assistência centralizada do runtime existente.
- Tornar a sequência e a evidência de cada decisão observáveis e testáveis em páginas variadas.

**Non-Goals:**

- Criar classificadores ou regras específicas para campos, autocomplete, busca, sites, seletores ou convenções semânticas.
- Inferir conclusão a partir de uma mudança de URL, assinatura de DOM, clique enviado ou sucesso operacional.
- Criar outro planejador, outro verificador visual ou outra política de assistência fora do runtime autoritativo.
- Pedir ajuda ao usuário apenas porque uma avaliação ficou incerta, um limite suave foi alcançado ou uma estratégia repetiu.

## Decisions

### 1. Manter cinco verificações encadeadas no mesmo runtime

Cada passo deve manter separados objetivo, expectativa, resultado operacional, efeito/impacto observado e entrega completa. A reconciliação do objetivo vem depois da verificação do efeito; confirmação de efeito não significa automaticamente que toda a tarefa acabou.

```text
1. PLANEJAR      objetivo + expectativa observável
        ↓
2. EXECUTAR      ação autorizada e resultado operacional
        ↓
3. VERIFICAR     efeito esperado + impacto da observação
        ↓
4. RECONCILIAR   objetivo original contra evidências atuais
        ↓
5. DECIDIR       concluir | próximo passo | investigar/escalar | assistência elegível
```

O runtime Rust continua sendo a autoridade sobre essas transições. O planejador fornece propostas e evidências citáveis, e os adaptadores observam/executam; nenhum deles pode encerrar ou solicitar ajuda em paralelo.

### 2. Acionar avaliação de objetivo por evidência, não por `finish`

Após uma avaliação de efeito válida, e quando uma observação atual puder alterar o entendimento da entrega, o runtime solicita uma avaliação estruturada do objetivo original. A entrada contém identidade e revisão da tarefa, passos pendentes, expectativa, ação, observações correlacionadas e tentativas anteriores. A saída contém estado `complete`, `pending` ou `uncertain`, referências à evidência atual e, quando pendente, a próxima ação ou informação que falta.

Uma proposta `finish` ainda pode disparar a reconciliação, mas não é o gatilho exclusivo. `complete` encerra sem outra ação; `pending` volta ao planejamento ou recuperação; `uncertain` busca evidência adicional ou escala. A resposta deve referenciar conteúdo observável da geração atual. A avaliação não é repetida sobre a mesma tarefa, revisão e evidência, evitando custo e ciclos sem informação nova.

Alternativa rejeitada: inferir conclusão com heurísticas de texto, nome de domínio, rota ou mudança de assinatura. Esses sinais podem ajudar o modelo a interpretar a observação, mas não expressam por si só a intenção do usuário.

### 3. Bloquear repetição pela combinação ação/estado e encaminhar para diagnóstico

Antes de executar, o runtime compara a proposta com tentativas anteriores da etapa ainda pendente: tipo e parâmetros normalizados da ação, alvo/proveniência disponível, expectativa e fingerprint de evidência material. Uma proposta equivalente sobre estado materialmente inalterado não é reenviada. O modelo recebe a sequência tentativa → expectativa → observação → efeito/impacto e deve diagnosticar a falha, pedir uma observação diferente ou justificar uma tentativa distinta.

Repetir uma ação continua possível quando o estado mudou de forma relevante ou há justificativa verificável de que a mesma operação agora pode funcionar. O controle não depende de identificar o widget nem presume que ações iguais sejam sempre erradas.

Alternativa rejeitada: bloquear toda segunda ação sobre o mesmo alvo. Isso quebraria interações legítimas, como confirmar uma escolha depois de novo estado ou reexecutar uma ação após corrigir uma condição.

### 4. Reutilizar o roteamento existente para raciocínio e visão

Laya pode triar se a evidência estruturada permite seguir ou se uma avaliação mais forte é necessária. Quando o contrato exigir interpretação visual, somente um modelo com entrada efetiva de imagem e raciocínio visual recebe o frame original junto ao objetivo e à expectativa. Se o modelo local não produzir avaliação ou próximo passo fundamentado, a recuperação usa o modelo externo adequado configurado. Ausência de capacidade, provider ou resposta válida é registrada e segue a política central; não vira sucesso nem pedido automático de ajuda.

Essa mudança integra com os contratos de `unify-agent-verification-and-recovery`; não define um protocolo multimodal paralelo.

### 5. Intervenção e assistência preservam o checkpoint

Atividade humana na aba invalida propostas e avaliações antigas, interrompe mutações concorrentes e força nova observação. Quando a interação do usuário cessar, o runtime reconcilia o objetivo e retoma a mesma tarefa automaticamente. Assistência continua centralizada: só é oferecida se informação humana exclusiva for necessária ou se recuperação fundamentada e escalonamento aplicável estiverem esgotados, sem um próximo passo seguro restante.

### 6. Aceitar comportamento com provas fim a fim, não apenas execução de ferramenta

Fixtures determinísticas e sessões com navegador/modelos reais devem registrar se a entrega ocorreu, quantas vezes uma ação foi repetida, quando a ajuda foi admitida e quais evidências sustentaram o estado final. Uma avaliação real não passa apenas porque houve um clique ou a página mudou. Casos com controles acessíveis e casos sem semântica padrão são variantes de teste; nenhum deles cria uma condição especial no runtime.

## Risks / Trade-offs

- **Avaliação frequente aumenta latência e custo** → deduplicar por tarefa, revisão e evidência material, e executar após resultados verificados em vez de cada mutação cosmética.
- **Modelo pode declarar entrega com citação fraca** → exigir referências atuais, validar que pertencem à observação e manter `uncertain` quando a evidência não sustenta a entrega.
- **Fingerprint pode não detectar estado relevante** → usar o contrato de expectativa/efeito e permitir justificativa fundamentada para repetição; testar mudanças equivalentes e mudanças novas.
- **Fim do objetivo pode ser ambíguo** → manter a tarefa pendente e investigar/escalar; solicitar ao usuário somente a informação exclusivamente humana ou a ajuda elegível.
- **Provedor multimodal pode estar ausente ou malformado** → preservar incerteza e checkpoint, aplicar os limites de recuperação existentes e nunca degradar silenciosamente para uma verificação textual de pixels.

## Migration Plan

1. Verificar o estado implementado dos contratos e da autoridade de loop em `unify-agent-verification-and-recovery`; estender essa autoridade em vez de duplicá-la.
2. Introduzir a reconciliação estruturada de objetivo e ligá-la à saída da verificação de efeito, mantendo compatibilidade de protocolo negociada pela mudança relacionada.
3. Acrescentar o gate de repetição ao ponto anterior à execução e direcionar sua recusa ao fluxo local → externo → assistência centralizada.
4. Executar testes determinísticos e avaliações com navegador/modelos reais; manter a nova decisão desativada ou não conclusiva se um contrato requerido não estiver disponível.
5. Liberar quando os critérios de aceitação não registrarem falso sucesso, pedido prematuro de ajuda ou repetição sem progresso. Rollback desativa somente a reconciliação/gate novos, preservando histórico e limites; o ciclo anterior não deve anunciar verificação de objetivo que esteja desligada.


## Reconciliação de estado — 2026-10-29

As descrições de lacunas no contexto acima representam o diagnóstico que motivou a mudança, não um inventário atualizado de ausência de implementação. A reconciliação em `tasks.md` identifica o que já existe, sua cobertura e os critérios ainda pendentes. Avaliação de efeito, reconciliação proativa, intervenção humana e partes da recuperação já estão no caminho `main/chat.ts` → `browser_task_runtime.ts` → sidecar Rust. A orquestração de I/O e chamadas de avaliação continua distribuída; Rust valida transições e detém o estado autoritativo.

Decisões confirmadas pelo usuário: manter DOM/acessibilidade/CDP como fonte primária, com visão sob demanda devido à demora e aos erros observados no antigo vision-first; manter Laya residente durante a vida do navegador quando instalado, independente do painel. Instalação ausente e preparação não equivalem a serviço pronto.

Aprovação de limpeza de legado está registrada nos itens reabertos 8.5–8.6 de `rust-agent-sidecar-architecture/tasks.md`. Não implica conclusão da limpeza, capacidade multimodal local adicional ou aceitação com modelos reais. O envio de screenshots pelo runtime ativo ainda precisa respeitar `allowRemoteScreenshotAnalysis`; transporte multimodal existente não comprova autorização de exposição.
