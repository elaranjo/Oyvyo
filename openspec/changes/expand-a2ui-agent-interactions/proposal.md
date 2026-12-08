## Why

O chat já compara fontes e permite corrigir um campo antes do envio. Quando a tarefa depende de várias preferências ou de uma intervenção na página, o usuário ainda precisa explicar em texto como o agente deve continuar. Ele também precisa reconstruir, pelo histórico, o que já foi encontrado e quais dados mudaram.

## What Changes

- Permitir que o agente componha perguntas com texto, escolha única ou múltipla, caixas de seleção, data, hora e valores numéricos. Reunir campos relacionados em uma resposta validada e manter a alternativa por texto livre.
- Apresentar pedidos de ajuda com a etapa bloqueada, a evidência já obtida e caminhos que o runtime consegue executar, como rever a página após login, investigar fontes públicas ou pular uma fonte.
- Atualizar progresso e resultados parciais durante a investigação. Organizar resultados por critérios em linhas, listas, cartões e abas, preservando a seleção e o acesso às fontes.
- Mostrar evidência em imagem, áudio e vídeo com origem identificável, controles acessíveis e alternativa textual.
- Destacar os valores alterados e o destino antes de pedir nova autorização pelo controle nativo. Aplicar aos componentes o design system do Oyvyo nos temas claro e escuro.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-interactive-chat` passa a cobrir formulários compostos, apresentação de resultados parciais e mídia associada a evidências.
- `agent-loop-runtime` passa a oferecer caminhos executáveis para uma mesma dependência humana e a receber respostas com vários valores.
- `agent-permissions` passa a vincular a revisão das diferenças à proposta e ao destino do pedido vigente.

## Impact

Afeta o catálogo A2UI 1.0 local, os contratos de resposta no IPC, o painel React, a projeção do histórico e as transições de assistência no runtime e no sidecar Rust. O primeiro incremento entrega perguntas compostas e retomada. Os incrementos seguintes entregam resultados e mídia, seguidos da revisão antes da autorização. O aceite usa o painel Electron, páginas locais e um provedor controlado.
