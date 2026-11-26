# Seleção de texto renderizado e leitura adicional — incremento de 3.2/6.4

## Caminho ativo e limites explícitos

A expressão TASK_OBSERVATION do runtime lê até 480.000 unidades UTF-16 do innerText do body atual pelo AgentWorld isolado. O teto evita dividir um par substituto. Declara o tamanho original, frames inacessíveis, shadow roots cujo texto não é representado por essa leitura e sinais de containers com scroll/possível virtualização. Esses sinais não provam que todo conteúdo virtualizado foi encontrado, nem que uma leitura do body representa o documento completo.

O host sanitiza o texto e os campos antes da seleção. Sobre o texto sanitizado, seleciona até 16.000 bytes UTF-8 por sobreposição de termos do objetivo; trechos com contexto ao redor das fronteiras ajudam a preservar palavras e fatos. Campos para reasoning continuam limitados a 20, com contagem dos omitidos. Texto que cabe é preservado exatamente; excertos selecionados podem ser não contíguos. A seleção é uma heurística lexical, não busca semântica ou garantia de encontrar toda evidência relevante.

O recorte silencioso adicional de pageText em 5.000 caracteres foi retirado do envio ao Rust. O novo campo content de agent_observe usa a capacidade agent.page-content.v1. Seu contrato fechado contém schema_version, source_utf16_units, observed_utf16_units, selected_utf16_units, selection, document_sha256, query_sha256, limitations e omitted_fields. Hashes são do texto sanitizado e da consulta; consultas/texto bruto não são eventos diagnósticos. Node e Rust rejeitam contagens incompatíveis, hash inválido, limite omitido, duplicado ou desconhecido e campos de autoridade adicionais. Clientes antigos sem content continuam com cobertura desconhecida, sem promoção automática a documento completo.

## Identidade e orçamento de contexto

O Rust vincula content ao fingerprint da observação que recebe. Alterar a evidência selecionada muda a identidade usada para correlação de decisões. No host, a assinatura de alteração da página usa o digest do texto sanitizado capturado, não o trecho selecionado: mudar a consulta não vira intervenção humana ou mudança de documento. O digest descreve somente a leitura limitada; alterações fora dela continuam uma limitação declarada, não uma garantia de detecção.

O prompt Rust volta a priorizar texto pelo objetivo/notas de recuperação dentro do orçamento local. Mostra cobertura, contagem dos campos/controles e limites; omissão não prova ausência. O orçamento total permanece 7.000 bytes após escaping. Se necessário, o alocador reduz seções de evidência mantendo strings JSON completas, priorizando evidência atual e histórico sobre dicas de experiências. Metadados e política não são cortados por uma operação arbitrária no fim da string.

O objetivo completo permanece no estado Rust, mas seu trecho no prompt de ação ainda tem teto de 1.400 bytes, agora declarado. Os avaliadores de efeito/entrega também têm seus recortes explícitos. Portanto este incremento não satisfaz sozinho a preservação integral de objetivo/restrições/resultados exigida em 3.2.

## Consulta adicional já prevista no próximo requisito

Depois de o Rust aceitar uma reconciliação pending/uncertain com nextRequirement.kind=observation, o runtime pode reobservar o mesmo documento, priorizando missing_delivery e next_step antes dos termos gerais do objetivo. Isso ocorre tanto na reconciliação proativa após ação quanto na avaliação de finish. A consulta só ranqueia texto sanitizado no host; não é executada como JavaScript, seletor, navegação ou comando e não substitui o objetivo autorizado.

O próximo ciclo avalia a evidência adicional antes de outra proposta mutável, mesmo se a página não mudou. A mesma consulta normalizada não dispara leituras repetidas para a mesma revisão/digest. Há no máximo quatro consultas distintas por fonte, até 64 fontes no conjunto da sessão. Atingir o limite mantém a tarefa na política de planejamento/recuperação existente; não concede sucesso ou assistência, não reinicia orçamento global e não altera o estado Rust por conta própria. Esse controle de leituras é transitório do host, não um journal/checkpoint durável ou a política completa de recursos de 4.7/6.5.

## Verificação e fronteiras restantes

Testes verificam evidência fora dos antigos 16.000 caracteres, seleção por pedido aceito antes de nova mutação, ambos os gatilhos de reconciliação, palavras nas fronteiras, UTF-16/UTF-8, redaction antes da seleção, identidade estável do documento e rejeição de metadados inválidos. O serviço Rust testa fingerprint correlacionado e estado preservado após rejeição; seu prompt testa observação grande, limites, dados adversariais e orçamento após escaping.

Uma fixture adicional no smoke lê texto tardio em Chromium real e negocia content por SDK/IPC com o release Rust; inclui iframe sandbox opaco, shadow root e container com scroll, sem inferência ou comando executor browser. O restante do smoke usa Qwen/ShowUI locais reais e providers externos sintéticos. Isso não é qualidade de modelo nem chat real completo.

Esses testes não demonstram uma página rica integrada com regiões/AX/layout nem acesso a conteúdo além do teto da captura, a frames inacessíveis ou a dados ainda não renderizados. Não há lookup específico de tabela/região por referência ou paginação arbitrária neste incremento. 3.1/3.2/6.4 continuam abertas para esses critérios e para a matriz real. Ler e sanitizar mais texto pode aumentar custo de captura/CPU; o gate de desempenho continua aberto e não é aprovado por testes de fixture ou pelo smoke.
