# Ativação e transferência no chat de produção — 8.2/2.6/3.3 parciais

## Autoridade e ordem do efeito

O caminho `handleChatInput` → `runBrowserTask` oferece `tab_activate` somente quando os callbacks de preparação/transferência, os métodos de inventário/binding e as capacidades nativas de transição/observação estão presentes. O opt-in interno não concede autorização: proposta, contexto atual, consentimento e admissão Rust continuam obrigatórios. Ativação usa o serviço compartilhado; não forja IPC nem libera bloqueios manuais.

Antes do efeito, o callback do chat revalida perfil/partição, janela/lifecycle, origem ativa e destino físico elegível e prepara redação no destino. Depois do despacho, registra o resultado operacional uma única vez, confere inventário ativo independente e solicita a transferência da mesma tarefa ao Rust. Somente o recibo aceito autoriza atualizar o escopo host. Timeout exato da operação de metadados permite recuperar uma vez o mesmo recibo; nunca repetir a ativação física para obter ACK.

O callback de transferência recebe cópia defensiva, revalida o destino, move a assinatura privada de destruição, atividade/cancelamento e o par de mensagens da tarefa, preservando a conversa existente. O runtime conecta CDP ao destino, confere escopo, respeita atividade humana e obtém nova observação com testemunho de documento antes de continuar. Referências DOM/pixels da origem não são evidência do destino. O readback mantém a identidade anterior da ação, mas consulta a view atual do destino; essa consulta entre abas é exclusiva de ativação. Efeito e entrega continuam avaliações separadas.

Cancelamento/perda de CDP depois do efeito preservam resultado incerto e impedem replay. Isso não fecha recuperação genérica ou retomada durável. Ativar B e depois fechar A na mesma tarefa prova fechamento de outra aba; não prova fechamento da própria aba que hospeda a tarefa.

## Privacidade antes da transferência e nas tarefas seguintes

Referências executáveis continuam vinculadas a perfil/aba/origem de criação. Preparação herda somente redação, antes de ocorrer o efeito físico: mesmo que ACK, conexão ou cancelamento impeçam concluir a transferência, a superfície do destino conserva proteção para outra tarefa. O helper não digita, envia ou persiste valores, nem muda autorização da referência antiga.

A superfície física mantém até128 valores próprios e256 herdados, separados; a tarefa conserva até256 valores herdados. Evidência estruturada/observação/marcas retêm os valores privados conhecidos que efetivamente reaparecem no destino, inclusive correspondência em texto decodificado. Se não puder reter um valor observado por saturação, bloqueia futuras observações dessa superfície em vez de esquecê-lo. Destruição libera a superfície. A marca de sanitização é preservada para leituras repetidas e bloqueio de imagens; não recriar o objeto já sanitizado perdendo seu token.

Essa proteção é volátil e restrita aos valores conhecidos. Não demonstra detecção universal, todas as fronteiras de saída, journal, migração de logs antigos ou reconstrução de dados removidos.

## Propriedade de CDP e fechamento

O adaptador remove seus próprios listeners ao trocar de view e vincula mensagens/detach/destruição a view e época da sessão. Respostas de comandos antigos são recusadas sem apagar a sessão nova. Attach concorrente mais antigo não limpa o proprietário mais recente, inclusive em `BrowserManager`. Fechar a origem após transferência não desconecta CDP do destino. Timeout de fechamento tolera view já liberada sem dereferenciar `undefined`; ausência de prova de remoção continua retornando falso, sem inventar fechamento.

## Evidência e limites

`smoke_native_tab_activation_chat.cjs` entra pelo chat/runtime de produção, com ambas as abas criadas pelos serviços reais, Electron/CDP e autoridade Rust/SDK compilados. Oito variantes: aprovação, negativa, atribuição incerta, pinned, navegação pública posterior, CDP indisponível, cancelamento após transferência e fechamento da origem. São sete ativações, cinco entregas controladas, duas interrupções após efeito e uma negativa; o último caso usa duas ações nativas. O harness confere conversa do destino, busy liberado, bloqueios manuais e redação de eco privado no contexto do modelo e da tarefa seguinte. A preparação privada é sem digitação, com valor sintético semeado pelo host.

Planejador, avaliadores, consentimento e flag pinned são fixtures. Atribuição incerta permanece incerta mesmo quando o estado atual permite concluir o objetivo. Não há prova de UI renderizada, modelo real, criação/self-close, observação nativa geral, recuperação completa, arquivo/PDF/clipboard/share, diálogo OS ou pacote instalado. Os relatórios históricos de componente continuam válidos somente para seus candidatos e limites originais.

O relatório do candidato deste incremento está em `docs/evidence/complete-agent-architecture/native-tab-activation-chat/validation.json`. Nenhuma tarefa/origem é promovida por esse incremento:18/55,10/40/13;124 cenários/63 origens preservados; aceite `not-attested`.
