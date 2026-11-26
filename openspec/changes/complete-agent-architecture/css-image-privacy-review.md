# Privacidade de imagens com conteúdo gerado por CSS

Incremento parcial de 2.6/9.2/9.3; mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. A expectativa tipada permanece aguardando decisão; modelos, downloads e distribuição não mudam.

## Problema e correção

Texto e campos de formulário não incluem necessariamente `::before`/`::after`. A inspeção de CSS já descobria e retinha credenciais, mas o sanitizador direto deixava `privacy.imageBlocked=false` quando o valor aparecia somente no CSS. O runtime completo já possuía outra proteção: o registro privado da superfície impedia a imagem. O ensaio anterior confirmou as duas condições; não houve frame privado recebido pelo servidor nesse caminho completo.

O sanitizador agora compara a serialização CSS inspecionada com sua minimização por padrões e valores privados conhecidos. Se houver perda de privacidade, trata o conteúdo como potencialmente visível, bloqueando imagens inclusive quando o valor está duplicado no markup/metadados ou aparece codificado em uma representação já protegida. Não cria campos ou referências executáveis. O token HMAC inclui o CSS privado transitório para distinguir mudanças sem expor seu conteúdo. O runtime reconhece também `imageBlocked` como limitação de privacidade e informa a retenção ao avaliador, evitando tratar essa observação como ausência de dado protegido.

Dez casos dirigidos cobrem CSS isolado, duplicação em inline/metadados, valor conhecido literal/Base64, mudança de token opaco, nova sanitização sem pacote transitório, caption pública, metadado realmente oculto e descoberta sem vínculo físico. Oito reprovaram antes; os controles público e oculto já passavam. Os dez passaram depois. Valores descobertos continuam servindo somente à redação, sem autoridade executável.

## Ensaios nativos e alcance

Dois processos anteriores leram CSS real no Chromium: credencial somente na folha externa e valor duplicado em metadado oculto. O pseudo-elemento tem conteúdo/estilo computado renderizável, mas seu valor não está em `innerText`. O sanitizador direto antigo não bloqueava imagens; o runtime com registro privado já não capturava nem transmitia frames da página. Isso é evidência de inconsistência de contrato, não de vazamento anterior do chat.

Nove processos atuais repetem três vezes esses dois casos e um controle público. O sanitizador atual bloqueia os seis privados. O caminho completo continua sem frames da página capturados/recebidos nesses casos. A fixture cancela após a primeira avaliação textual estruturada, que permanece incerta; não se atribui isso a conclusão autônoma ou qualidade real. Nos três controles públicos há clique real, mudança de canvas e imagens originais recebidas pelo HTTP com os mesmos hashes da captura. Planner, capacidade, consentimento e avaliações são fixtures; Chromium, ação, runtime, SDK, Rust e HTTP são reais. Probes de capacidade utilizam imagens sintéticas públicas próprias, separadas dos contadores de frames da página.

Não há OCR nem julgamento multimodal real sobre o texto dos pixels. A leitura do pseudo-elemento confirma a fonte CSS; o controle público prova o transporte de bytes e pixels. Não são ensaios da UI completa de chat, pacote instalado ou modelo real. A presença de uma credencial em qualquer CSS inspecionado é tratada conservadoramente, inclusive em regra inativa/print-only, pois o sanitizador não decide sua visibilidade por modo de mídia.

Três tentativas iniciais do instrumento, derivado do produtor visual anterior, presumiam requisições exclusivamente visuais ou um único plano e reprovaram ao encontrar o fallback textual protegido. Estão preservadas, com fontes, recibos e limpeza. O protocolo final explicita o cancelamento após a primeira avaliação textual; não converte essas falhas em vazamentos do produto. Todos os descendentes observados encerraram antes da remoção dos perfis temporários.

Folhas inacessíveis, dados arbitrariamente codificados, bytes de imagens/fontes/vídeos e mudanças de CSS entre inspeção e captura continuam fora dessa prova; o contrato completo da tarefa 2.6 permanece aberto. Somente dois JS mudam entre os 88 sujeitos compilados; Rust e os outros 86 permanecem iguais. Evidência: `docs/evidence/complete-agent-architecture/css-image-privacy`.
