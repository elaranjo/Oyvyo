## Context

Ver `proposal.md` para motivação e `specs/` para comportamento exigido. Hoje a aplicação já tem um crate Rust compilado como addon N-API (`cdylib`), mas a orquestração do agente, o cliente Laya, a inferência GGUF, os provedores e partes da memória ainda rodam em TypeScript/Node. Electron também hospeda a janela, IPC e integração com Chromium/CDP. Os scripts de distribuição atuais cobrem macOS arm64, Windows x64 e Linux x64; essa é a matriz inicial a confirmar contra os artefatos nativos existentes antes de prometer suporte.

Os papéis escolhidos são explícitos: Qwen2.5-0.5B-Instruct local para reasoning, ShowUI-2B para grounding visual, e Laya como serviço de decisão permanente do browser quando instalado, residente durante a vida do navegador e independente do painel. Os usuários pediram que downloads e reparos aconteçam pelo painel de configurações do próprio Oyvyo. O catálogo atual tem metadados de projetor (`mmproj`), mas artefato/compatibilidade exatos precisam ser confrontados com a origem antes de marcar ShowUI como instalado. O app também tem histórico de configurações sob o ID legado `ybytu`, escolhas por papel de provider e um incidente em que `pass` como substring classificou "Passagens" como senha.

## Goals / Non-Goals

**Goals:**
- Criar uma fronteira de processo estável entre a aplicação Electron/Chromium e o runtime Rust, para migrar o core sem manter duas implementações de produção.
- Preservar o Laya instalado ativo desde o startup do navegador, mantendo preparação e recuperação assíncronas e sem bloquear janela, navegação ou entrada do usuário.
- Empacotar runtime e dependências nativas para que uma instalação limpa funcione sem Node, Rust, llama.cpp, Ollama ou outro runtime instalado pelo usuário.
- Manter comportamento de decisão e ações verificável por fixtures/replays antes de remover os caminhos Node atuais.

**Non-Goals:**
- Substituir Electron/Chromium ou redesenhar o produto e o modelo visual existente.
- Tornar modelos cloud ou Ollama obrigatórios; são opções de backend.
- Distribuir ou embutir pesos de modelos no instalador base quando isso elevar excessivamente o tamanho; os modelos podem ser baixados pelo aplicativo.
- Ampliar nesta mudança a matriz de sistemas operacionais além das plataformas já visadas, sem uma decisão explícita baseada em build e validação reais.

## Decisions

1. **Sidecar Rust executável como dono do agente; Electron como adaptador de navegador e interface.** Criar um binário Rust independente, iniciado como filho privado pelo processo principal. O sidecar passa a ser dono do loop do agente, roteamento, inferência local, conectores de modelo, memória e política de execução. Electron mantém janela, menus, armazenamento seguro de credenciais quando necessário, integração com CDP/Chromium e ações que dependem do contexto da página ou do sistema operacional. Isso realiza a separação pretendida sem tentar remover Electron/Node onde Chromium ainda os exige. Alternativas: manter N-API (não isola falhas nem elimina o core Node) ou trocar de framework desktop (escopo maior e não necessário para esta arquitetura).

2. **Protocolo do agente versionado sobre stdin/stdout, com eventos JSON Lines.** O Electron inicia um processo por perfil de navegador e negocia versão/capacidades no handshake. Cada pedido leva versão, id de correlação, tipo e payload validável; respostas e eventos usam envelopes tipados. stdout fica reservado ao protocolo, logs vão para stderr. Limites de tamanho, tempo, backpressure, cancelamento, encerramento gracioso e rejeição de mensagens incompatíveis fazem parte do transporte. A comunicação Electron-sidecar não abre porta. Para usar o runtime oficial de inferência, o sidecar pode supervisionar workers llama.cpp no loopback `127.0.0.1`, em porta efêmera e com chave por processo; esses workers não são expostos à rede e não são acessíveis pelo renderer. Alternativas: integrar o llama.cpp diretamente por FFI (menor número de processos, mais acoplamento de build/link por plataforma) ou manter inferência em Node (não reduz a dependência Node desejada).

