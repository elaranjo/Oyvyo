# Linhagem de escopo do grounding até o clique — 3.4/7.1 parciais

## Falha e correção

A assinatura observada reconhece estado material, perfil/aba atuais e documento, mas não representa todo desvio transitório de escopo. O retorno ao mesmo perfil/aba durante grounding podia deixar essa assinatura igual. ActionAgent só admitia sua lease de ponteiro depois da inferência, portanto uma lease nova podia aceitar coordenadas produzidas antes do desvio.

O runtime captura a revisão monotônica do BrowserManager antes de grounding. Sem revisão inteira não negativa não faz inferência visual. Confere a revisão antes/depois da captura, após resposta/erro do modelo, durante autorização e no último read de despacho. Desvio, mesmo com retorno ao mesmo perfil/aba, descarta a proposta e reobserva sem classificar o ocorrido como falha de modelo, pedir ajuda diretamente ou reaproveitar coordenadas.

O comando de clique derivado recebe groundingScopeRevision, metadado interno de proveniência do host, não seletor, capability ou autorização. ActionAgent exige que esse metadado seja válido, atual e exclusivo de clique por coordenadas; não o transfere para ID/AX/outro comando. Confere antes da execução enfileirada, antes de admitir lease de documento/ponteiro e antes/depois das consultas privadas do beforePress. A lease de ponteiro e documento existente continua independente: nenhuma guarda é substituída pela revisão. Sem metadado, comandos manuais conservam seu contrato; o runtime sempre vincula o grounding aceito. Campos de modelo/protocolo Rust não foram ampliados para produzir essa revisão.

## Provas

Quatro regressões de runtime com SDK/captura/modelo de fixture cobrem desvio na captura, resposta do modelo, aprovação e testemunho ausente, sempre sem executar ou registrar resultado. O fluxo retorna ao estado observável original. Oito testes de ActionAgent cobrem clique válido, revisão expirada em fila/movimento/leitura do ponteiro, números inválidos e recusa de transpor proveniência para outro ID. O executor encaminha o mesmo comando ao ActionAgent, sem reconstruir ou remover o metadado.

O smoke_exact_pointer_hit mantém seus onze casos e acrescenta clique com linhagem atual e dois desvios A→B→A: antes da fila e depois de mover o mouse. Usa BrowserManager/AgentWorld/ActionAgent/HumanInteraction/CDP/Electron reais. Os negativos exigem zero mousePressed e zero eventos no documento; o positivo exige um clique no alvo. O frame/modelo/Rust/chat não são executados por esse harness de ponteiro. O smoke amplo tem Qwen/ShowUI/CDP reais com planner/avaliadores externos sintéticos. Seu manager de fixture declara revisão fixa explicitamente; a revisão monotônica real é exercitada no harness dedicado.

## Limites

A revisão detecta mudança do escopo do BrowserManager, não toda mudança visual. Mutação/clone de nó no mesmo documento durante screenshot→grounding, pixel interno de canvas, CSS/handlers e frames não comprovados continuam exigindo seus próprios vínculos. A guarda de hit existente detecta substituição após sua admissão; este incremento não a retrodata ao screenshot. Consulta e evento CDP continuam sem transação atômica. Não fecha3.4 nem7.1 ou seus critérios completos. Modelos, quotas, orçamento, consentimento e critérios normativos preservados.

23/55 concluídas,32 abertas;124 cenários/63 origens;13 implementadas/37 parciais/13 sem prova;not-attested. Nenhum relatório semântico antigo é renovado por este incremento. Sem conta, download, commit ou publicação.

A primeira suíte completa recusou uma asserção legada que exigia comandos sem metadado. A expectativa foi atualizada para exigir groundingScopeRevision=0 da fixture nos dois cliques, mantendo coordenadas exatas e encaminhamento da proveniência. O log reprovado foi preservado.
