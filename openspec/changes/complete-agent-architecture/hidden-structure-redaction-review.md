# Valores ocultos na projeção estrutural

Correção parcial de 2.6/9.2. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. O contrato tipado de expectativa permanece aguardando decisão.

## Falha reproduzida

A estrutura era sanitizada antes de a observação ensinar ao armazenamento privado os valores de metadados/credenciais ocultos. Um valor recém-aparecido em `meta csrf-token` ou JSON inline podia ser repetido no nome acessível de um botão, sem aparecer no texto renderizado ou nos campos de formulário. A observação de página era minimizada, mas a estrutura sanitizada cedo demais era anexada posteriormente e preservava esse valor.

O primeiro fixture fornecia o valor já na leitura inicial. O armazenamento o aprendia antes da captura estrutural e os oito casos passavam: esse resultado não reproduzia a condição necessária. O fixture corrigido faz o valor surgir depois da primeira leitura e o mantém estável durante a captura seguinte. Oito casos falharam antes da correção, cobrindo metadados/JSON e ecos em regiões, blocos, controles e AX. A versão de teste e ambos os logs são preservados.

O produtor nativo executa o `TASK_OBSERVATION` em mundo isolado e o `PageUnderstandingService.captureForAgent` real, incluindo extração AX limitada do Chromium. A função privada `readAgentPage` compilada recebe somente um export de teste, sem reescrever seu corpo. Um adaptador de escopo/documento controlado liga esses componentes ao WebContents do ensaio; ele não representa o proprietário completo de uma tarefa. Os quatro casos antigos com valor oculto retornaram esse valor na projeção estrutural, com e sem armazenamento privado. Dois controles públicos retornaram estrutura sem redação.

## Correção

O host mantém os checks de coerência antes/depois e sanitiza a página antes de projetar a estrutura. Assim, o armazenamento privado aprende os valores atuais antes de `sanitizeObserved`. O adaptador sem armazenamento preserva somente os campos transitórios necessários à redação, antes da remoção do pacote reservado. A comparação de redação passa a descrever a projeção efetiva, e `protected_data_redacted` impede tratar essa estrutura como prova sem perda de privacidade.

Não há nova referência executável, autorização, captura visual ou persistência. Estrutura incoerente continua indisponível, origem redigida continua recusada e o cache compartilhado do serviço continua vazio no caminho agêntico. O corpo de observação oculto não entra na projeção.

## Provas atuais e limites

Três processos Electron finais repetem seis casos cada: público/metadados/JSON, com e sem armazenamento privado. Nos doze casos sensíveis, AX bruto contém o canário sintético, o texto renderizado não o contém, a projeção não o emite e declara redação. Os seis controles públicos continuam disponíveis sem falsa declaração de redação. Cada processo confere seus inputs e encerra antes da remoção do perfil temporário pelo supervisor.

Os oito testes de runtime exigem estrutura disponível e redigida antes da admissão no sidecar, `protectedData=true`, nenhum canário em observações/retorno/diagnóstico/chamadas de planner e nenhuma ação executada. Somente o JS do runtime muda entre os 88 sujeitos acompanhados; Rust e os demais 87 permanecem iguais.

São fixtures públicas sintéticas e provas de componente/admissão; não há modelo real, chat visual completo, consentimento de exportação, operador manual, distribuição assinada ou execução Windows/Linux. Transformações arbitrárias, recursos externos, roots fechadas e mutações posteriores continuam nos critérios abertos de privacidade. Os ensaios anteriores de pacote mantêm seu escopo histórico. Evidência: `docs/evidence/complete-agent-architecture/hidden-structure-redaction`.