3. **Electron retém execução concreta de I/O da página; Rust planeja e autoriza.** Uma observação identifica perfil, aba, URL/origem e geração da página. Para DOM/CDP, Electron captura a observação e executa comandos limitados; para cada ação devolve resultado, estado e referência da observação consumida. Se a página/navegação mudou, Rust deve pedir uma observação nova em vez de reutilizar coordenadas ou seletores antigos. A política de permissão fica no core Rust, e o adaptador aplica a decisão/consentimento aprovado. DOM/acessibilidade é o caminho normal; screenshot/ShowUI só ocorre por escalonamento explícito. Alternativas: colocar CDP dentro do sidecar (acopla Rust a Electron/Chrome e amplia a superfície de permissões) ou manter o loop de decisão no Electron (duplicaria o core que se quer retirar).

4. **Laya no sidecar desde a inicialização, com preparação paralela e degradável.** O processo Rust inicia o estado de serviço imediatamente e prepara artefatos e sessão ONNX em tarefa de fundo, sem aguardar essa tarefa para a janela ou para navegação. As interfaces de decisão aceitam estado `warming/unavailable` e aplicam a política de fallback existente até Laya ficar pronto. Manter a sessão residente durante toda a vida do browser; não aplicar cooldown de fechamento de chat ao Laya. Emitir progresso para UI. Usar um runtime Rust de ONNX Runtime, sujeito a prova de equivalência com fixtures determinísticas de Laya antes da migração. Alternativa: subprocesso Node para Laya (mantém runtime e implementação duplicados) ou carregar modelo sincronamente (pode travar inicialização e UX).

5. **Isolar llama.cpp atrás de uma interface Rust e fixar versões/artefatos.** O sidecar Rust é dono do ciclo de vida e das chamadas de inferência; inicia workers `llama-server` incluídos no pacote, com versão/hash fixados, configura os caminhos dos pesos a partir do diretório Oyvyo gerenciado e mantém raciocínio e visão como workers separados. As chamadas compatíveis com OpenAI usam apenas loopback, porta efêmera e chave privada. O app distribui o runtime e bibliotecas necessários, sem `node-llama-cpp` ou instalação llama.cpp do usuário. Para ShowUI, exigir identificação verificável de modelo, projetor compatível, origem, revisão e hashes; a capacidade não é anunciada como pronta antes da prova de inferência real com o par correto. Se não existir par suportado, manter capacidade indisponível com erro informativo — não fabricar projetor nem trocar silenciosamente o modelo. Alternativa: ligar diretamente à API C/mtmd via FFI (menos um processo e loopback, mais complexidade de build/link por plataforma) ou manter inferência em Node (não reduz a dependência Node desejada).

6. **Migração em fatias verticais com uma única implementação ativa por capacidade.** Primeiro congelar contratos e fixtures; depois ligar Electron ao sidecar sem alterar UX; migrar execução, armazenamento e modelos por capacidade; remover cada caminho Node somente após equivalência e verificação do pacote. Durante desenvolvimento, adapters/fakes podem permitir trabalho sem modelos reais, mas produção deve expor uma única autoridade por comando e estado. Persistência SQLite usa versão de esquema e migração transacional com backup recuperável; credenciais são transferidas sem imprimir segredos em protocolo ou logs. Alternativa: reescrever tudo de uma vez (alto risco de regressão e difícil localizar a quebra).

7. **Empacotar por alvo com lookup explícito e teste de instalação limpa.** O Electron resolve o executável do sidecar e as bibliotecas do llama/ONNX por `process.resourcesPath` no pacote e por caminho configurado no modo de desenvolvimento. Cada release deve incluir os binários compatíveis, permissões executáveis, licenças e metadados de modelo/runtime. Manter inicialmente os alvos já declarados (macOS arm64, Windows x64, Linux x64) e liberar apenas quando instalador e smoke test passarem em máquina limpa sem toolchains instaladas. Alternativas: procurar no PATH (dependência invisível de máquina) ou baixar o engine executável em runtime (falha de rede e cadeia de suprimento no primeiro uso).

8. **Preservar escolhas e fazer o app operar os downloads.** O catálogo fixa Qwen2.5-0.5B-Instruct como reasoning e ShowUI-2B como visão; a Settings UI inicia/lista/verifica/completa/reinstala os pesos com eventos do sidecar, sem instruir o usuário a usar shell. Ollama pode listar modelos do endpoint escolhido e mantém provider/model por papel persistidos, sem startup sobrescrevendo-os por um default. Na inicialização, migrar diretórios de dados/configuração `ybytu` para `oyvyo` sem descartar seleção ou modelos. Alternativa: depender de instalação externa/manual de pesos (não corresponde à experiência pedida) ou aplicar defaults sobre preferências já salvas (causa divergência entre UI e inferência).

