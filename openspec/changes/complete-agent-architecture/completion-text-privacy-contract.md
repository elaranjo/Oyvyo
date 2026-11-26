# Completion text privacy — tarefas 2.6 e 5.4, parciais

A avaliação de conclusão contém texto livre produzido por modelo. A minimização
não pode ficar somente na resposta final da interface: os campos também cruzam
o RPC Rust e podem participar do checkpoint. Antes desse RPC, o runtime aplica
a política existente de valores privados a answer, quote, explanation e aos
textos de next_requirement. Enums, identidade e correlação permanecem tipados.

Quando answer ou quote perder um valor protegido, uma conclusão proposta passa
a uncertain, sem answer/next_requirement. Quote removida não vira citação
inventada. Redação somente na explicação interna preserva uma resposta pública
válida. A expansão causada pela redação respeita os limites de 800/400 caracteres
por meio de textos neutros. Um marcador [redacted] não comprova um fato privado;
a exceção é o texto literal da página pública não redigida, com resposta igual
à citação pública atual. Um marcador em outro trecho não autoriza a resposta.

O ensaio adversarial reproduziu, antes da correção, completed=true com o valor
sintético protegido no RPC, embora a interface redigisse a resposta. Os testes
incluem controles de enums, metadados extensos, marcador público literal e corpo
realmente redigido. O ensaio nativo usa Electron, chat/runtime, Rust, SQLite,
ChatPanel e ACK de preload reais; página, avaliador, planner, consentimento e
foco são fixtures declaradas. Não demonstra julgamento semântico do Qwen.

Durante a verificação nativa surgiu outra falha real: finish permite ausência
de expectedOutcome, mas o diagnóstico tentava calcular HMAC de undefined.
O diagnóstico agora omite somente essa referência ausente. A avaliação
independente permanece obrigatória; planner finish não comprova conclusão.
O novo teste reproduz a ausência em vez de inventar uma expectativa no fixture.

Falhas intermediárias foram preservadas: enum de origem page/page_text corrigido;
tipagem do mock corrigida; compilação tsc sobrescreveu o preload empacotado e a
ponte no sandbox falhou. Depois de build:preload, a confirmação real funciona.
O produtor agora exige explicitamente a ponte de entrega antes de iniciar.
Nenhuma dessas falhas é apagada ou interpretada como qualidade de modelo.

Evidência congelada em
`docs/evidence/complete-agent-architecture/completion-text-privacy/validation.json`.
O selo registra resultados, saídas de processos, hashes e limitações. A bateria
nativa cobre cinco saídas adversariais mais controle finish, três processos por
configuração, sem executar ações físicas e sem usar avaliador/modelo real.

Continuam 31/55 tarefas, 24 abertas, classificações 18/32/13 e aceite not-attested.
2.6 e 5.4 continuam abertas: esta política de valores conhecidos não prova
fundamentação semântica de respostas/sínteses, todos os segredos/paráfrases,
qualidade real Qwen, memória inteira ou distribuição instalada. Não altera
modelo, permissões, orçamentos, Rust ou gates externos. O usuário informou que
não há hosts Windows/Linux nem avaliador multimodal real autorizado; seguir no
Mac sem substituir os gates externos por fixtures.
