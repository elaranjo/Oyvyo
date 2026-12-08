# Aceite no Oyvyo

O Electron executou a aplicação local com o sidecar Rust e perfis temporários. O site de cursos e o provedor de modelo rodaram em um servidor HTTP local controlado pelo teste. Em cada percurso, o servidor registrou exatamente uma inscrição na turma Noturna.

| Percurso | Resultado observado |
| --- | --- |
| [Formulário A2UI](formulario.json) | O usuário retomou a Oficina após autenticação, consultou o horário ilustrado e enviou dias e turno juntos. O histórico registrou três fontes lidas. |
| [Resposta em linguagem natural](texto.json) | Com o renderer opcional indisponível, o usuário pediu a nova verificação por texto, leu a descrição da mídia e informou os mesmos dias e turno pelo compositor. |
| [Correção durante a revisão](correcao.json) | O usuário trocou Matutina por Noturna. A diferença permaneceu no histórico após a expiração. O site recebeu o envio após a nova aprovação. [Revisão](correcao.png) · [Recibo do site](recibo.png) |
| [Mudança de destino](destino.json) | O site trocou o destino enquanto o primeiro consentimento estava aberto. O processo principal rejeitou o ID antigo e o site recebeu um envio em `/updated-enrol`. |

## Painel estreito

As capturas abaixo mostram o painel de 340 pixels no Electron com um histórico controlado. O teste percorreu as escolhas por teclado, leu um turno antigo após reabrir o chat e tentou abrir, em uma janela privada, uma referência de mídia da conversa normal. A janela privada não recebeu o recurso.

| Estado | Claro | Escuro |
| --- | --- | --- |
| Formulário em repouso | [Captura](light-form.png) | [Captura](dark-form.png) |
| Foco do teclado | [Captura](light-focus.png) | [Captura](dark-focus.png) |
| Erro com o rascunho preservado | [Captura](light-error.png) | [Captura](dark-error.png) |
| Resultados por fonte | [Captura](light-results.png) | [Captura](dark-results.png) |
| Revisão de campo | [Captura](light-review.png) | [Captura](dark-review.png) |

Os verificadores são `src/scripts/verify_interactive_course_chat.cjs` e `src/scripts/verify_chat_panel_reentry.cjs`. O primeiro aceita os cenários `expanded`, `expanded-text`, `course` e `destination`. O segundo recebe o diretório de evidências e o tema `light` ou `dark`.
