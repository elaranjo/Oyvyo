# Aceite de anexos no Oyvyo

Execução local em 7 de dezembro de 2026, com Electron 45.1.0, o painel de chat, o preload, os handlers de IPC do projeto e o processo Rust. Todos os documentos e dados do formulário eram sintéticos.

## Interface e formulário

- O envio por Enter de um PDF legível junto de um PDF danificado identificou o item com erro e retornou o prazo com a referência à página 2 do outro PDF. A seleção e o envio dispensaram verificação manual e escolha de modelo.
- No primeiro processo, o agente preencheu Nome. Com a tarefa em execução, o usuário adicionou um PDF e uma retificação em TXT com inscrições diferentes. O chat confirmou o recebimento, exibiu a pergunta sobre qual fonte usar e suspendeu a tarefa. O manifesto protegido registrou três fontes, o campo Nome confirmado e o progresso da tarefa. Até esse ponto o leitor só havia recebido a primeira página do PDF.
- Após encerrar esse processo, o teste moveu os três originais. Outro processo abriu o mesmo perfil temporário, recuperou a referência pelo armazenamento de sessão e restaurou a conversa. A inicialização fez zero chamadas de inferência. A pergunta sobre o prazo recebeu “17/09/2030”, com a referência “ficha-final.pdf, p. 2”.
- Ao escolher ficha-final.pdf no chat, o agente retomou a tarefa suspensa. O site de teste registrou Nome “Alba Neris” e Inscrição “QP-8591”, uma alteração por campo e zero submissões. O painel confirmou a entrega da conclusão ao processo Rust.
- Uma janela privada com o mesmo identificador de perfil abriu sem os anexos normais. Consultou um documento próprio e obteve o prazo da ficha privada. Outro processo privado abriu sem essa ficha, sem inferências e com zero janelas privadas serializadas. A busca pelo marcador do documento nos arquivos do diretório de dados temporário do aplicativo encontrou zero ocorrências.

## Provedor controlado

O servidor HTTP no loopback implementou o protocolo de inferência do Ollama para o teste. No mesmo PDF misto, o Controller textual recebeu o texto da página 2 para localizar a data. O leitor visual alternativo recebeu os pixels da página para identificar a barra azul. Retirar esse leitor do catálogo produziu a orientação para buscar um modelo capaz de interpretar imagens. Uma nova pergunta textual sobre o mesmo arquivo continuou funcionando. As escolhas globais de Controller e Action foram preservadas.

O teste automatizou a seleção de arquivos e a aprovação nos diálogos. As ações no formulário passaram pelo executor CDP do navegador. Os valores e contadores foram lidos no próprio site, que manteve seu estado entre os dois processos. O reinício exercitou o armazenamento e a restauração do projeto com um perfil descartável.

## Provedor real

A execução usou exclusivamente o provedor simulado. O Ollama da conta do usuário estava indisponível. A qualidade de leitura de modelos comerciais e o acesso da conta ficam fora da evidência deste aceite.

## Verificações locais

A rodada final de regressão passou em 906 testes Vitest de 19 arquivos. Os dois testes Rust de contrato de anexos, a verificação de tipos TypeScript e a validação estrita da mudança pelo OpenSpec também passaram.

No arquivamento, a árvore selecionada para o commit foi compilada em uma cópia isolada. Passaram 901 testes da implementação e 164 testes de abas, configurações e recuperação operacional. Nessa cópia, o aceite do compositor, o roteamento do PDF e a retomada do formulário após reinício também passaram.

## Reprodução

Com a interface, o preload, o processo principal e o executável Rust de depuração compilados no checkout, executar a partir da raiz do projeto.

```sh
./node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs --composer
./node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs --routing
node src/scripts/verify_attachment_continuity.cjs
```
