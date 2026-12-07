## Context

A referência inspecionada foi a árvore de trabalho de development com HEAD 3851ed2c em 07/12/2026. Há edições locais. O recibo em `openspec/changes/archive/2026-12-05-prepare-public-repository-and-reference-code/marco-b-receipt.md` identifica e83bbdc7c4d3f244bb99425ac18bc9bfd82c7448 como revisão funcional do candidato. A existência do recibo não garante acesso ao objeto Git. Conferir ambos no início da implementação.

## Goals / Non-Goals

Cada lote deve poder ser revisado por um consumidor real, um comportamento observável e um comando. A unidade de trabalho é uma responsabilidade com um dono. Metas de linhas por arquivo, troca de framework, protocolo novo, publicação, migração de histórico remoto e ativação de modelos ficam fora do escopo.

## Decisions

1. **Integração por diferença de conteúdo.** O candidato usa histórico filtrado. Um merge das árvores completas poderia restaurar evidências removidas ou substituir trabalho local. Comparar a base funcional anterior ao Marco B, o candidato e a árvore atual por arquivo. Registrar equivalências já presentes. Recuperar um clone ou bundle verificável se o objeto estiver ausente.
2. **Dependências de abas.** Hoje o registro importa o singleton do dispatcher para instalar listeners e aplicar zoom. O dispatcher consulta e modifica abas. Injetar as duas operações no registro, no ponto onde o aplicativo já monta o runtime de abas. Isso preserva a ordem dos eventos e permite usar um fake pequeno. Manter a consulta por janela e a ordem de iteração implementadas pelo Marco B.
3. **Autoridade sobre IPC.** O processo principal resolve o frame e a janela pelo evento Electron e obtém perfil e partição pelo registry. Para operações assíncronas, vincular o alvo original e verificar se continua válido imediatamente antes do efeito ou da entrega de dados. Reutilizar resolver, schemas e erros por canal. Verificação de origem é distinta de validação estrutural do payload.
4. **Agente.** TypeScript observa e executa. O sidecar continua dono das decisões que seu contrato já autoriza. A extração de projeções puras preserva a distinção entre comando entregue, efeito da ação e objetivo concluído. Cada referência visual tem liberação única. Uma resposta tardia não pode confirmar efeito numa geração mais recente.
5. **Verificação estática incremental.** Classificar módulos pelo papel exercido. Há adaptadores em `src/core`; proibir Electron em todo o diretório imediatamente produziria falsos positivos. Proteger primeiro regras puras e o ciclo conhecido, inventariar exceções e fazê-las diminuir. Reutilizar TypeScript já instalado para resolução de módulos e os controles Cargo existentes.

## Risks / Trade-offs

- Conflito entre correção local e lote do candidato → conservar os dois diffs e caracterizar o comportamento antes de resolver.
- Refatoração muda a ordem de criação de abas ou de limpeza de captura → observar callbacks no fluxo real, inclusive cancelamento e troca de aba.
- Duas changes reivindicam o mesmo comportamento → usar os IDs em tasks.md como ponte. Um teste já suficiente pode ser referenciado com cenário, comando e SHA.
- Fixture comprova decisão local, mas não consentimento de SO, inferência real ou desempenho → registrar cada prova na change responsável. Em caso de dependência externa pendente, não declarar aquele aceite concluído.

## Migration Plan

Executar 1 antes das alterações funcionais. Os grupos 2 a 5 conservam a numeração dos cinco pontos solicitados. Dentro de cada grupo respeitar as dependências indicadas. Aplicar um lote por commit revisável. Reverter pelo commit do lote e repetir seu caso de caracterização. Repetir os testes integrados ao final em clone limpo. A promoção a main pertence ao processo de build oficial.
