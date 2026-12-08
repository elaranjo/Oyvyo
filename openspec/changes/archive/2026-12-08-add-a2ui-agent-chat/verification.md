# Aceitação do chat A2UI 1.0

O percurso usou o painel do Oyvyo no Electron, o preload, o IPC, o sidecar Rust e três páginas de cursos servidas em loopback. Um provedor local simulado respondeu aos prompts do agente. O formulário registrou cada POST recebido e exibiu o comprovante na aba. A aceitação cobre o fluxo de interação do aplicativo com respostas de modelo controladas. A qualidade de decisão de modelos comerciais em sites de terceiros requer uma avaliação própria.

| Percurso | Resultado observado |
| --- | --- |
| Comparação e orientação | Desenho apareceu com 4 horas semanais, Oficina com 6 e Laboratório com 8. A seleção de Desenho e Oficina acompanhou a consulta de progresso e a orientação para investigar os exercícios. O controle de evidência abriu a página de Desenho. |
| Resposta e correção | O agente perguntou a preferência de turma. A escolha Matutina apareceu no formulário. Corrigir para Noturna retirou a autorização antiga e atualizou a revisão. |
| Expiração e retomada | O pedido corrigido expirou com zero inscrições. A pergunta, a resposta, a correção e a expiração continuaram legíveis após reabrir o painel. A retomada produziu outro identificador de autorização. |
| Efeito no site | A aprovação vigente produziu uma única inscrição na turma Noturna. O chat distinguiu preparo, despacho e confirmação. Um teste de runtime também exercitou envio sem confirmação e verificou que o agente suspendeu a tarefa antes de repetir o despacho. |
| Falha de apresentação | A interrupção do transporte do primeiro pedido produziu suspensão. Retomar gerou outro identificador e outra geração de observação na mesma tarefa. |
| Recusa e cancelamento | A recusa encerrou a ação e deixou o compositor disponível. Cancelar durante a espera encerrou a tarefa. Ambos os percursos rejeitaram uma aprovação tardia e produziram zero inscrições. |
| Mudança de página | A navegação antes da resposta invalidou o pedido. O novo pedido identificou a nova URL e geração na mesma tarefa. A autorização antiga não produziu envio. |
| Renderer opcional indisponível | O teste provocou uma falha no carregamento do módulo A2UI. A pergunta permaneceu legível, “Escolho a turma Noturna” foi recebida pelo compositor e a autorização nativa permaneceu acessível. O histórico distinguiu o primeiro pedido que falhou na apresentação do segundo que o usuário recusou. |

Os testes também reproduziram uma colisão entre identificadores aleatórios de observação e o filtro de dados pessoais. A geração das referências públicas evita sequências numéricas ambíguas. A verificação de privacidade permanece aplicada na leitura da página.

## Evidência local

- [Comparação das três fontes](evidence/cursos.png)
- [Revisão da turma corrigida](evidence/revisao.png)
- [Histórico depois da expiração](evidence/expiracao.png)
- [Comprovante na página do curso](evidence/comprovante.png)
- [Autorização com o renderer indisponível](evidence/autorizacao-em-texto.png)
- [Mensagens e registros de envio do percurso completo](evidence/inscricao.json)
- [Motivos de interrupção, pedidos sucessivos e contagem de envios](evidence/interrupcoes.json)

## Reprodução

Com as dependências do checkout instaladas, compile a aplicação e o sidecar. Cada execução abre o Oyvyo com um perfil temporário independente.

```sh
cargo build -p oyvyo-agent-sidecar
npx --no-install tsc -p tsconfig.build.json
npm run build:ui:release
npm run build:preload
node_modules/.bin/electron src/scripts/verify_interactive_course_chat.cjs /tmp/oyvyo-cursos
for caso in unavailable declined cancelled changed text-only; do
  node_modules/.bin/electron src/scripts/verify_interactive_course_chat.cjs "/tmp/oyvyo-$caso" "$caso" || exit 1
done
```

O verificador adicional `src/scripts/verify_chat_panel_reentry.cjs` exercita no painel o ciclo de criação, atualização, evento e remoção da superfície, leitura de conversa anterior, seleção reordenada, campo desconhecido, edição por teclado e ocultação de valor privado.

## Verificações de contrato

- `openspec validate add-a2ui-agent-chat --strict`
- `npm run typecheck`
- `cargo test -p oyvyo-agent-sidecar --bin oyvyo-agent` passou com 654 testes e 14 ignorados.
- As 15 suítes Vitest selecionadas passaram juntas com 1.184 testes. Elas cobrem runtime, integração do chat, exposição de imagem, catálogo A2UI, permissões, IPC, preload, leitura de fontes, percepção visual, estrutura e privacidade das observações.
