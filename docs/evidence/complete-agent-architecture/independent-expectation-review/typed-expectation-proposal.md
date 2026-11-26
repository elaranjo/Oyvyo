# Decisão proposta: expectativa observável tipada

Status: rascunho para decisão do usuário. Não altera o desenho aprovado nem habilita execução. Qwen0.5B permanece o modelo de raciocínio; Laya e ShowUI preservam os papéis atuais.

## Problema demonstrado

O contrato atual guarda a expectativa como texto livre em `thought`/`expected_effect`. A checagem lexical admite reformulações do comando. Foram implementados revisão semântica independente, vínculo nativo por hash, orçamento durável e rejeição antes da admissão. Os contratos passaram, mas três versões da revisão com Qwen0.5B reprovaram o mesmo conjunto público de seis casos em três rodadas: duas recusaram os nove positivos; a terceira admitiu os nove negativos. Os candidatos foram preservados e o produto anterior foi restaurado exatamente. Não há critério para habilitar essa revisão como autoridade.

## Alteração proposta dentro da fila existente

Completar 5.1 com uma expectativa declarativa, estruturada e validada pelo host. `thought` continua explicação pública, sem ser o único critério observável. O novo contrato privado integra Rust/TypeScript e requer negociação explícita de capacidade, com rejeição segura de pares sem suporte. As 55 tarefas e os critérios atuais permanecem; os contratos de 1.2 entram nas regressões do incremento.

Exemplo conceitual:

```json
{
  "schema_version": 1,
  "task_id": "bound-by-native-host",
  "objective_revision": 2,
  "action_id": "allocated-only-after-validation",
  "before_generation": 8,
  "before_fingerprint": "native-observation-hash",
  "subject": { "kind": "document" },
  "predicate": { "kind": "text_appears", "text": "Public receipt" }
}
```

O modelo propõe somente sujeito e predicado. Identidades, revisão, geração, hash e ID da ação são preenchidos pelo ator a partir do contexto corrente; campos de autoridade propostos pelo modelo são rejeitados. O exemplo não é uma autorização para hardcode de “receipt” ou de qualquer site.

| Aspecto | Proposta concreta |
| --- | --- |
| Sujeitos | Documento atual; controle corrente com ID nativo; recurso nativo de ferramenta com escopo autorizado. |
| Predicados iniciais | Texto passa a estar presente; propriedade observável de controle assume valor; navegação atinge destino autorizado; estado tipado de recurso nativo assume valor. Operadores fechados, sem código JavaScript arbitrário ou regex fornecida pelo modelo. |
| Validade antes da ação | Schema fechado, sujeito atual e único, propriedade observável e compatível com o sujeito, limites de tamanho, necessidade de valor privado explícita e destino/finalidade autorizados. Predicado ausente, mera descrição de comando, referência obsoleta ou propriedade não observável voltam ao planejamento. |
| Segredos | Predicados não levam valores privados brutos a prompts, logs, checkpoint ou memória. Se a comparação precisar de valor protegido, usar referência efêmera do host e exigir reentrada quando ela não existir. |
| Verificação posterior | Operação, predicado observado e impacto no objetivo continuam separados. Satisfazer o predicado não conclui a tarefa nem autoriza ação dependente sem a avaliação correlacionada vigente. |
| Repetição e orçamento | Predicado integra o vínculo da tentativa e o gate de repetição. Correção de planejamento usa o orçamento existente, sem reset e sem defaults inventados. |
| Resultado desconhecido | Falta de evidência, captura incompleta e pixels indispensáveis sem avaliador autorizado continuam incertos. Nenhuma regra textual ou metadado de ShowUI confirma pixels. |
| Migração | Capacidade privada versionada; SDK/ator concordam no contrato antes de planejar mutações. Não converter automaticamente todo texto livre antigo em predicado confiável. Checkpoints antigos continuam históricos e precisam de observação/reconciliação atuais. |

## Limites explícitos

O contrato torna a expectativa verificável e impede que uma descrição de comando ocupe seu lugar. Não prova sozinho que o predicado escolhido representa toda a intenção do usuário. A interpretação do objetivo, a avaliação independente de efeito/impacto e a entrega sustentada continuam em 5.2–5.4, com qualidade real em 9.4. Isso não rebaixa esses requisitos nem transforma um teste de schema em aceitação semântica.

## Implementação e prova propostas

1. Especificar o delta privado e a capacidade; estender os contratos Rust/SDK com parsing fechado, rejeição de versões incompatíveis e testes de round-trip.
2. Projetar os predicados a partir de observações correntes, sem regras por site/widget e sem preencher silenciosamente expectativa ausente.
3. Validar e vincular no ator antes de admitir a ação; guardar o registro mínimo necessário para correlação, histórico e recuperação sanitizada.
4. Transportar evidência antes/depois e a avaliação independente; preservar consumo único e bloqueio de ações dependentes.
5. Executar fixtures de expectativa ausente, comando usado como predicado, sujeito obsoleto, propriedade não observável, destino negado, dado privado, efeito parcial e replay. Repetir pelo SDK e pelo chat/navegador, distinguindo fixtures de qualidade real do Qwen.
6. Reexecutar a matriz de modelos locais com o mesmo Qwen0.5B e manter falhas e critérios não comprovados visíveis. Marcar 5.1 somente quando todos os seus critérios estiverem demonstrados.

Decisão solicitada: adotar essa alteração de contrato na mesma `complete-agent-architecture`, ou revisar o desenho antes de implementá-la. Nenhuma opção troca modelos, autoriza provider externo, cria outra change ou encerra tarefas por transferência.
