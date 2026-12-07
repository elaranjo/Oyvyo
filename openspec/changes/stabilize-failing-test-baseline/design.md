## Context

A observação inicial em `67c169a` encontrou 68 falhas Vitest em nove arquivos no Node 24.22.1; uma execução anterior identificou duas falhas Rust e 14 ignorados. Há uma change ativa `complete-agent-architecture`; seus gates e evidências não são substituídos por esta baseline. As contagens são fotografia histórica e devem ser renovadas antes de editar.

## Goals / Non-Goals

**Goals:** Resolver todos os casos da baseline e qualquer falha surgida na execução completa relacionada às alterações, mantendo verificações significativas e evidência local reproduzível.

**Non-Goals:** Modularização geral, habilitação de regras de lint, alteração de gates de release, execução de provider real ou aceitação de produção. Falhas de lint independentes não são requisito desta change.

## Decisions

1. **Inventário por caso antes de corrigir.** Registrar o resultado inicial, causa, contrato, resolução e evidência de cada teste, inclusive variações parametrizadas; reexecutar após mudanças. Não assumir que as 68 causas sejam conhecidas. A alternativa de atualizar snapshots em bloco esconderia regressões.
2. **Fixtures fiéis aos contratos atuais.** Fornecer respostas de revisão independente e evidência visual válidas no ponto de chamada; registrar cópias no momento do envio e conferir limpeza posterior. Rever asserções de ordem, mensagens e chamadas sem contornar etapas substantivas. Casos de cancelamento, DOM, visual e recuperação seguem pendentes até exercitarem a condição pretendida.
3. **Permissão por contexto com defesa em profundidade.** Validar a autoridade Rust e o adaptador TS em conjunto; distinguir link sem efeito sensível de campo de documento pessoal, mantendo negação e aprovação para risco real ou desconhecido. Não criar uma exceção global baseada no rótulo.
4. **Auditoria e release fail-closed.** Examinar a divergência de matriz e reconfirmar vínculos antes de atualizar referências; fixtures de benchmark criam sidecar sintético e fixtures de proveniência satisfazem os gates reais. Identificar o upload do candidato e a atestação apropriada sem remover controles. Nunca fabricar evidência de aceitação real.
5. **Rust e instabilidade por reprodução.** Reexecutar testes de timeout e contadores isolados e no workspace, avaliar tempo, recursos e transporte sem expor segredos; verificar testes nativos sob execução conjunta e isolada. Ajustar código ou fixture conforme causa comprovada; não aumentar timeouts arbitrariamente.
6. **Verificação final integral.** Usar Node fixado `.nvmrc` e `npm test`, mais `cargo test -p oyvyo-core --locked` e `cargo test --workspace --locked -- --test-threads=1`. Registrar ignorados e código de saída, com validação focada durante o trabalho. Falhas novas relacionadas impedem encerramento; condições externas bloqueadas devem ser relatadas e não marcadas como sucesso.

## Risks / Trade-offs

- [Atualizar expectativas cedo demais] → Confirmar contratos e verificar as asserções posteriores que antes não eram alcançadas.
- [Aprovação indevida de ação sensível] → Testar campo, destino, contexto desconhecido e deny além do link benigno.
- [Dados visuais apagados antes de inspeção] → Capturar cópia apenas na fixture sintética no momento do envio e testar o descarte no objeto original.
- [Teste isolado esconde instabilidade] → Repetir sob condições de suíte e registrar limites de reprodução.
- [Hash ou fixture artificial aparenta aceite] → Conferir rastreabilidade sem declarar produção ou provedor real aprovado.

## Migration Plan

Aplicar incrementalmente, uma área por vez, preservando trabalho não relacionado. Não há migração de dados ou implantação prevista; reverter o conjunto de código e testes correspondente se uma mudança causar regressão, preservando evidências históricas.
