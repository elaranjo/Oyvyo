# Revisão nativa de proposta — 8.1 parcial

## Vínculo à tarefa e compatibilidade

A capacidade adicional `agent.native-tool-contract.v1` anuncia a operação `agent_review_browser_tool`, a décima oitava operação com ACK de tarefa em protocol.v2. `agent_start` aceita `window_id` opcional, validado e imutável durante a vida da tarefa. O chat fornece a janela da aba e o runtime a encaminha somente quando a capacidade foi negociada. Clientes anteriores mantêm a chamada anterior; uma tarefa sem janela vinculada não pode revisar ferramentas nativas nem receber uma janela retroativamente por retry.

O produtor resolve tarefa, perfil, janela, aba, revisão e observação a partir de AgentService. Revisão exige Planning, observação atual e ausência de ação, conclusão ou efeito pendentes. O envelope da proposta precisa corresponder a esse estado. Allowlist e abas são afirmações do host, não concessões do modelo nem descoberta autônoma pelo Rust; o futuro despacho deve reconferir registro/lifecycle e capacidade viva. Um `tab_activate`/`tab_close` só é revisável quando o alvo pertence ao conjunto declarado pelo host.

## Política e resposta sem execução

A revisão aplica os pisos já definidos nos 13 comandos e todas as regras deny pertinentes, inclusive host/porta explícita usando o mesmo matcher das ações. Allow genérico não reduz o piso. O retorno fechado contém versão, escopo atual, ferramenta, SHA-256 do comando, risco, política e `execution_authorized:false` obrigatório. Não há action ID, lease, aprovação, efeito, incremento de ações ou alteração de fase/orçamento decorrente dessa consulta. `permission:allow` significa política consultiva dentro do contrato, não permissão de despacho.

O digest usa JSON de chaves ASCII ordenadas e UTF-8, normalizando fatores inteiros de zoom para compatibilidade Rust/JavaScript. O SDK retém escopo copiado, ferramenta, digest e piso; não retém o termo find como expectativa adicional. Rejeita versão, campos extras, escopo, digest, ferramenta, risco ou política incompatíveis e qualquer autorização verdadeira antes de promover ACK/contexto/eventos. A correlação de ACK também exige revisão/geração/fingerprint atuais. APIs públicas devolvem cópia defensiva.

## Evidência e limites

Testes de serviço Rust conferem janela imutável, tarefa/escopo atuais, indisponibilidade, aba externa, precedência deny com porta, efeito pendente e ausência de lease/mutação. Testes de protocolo recusam autoridade extra, comandos abertos e listas duplicadas/IDs inválidos. SDK/runtime cobrem negociação, aridade legada, janela, respostas adulteradas e mutação de dados do chamador durante a espera.

`verify_agent_contract_roundtrip.cjs` repete as 18 operações pelo SDK compilado e binário release explícito. Planner e recibos de execução desse harness são sintéticos. `smoke_native_tool_contracts.cjs` cria BrowserWindow/WebContentsView e registro de perfis reais com servidor HTTP local, passa URL/título/texto observados ao Rust e revisa 12 comandos disponíveis, mais zoom inteiro e find Unicode. Confere digest/política/ACK, negativa de share ausente, janela/aba externas e escopos obsoletos, preservando estado Planning/zero ações, página, zoom e abas. Nenhum diálogo ou escrita de clipboard é autorizado. O mapa de abas é fixture; não é E2E do chat com planner real, execução de ferramenta, instalação ou prova nativa em Windows/Linux. Share continua indisponível.

A tarefa 8.1 permanece aberta até completar o contrato de autorização/lease requerido para integração; 8.2 deve expor propostas ao planejamento e despachar pelos serviços compartilhados na fila única, com guardas de 2.6, consentimento, contexto atual e resultado verificável. Não desativar agentBusy nem forjar remetente IPC. Não repetir a revisão como pendência inicial; partir da autorização e integração faltantes. O relatório em `docs/evidence/complete-agent-architecture/native-tool-review/validation.json` registra as verificações e hashes deste incremento. Aceite geral permanece not-attested; nenhuma tarefa ou origem promovida.