## Risks / Trade-offs

- **Duas implementações durante migração podem divergir** → portar os testes/fixtures existentes para contratos do sidecar, comparar resultados de replay e remover o caminho antigo por capacidade assim que a equivalência passar.
- **Sidecar pode encerrar, travar ou ficar em versão incompatível** → timeout de handshake, health/status assíncronos, reinício limitado com backoff, erro visível e nenhuma repetição automática de ação cuja execução seja incerta.
- **Workers nativos e runtime variam por arquitetura/OS** → fixar release/hash, restringir workers a loopback com chave privada, validar shutdown/restart e testar pacote instalado em ambiente limpo por alvo.
- **A API multimodal do engine e o par ShowUI/mmproj podem ser incompatíveis** → gate de compatibilidade com proveniência, hash, execução de imagem de referência e falha explícita; manter o caminho visual desabilitado se o par não puder ser comprovado.
- **Transferir memória SQLite ou credenciais pode corromper estado ou expor dados** → migração transacional, backup antes de alterar, permissões por perfil e testes de rollback; credenciais não atravessam logs e usam armazenamento seguro do sistema.
- **Baixar pesos e runtime consome disco, dados e memória** → downloads canceláveis em arquivo temporário, verificação antes de ativar, progresso/estimativa e limites configuráveis de threads/memória; Laya mantém residência conforme requisito, ShowUI é sob demanda.
- **O sidecar diminui dependência de Node, mas não remove Node do Electron** → manter claro o limite do objetivo: remover dependências de produto/inferência Node e addon N-API, preservando o runtime necessário à shell Electron.

## Migration Plan

1. Registrar inventário de capacidades, eventos, persistência, permissões, artefatos e dependências Node; fixar plataformas, nomes/papéis dos modelos e contratos de referência, incluindo fixtures dos incidentes de permissão, seleção persistente de modelo, visão remota e ações SPA.
2. Provar builds mínimos do sidecar e protocolos em cada alvo, além de ONNX Laya e a viabilidade de llama.cpp/ShowUI com artefatos reais. Resolver bloqueios de proveniência do projetor antes de prometer suporte visual local.
3. Adicionar transporte e supervisão no Electron; empacotar o binário em dev e release. Inicialização falha/atrasada não bloqueia startup do browser.
4. Migrar planejamento/ações e adaptador browser, depois persistência e provedores, com replay comparativo e uma autoridade de produção por capacidade.
5. Migrar Laya e depois os modelos GGUF: manter Laya residente e não bloqueante; preparar ShowUI só quando o painel exigir visão.
6. Migrar esquema da memória e dados/configuração `ybytu` com backup, versão e rollback; preservar configurações, modelos baixados, providers/modelos por papel e credenciais por perfil.
7. Remover N-API, dependências e caminhos duplicados de Node por último. Gerar instaladores e validar numa máquina limpa para cada alvo suportado.

Rollback: se uma fatia falhar antes da remoção de sua implementação legada, desabilitar o despacho para o sidecar naquela capacidade e reabrir o caminho anterior; restaurar o backup SQLite se migração de dados não completar. Depois da remoção de um caminho legado, o rollback requer reverter o pacote/aplicação para a versão anterior, sem tentar repetir ações que possam já ter sido executadas.

## Open Questions

- Nenhuma decisão de arquitetura está pendente. A lista concreta de artefatos multimodais ShowUI, com projetor compatível e hashes verificáveis, é um gate explícito de implementação descrito acima; não altera a arquitetura escolhida.

## Reconciliação de estado — 2026-10-29

O contexto inicial descreve o ponto de partida da migração; o sidecar já é o caminho de produção. A remoção integral do legado não foi concluída: itens 8.5 e 8.6 foram reabertos e detalham o escopo de limpeza aprovado. O `LayaCoreRouter` heurístico deve receber nome que não o confunda com inferência ONNX. A comparação sintética com mocks não é evidência de latência fim a fim.

Laya é permanente quando instalado. A preparação atual pode baixar artefatos ausentes; o esclarecimento do usuário não é prova de que instalação ausente já seja tratada como condição separada em todos os caminhos. Nenhuma implementação foi alterada nesta reconciliação.
