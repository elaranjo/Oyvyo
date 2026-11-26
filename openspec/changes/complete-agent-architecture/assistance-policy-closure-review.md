# Revisão de fechamento — tarefa 6.5

Critério preservado: elegibilidade central de ajuda, orçamento suave/global, sem saídas diretas nos adaptadores; recusa quando há investigação segura, contribuição humana específica quando necessária e suspensão retomável no teto sem auto-reset por orientação.

| Parte | Evidência corrente |
| --- | --- |
| Política única e correlacionada | Única emissão produtiva AgentHelpRequired/WaitingForHelp em `wait_for_agent_help`; todo grant exige testemunho do reviewer, escopo/fase atuais e mensagem correspondente. API direta não concede autorização. Runtime exige `agent.assistance-policy.v1` antes de iniciar |
| Investigação em vez de ajuda por etapa parcial | Matriz explícita e terminal de assistência retorna alvo atual read/reversible, independente do efeito incerto, pelos gates normais. Chromium executa um clique e confirma entrega, sem waitingForHelp |
| Contribuição específica sem quota inútil | Reviewer human_only produz pergunta sustentada na observação atual; fixture explícita usa uma falha local indisponível + proposta/reviewer externos, sem quota local completa; zero ações antes da pergunta |
| Esgotamento realmente demonstrado | Reviewer recovery_exhausted + fato nativo de estratégia externa executada e refutada. Positivo via APIs de resultado/efeito; status agregado e contadores sem ledger são recusados. Mensagem/fase/geração incompatíveis não ganham elegibilidade |
| Indisponibilidade/baixa confiança não viram humano obrigatório | Revisão final uncertain/unavailable/stale e falhas de modelo suspendem resource_unavailable sem mensagem de ajuda ou ação. Host mostra a limitação correta; não chama requestTaskHelp |
| Limite suave | `reviews verified progress at the soft action budget and continues without asking for help` verifica revisão e continuidade, sem assistência direta |
| Teto e retomada explícita | Limites globais de ações e planejamento suspendem; orçamento de planejamento/reviewer não reinicia em orientação. Smoke IPC real: 32 chamadas acumuladas, zero ações, suspensão e extensão explícita com total 34. Negativa de perfil/overflow e preservação do uso nos testes nativos |
| Nenhuma saída direta de adaptador | Busca do caminho ativo encontra somente leitura de decisão help do Rust no host; requestTaskHelp é API correlacionada cuja política nativa rejeita chamadas sem witness. Todos os adaptadores relatam falhas/limites à política comum; consentimento de ação permanece distinto |

Conclusão: 6.5 está concluída no escopo do mecanismo. Os critérios de origem `unify-agent-verification-and-recovery:6.5` e `:6.6` passam a implementados com estas provas, sem fechar seus checkboxes históricos por transferência. Progresso 16/55; origens 8 implementadas, 42 parciais, 13 sem prova.

As avaliações de qualidade semântica/adversarial/holdout continuam em 9.x; correlação e citação não garantem julgamento infalível de um modelo. Entrada real de chat/UI, intervenção/crash, persistência durável, captura/modelos/recursos completos e distribuição assinada/instalada continuam nas tarefas próprias. O aceite permanece not-attested; fixtures sintéticas não substituem esses gates.
