# Contrato tipado aprovado — primeira etapa de5.1

O usuário aprovou o rascunho de expectativa tipada, na mesma change e mantendo Qwen0.5B. Proposal/design/tasks e quatro deltas existentes agora incorporam a decisão. Os54 julgamentos semânticos reprovados e seu rascunho original permanecem imutáveis. A matriz contém129 cenários:124 anteriores com os mesmos IDs/ground truths e cinco novos, todos ainda sem aceite. Os63 critérios de origem e as55 tarefas foram preservados;33/55 continuam completas.

## Implementado neste incremento

observable_expectation.rs, exportado pelo núcleo Rust, define proposta fechada de sujeito/predicado, limites, tipos compatíveis e separação de valores públicos/referências privadas. Operadores cobrem texto novo, propriedade observável de controle, navegação HTTP(S) autorizável e estado nativo fechado. Não há script ou regex executável do modelo. Autoridades extras são recusadas em todos os níveis.

A validação exige witness nativo de escopo e pré-condição, política de texto público e registro de referência privada. Antes de vincular, revalida os witnesses; mudança de tarefa/perfil/aba/janela/revisão/geração/fingerprint impede até a alocação do ID da ação. O registro validado não implementa Clone ou Deserialize e é consumido pela vinculação. O registro vinculado não concede execução nem confirma efeito/objetivo. A resolução dos valores privados e a observabilidade/compatibilidade real do sujeito dependem do Host de produção, ainda não implementado.

Dezesseis testes novos exercitam parsing/limites/autoridade, privacidade com política fixture, condição já satisfeita/não observável/destino negado, vínculo obsoleto, propriedades incompatíveis e referência protegida ausente. Um teste inicialmente revelou que serde ignorava campo extra na variante unitária Document; substituí-la por variante de struct vazia fechou essa passagem. Falha anterior preservada. A suíte Rust completa passou com480 testes do sidecar e134 do core:614 positivos,9 ignorados. Esses julgamentos de Host são fixtures, não prova semântica ou de modelo real.

Clippy do core também foi executado e reprovou uma regra preexistente de faixa manual em native_tool_observation.rs:84. Não foi suprimida nem alterada fora do escopo deste incremento. O log distingue esse diagnóstico dos testes Rust aprovados; não há alegação de Clippy integral aprovado.

## Integração ainda necessária

A capacidade agent.typed-effect-expectation.v1 é apenas constante no módulo; não é anunciada pelo sidecar. Nenhum comando/protocolo/SDK/runtime foi migrado neste incremento. Os89 sujeitos compilados existentes e o release Rust permanecem inalterados, sem novo aceite de runtime por esse inventário. O módulo testado em cargo test não é uma prova de que o produto já usa o contrato novo.

Próximas etapas obrigatórias: projetar os fatos observáveis correntes do host e recursos nativos; conectar parsing/planejamento/validação e binding ao ator antes da admissão; negociar a capacidade com o SDK; transportar proposta/expectativa e evidências antes/depois; integrar guardas de dependência, consumo único, repetição e orçamento; migrar histórico/checkpoint/retomada sem promover texto antigo ou referência privada ausente; provar SDK e entrada real de chat/browser; repetir os cenários reais com o mesmo Qwen0.5B.5.1 permanece aberta até completar todos os seus critérios.5.2–5.4 e9.4 continuam independentes.

Nenhuma tarefa/origem promovida.21 implementadas/29 parciais/13 sem prova,129 cenários/63 origens,not-attested. O ensaio anterior do clipboard foi reprovado por restauração e não será repetido; seus resultados não foram convertidos em aceite desta etapa.
