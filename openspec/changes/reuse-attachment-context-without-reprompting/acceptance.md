# Aceite local no Oyvyo

O Electron 45.1.0 executou a interface de produção, o preload, o IPC e o sidecar Rust com perfis descartáveis. Um servidor de teste em loopback simulou o provedor e inspecionou as requisições HTTP. Os arquivos e as respostas eram sintéticos.

## Campo de mensagem

Antes da correção, o campo vazio media 120 px de altura com largura zero e continuava com 120 px quando atingia 208 px de largura. Após a correção, manteve 28 px durante os 35 quadros amostrados de abertura, inclusive ao atingir 208 px de largura. O teste de edição verificou Shift+Enter, colagem, teto de 120 px com rolagem, redimensionamento com rascunho, exclusão, envio e inclusão ou retirada de um arquivo.

![Campo vazio em português](evidence/campo-pt.png)

![Campo vazio em inglês](evidence/campo-en.png)

## Contexto do PDF

As contagens representam material do arquivo recebido pelo provedor. As chamadas de decisão e de formatação podem receber a pergunta e a evidência derivada pertinente. O servidor rejeitou o marcador de texto bruto e imagens do documento fora do leitor. No turno independente, verificou também a ausência da data nas mensagens do Controller.

| Pergunta | Modelos chamados | Material do PDF | Diálogos | Resposta e fonte |
| --- | --- | --- | ---: | --- |
| Qual é o prazo na página 2? | text-only | p. 2, 34 bytes de texto | 0 | 17/09/2030 relatorio.pdf, p. 2 |
| Mostre essa data no formato ISO. | text-only | 0 | 0 | 2030-09-17 relatorio.pdf, p. 2 |
| Quanto é dois mais dois? | text-only | 0 | 0 | Quatro. |
| Qual é a cor da maior barra na página 2? | text-only, synthetic-reader | p. 2, 1938816 pixels | 0 | A barra azul é maior. relatorio.pdf, p. 2 |
| Qual era a cor da barra mais alta na página 2? | text-only | 0 | 0 | A barra azul é maior. relatorio.pdf, p. 2 |
| Qual é a cor da menor barra na página 2? | text-only | 0 | 0 | Não encontrei nos trechos disponíveis os dados necessários para este pedido. relatorio.pdf · não foi possível comprovar a leitura com os modelos consultados. Busque um modelo capaz de interpretar imagens. |
| Confirme o prazo na página 2. | text-only | 0 | 0 | 17/09/2030 relatorio.pdf, p. 2 |
| Repita a data no formato ISO. | text-only | 0 | 0 | 2030-09-17 relatorio.pdf, p. 2 |

A última pergunta ocorreu em um novo processo, após mover o PDF original. Reabrir o perfil normal gerou zero chamadas ao provedor antes dessa pergunta. Em modo privado, o segundo processo iniciou sem anexos e sem leituras. O teste procurou o marcador do arquivo privado na pasta do perfil de teste.

No formulário, o primeiro processo preencheu Nome, recebeu outras duas fichas e suspendeu a tarefa por divergência na inscrição. O segundo processo consultou uma página inédita e retomou o preenchimento. A página registrou uma alteração por campo e zero submissões. Duas perguntas concorrentes sobre a mesma data também produziram duas respostas com uma única transmissão da fonte.

## Reprodução

Na raiz do projeto, com o bundle, o preload e o executável de desenvolvimento do sidecar compilados:

```sh
node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs --layout
node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs --layout --english
node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs --draft
node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs --routing --simultaneous
node src/scripts/verify_attachment_continuity.cjs
```
