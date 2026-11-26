# Execução nativa dos runtimes no bundle macOS arm64

## Escopo conferido

A tarefa 10.2 pede build e inferência real de texto, grounding de imagem e Laya
no pacote macOS arm64, com runtimes incluídos, logs e hashes em execução nativa.
A prova não pode ser apenas execução do checkout. O gate de distribuição da spec
continua exigindo assinatura/notarização e instalação limpa; 10.5 e 10.6 são seus
proprietários independentes. O bundle de desenvolvimento abaixo não substitui
esses gates, nem comprova o contrato Windows/Linux de 10.3/10.4.

O candidato foi construído com electron-builder em saída temporária própria,
sem substituir release/mac-arm64 existente, sem publicação, assinatura ou
notarização. O build UI é corrente; o binário Rust e runtimes fixados são os
mesmos bytes com provas anteriores, sem recompilar entre os ensaios. A árvore
inteira do app é congelada (arquivos e links), além dos recursos de cada prova.
A origem continua sendo worktree suja, com hashes explícitos; HEAD sozinho não
identifica esse candidato.

## Provas e fronteiras

- O main real do `.app` inicia seu sidecar e ONNX pelos caminhos de Resources/bin.
  O perfil é novo, com modelos instalados e configuração embedded preparados
  pelo ensaio. Não é instalação limpa nem teste de download/upgrade.
- Com PATH apenas do sistema, HOME temporário e cwd fora do projeto, o app abre
  a UI React e a ponte sandboxed `createTab`, prepara Laya e responde `Olá` pelo
  Qwen real. O texto aparece no ChatPanel e a captura é inspecionada.
- Depois de fechar o app, um controlador de teste Node separado usa o SDK de
  mesmos bytes extraídos do asar e os executáveis/bibliotecas desse bundle.
  Ele executa Qwen estruturado, ShowUI com imagem PNG real conhecida e Laya com
  estado/perguntas reais. O controlador é ferramenta do ensaio; não é uma
  dependência externa invocada pelo produto.
- A imagem contém botão em x=0,66..0,95 / y=0,58..0,73; o ponto inferido precisa
  cair nesse retângulo. As probabilidades Laya são comparadas ao golden fixado.
  São controles conhecidos de carregamento/inferência, não novo holdout ou
  aceitação de qualidade semântica/visual geral.
- A inferência ShowUI/Laya do componente não é uma tarefa visual comandada pelo
  chat main. Essa integração e a autonomia permanecem nos gates 9.3–9.6. A prova
  distingue expressamente os dois owners em vez de apresentar o componente
  como fluxo completo do app.

Os scripts de verificação de recursos e de carga llama aceitam agora um diretório
de release opcional; os caminhos padrão e hashes aprovados são preservados. Isso
permite conferir o mesmo candidato isolado sem sobrescrever um pacote anterior.

## Falhas preservadas

Development-1 omitiu os manifestos de instalação: a recusa não era prova de erro
na resolução de diretório do produto. Development-2 enviou settings parciais e
não conferiu a recusa do IPC; o provider permaneceu Ollama. Development-3 usa
settings completos, mas observou timeouts; não há atribuição causal conclusiva.
A versão posterior limita o coletor de hashes a blocos de 1 MiB em vez de manter
buffers dos pesos inteiros. O chat passou depois dessa alteração, sem provar
que ela explica sozinha os timeouts anteriores. Component-development preserva
o erro de escopo da variável env no primeiro controle isolado.

Development-4 chegou a resposta Qwen visível, mas tratou fechamento da conexão
CDP como erro antes de observar o término do processo. O produtor final registra
a eventual perda de ACK do comando Browser.close e exige exit=0 do app, além de
exit=0 do componente; não transforma desconexão por si só em encerramento limpo.
Development-5 é o primeiro fluxo completo aprovado. As três rodadas finais usam
perfis/processos novos e produtor congelado; não são boots frios independentes
do sistema operacional. Nenhuma falha intermediária é apagada.

Resultados finais, contagens, hashes, recibos de saída e limitações ficam em
`docs/evidence/complete-agent-architecture/macos-packaged-agent-runtime/validation.json`.
Até existir esse selo, este texto descreve a revisão e não concede conclusão.
Windows/Linux e avaliador multimodal real seguem indisponíveis, conforme o usuário;
Qwen0.5B é preservado. Sem conta/cloud, troca de modelo, commit ou publicação.

## Contraprova repetida e correção do produto

A série original native-final terminou com duas aprovações e uma reprovação por
timeout; não satisfez repetibilidade e não concedeu conclusão. A amostra OS do
thread main Rust mostra load_verified bloqueando o actor. O caminho de abertura
do painel ainda preparava ShowUI se a metadata installed já estivesse em cache.
A preparação antecipada foi retirada conforme visão sob demanda já aprovada;
ver on-demand-visual-preparation-contract.md. O novo ensaio força essa metadata
antes de abrir o painel, mantendo o cenário que podia ativar o problema.

O bundle corrigido tem saída/digest próprios (paths-fixed.json). Somente app.asar
e Info.plist diferem do anterior. A nova série native-fixed e seu recibo de
processo são avaliados separadamente da série reprovada, sem atualizar hashes ou
resultados históricos. As demais limitações de ambiente/integração permanecem.

## Decisão de fechamento de 10.2

A série native-fixed aprovou três processos/perfis independentes com o mesmo
bundle congelado. Os 80 módulos/artefatos compilados conferidos correspondem
aos bytes do pacote. Os três frames foram inspecionados: a resposta Qwen está
visível no ChatPanel. Grounding resultou em (0,73; 0,62), dentro do alvo, e Laya
conferiu o golden. App e componente terminaram com exit=0, sem limpeza forçada,
pesos/recursos preservados e perfis temporários removidos.

O texto integral de 10.2 foi conferido: build do pacote, inferência real de texto,
grounding, Laya, runtimes incluídos, execução arm64, logs e hashes estão
comprovados. 10.2 fica concluída. Essa conclusão é específica da tarefa de
inferência no pacote; os requisitos compartilhados de distribuição continuam
não atestados por assinatura/ambiente limpo e pelos outros alvos. As origens
que pedem todos os sistemas permanecem sem prova, sem promover suas
classificações. 4.7, 9.3–9.6 e 10.1/10.3–10.8 conservam os critérios restantes.

Estado corrente: 32/55, 23 abertas; classificações 18/32/13; not-attested.
