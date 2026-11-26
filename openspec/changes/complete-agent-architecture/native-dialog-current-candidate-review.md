# Seletor nativo de PDF no Mac desbloqueado

Incremento parcial de 8.2. O produtor `src/scripts/verify_native_pdf_dialog.cjs` usa o dispatcher manual de produção, janela/perfil/aba temporários, diálogo real do macOS e conteúdo público sintético. O input do seletor é feito pelo CUA. Não substitui o planejamento, consentimento ou fluxo completo do agente.

O caso de salvar entregou um PDF de 18.418 bytes. O recibo coincidiu com o SHA-256 do arquivo e o `pdftotext` recuperou o texto público esperado. O caso de cancelar usou o botão nativo e terminou `cancelled`, sem iniciar `printToPDF` nem criar um destino. No terceiro caso, o CUA observou o seletor e o produtor recarregou a origem real; a operação terminou em erro sem captura ou outro PDF. Não houve seleção de um destino obsoleto após essa recarga; esse resultado comprova rejeição da operação, sem atribuir ao CUA um clique que não ocorreu.

A primeira tentativa digitou um caminho absoluto no campo de nome. O macOS o interpretou como nome com separadores e criou um PDF em Documentos; o produtor recusou o resultado porque o destino esperado não existia. Esse arquivo exclusivo foi movido para `before-native-folder-selection/public-receipt-wrong-folder.pdf`, e sua localização original deixou de existir. A repetição usou o seletor nativo de pasta. Uma confirmação de substituição apareceu na fase de cancelamento e foi cancelada; o arquivo já entregue permaneceu íntegro.

Os relatórios e a limpeza ficam em `docs/evidence/complete-agent-architecture/native-dialog-current-candidate`. O processo do ensaio terminou normalmente e o diretório temporário foi removido pelo supervisor depois do exit. Uma consulta CUA após o exit abriu a janela padrão auxiliar do Electron; ela foi encerrada e a ausência do processo foi conferida.

Isso resolve a indisponibilidade da tela para estes casos locais. Não comprova clipboard do SO, cancelamento da tarefa do agente com diálogo pendente, exportação completa pelo chat com julgamentos reais, todos os formatos de arquivo, pacote instalado ou outras plataformas. A tarefa 8.2 permanece aberta e a aceitação permanece `not-attested`.
