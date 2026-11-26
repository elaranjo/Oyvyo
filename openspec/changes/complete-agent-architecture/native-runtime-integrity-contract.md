# Inventário do runtime exigido antes do spawn — 4.7/10.1 parciais

## Comportamento de produção

O sidecar exige RuntimeBundle verificado antes de iniciar o worker Qwen/ShowUI. O caminho configurado precisa ser absoluto, apontar a arquivo regular executável no Unix e ter manifesto adjacente. Release b11800, alvo nativo, nome do executável, archive/hash de origem e licença são conferidos com os pins compilados correspondentes ao staging. archiveSizeBytes é informativo e precisa ser positivo; ele não autentica os arquivos extraídos. A licença presente no inventário também precisa do hash fixado.

O manifesto aceita no máximo1MiB; a árvore no máximo1024 entradas e profundidade8; arquivos no máximo1GiB e soma inventariada2GiB. Paths portáveis não aceitam traversal/absoluto/backslash/ADS ou componentes vazios. Symlinks e entradas não regulares são recusados. O inventário físico precisa corresponder exatamente aos arquivos declarados mais o próprio manifesto. Hash SHA-256 completo/size e leitura em blocos64KiB verificam cancelamento antes/depois de cada read; não há busca por executável em PATH nem download/fallback nessa fronteira.

O snapshot inclui manifesto, executável, bibliotecas e licença, com tamanho/mtime e inode/dev/permissões no Unix. Conferência final do inventário protege a publicação do testemunho; o runtime verifica novamente antes do spawn, após saúde e antes/depois de aceitar inferência/readiness/reuso. Alteração observada encerra/recolhe o worker e recusa o resultado. HTTP/parsing pode falhar antes da conferência posterior; não há output aceito e a conferência anterior permanece na próxima tentativa. Lançamento sem esse gate só existe nos testes Rust isolados, sem caminho de produção.

models.verified-runtime.v1 é anunciada separadamente de models.verified-load.v1; o SDK exige ambas nos quatro RPCs de carga/inferência/planejamento nativo, mesmo com planner externo. Diagnóstico/estado/cancelamento/unload/shutdown e provider textual independente permanecem disponíveis. Fixtures de hello filtrado não são binários históricos.

O main usa agentRuntimePaths: pacote instalado escolhe sidecar/llama/ONNX exclusivamente dentro de resources/bin, ignorando os três overrides de desenvolvimento; checkout conserva overrides explícitos e converte paths em absolutos. Isso resolve seleção de recursos, não atesta assinatura nem funcionamento ONNX empacotado.

## Evidências

Seis testes Rust novos cobrem inventário/alteração, arquivos ausentes/extras/hash, paths/target/campos desconhecidos/licença pública, limites de manifesto/tamanho, symlink Unix e cancelamento após read/crescimento. Quatro casos SDK adicionais cobrem ausência do novo gate e quatro casos de caminhos cobrem três nomes de plataformas empacotadas e desenvolvimento. Teste de nomes não é execução nativa nesses alvos.

verify_runtime_bundle_integrity.cjs usa cópias de inode distinto do bundle, pesos Qwen originais sem alteração e o binário atual: cinco negativas (manifesto ausente, executável alterado do mesmo tamanho, biblioteca alterada, alvo errado, biblioteca symlink) recusadas; sentinela não executada. Uma cópia válida executa Qwen real com schema fechado; tocar metadados de biblioteca copiada faz recusar inferência/encerrar worker antes da limpeza. SHA de todos os arquivos originais do runtime preservado. Não é adulteração de código mapeado em execução nem autenticidade de arquivo cujo manifesto também foi forjado.

Duas provas hello filtrado removem cada capacidade separadamente, dez recusas pré-transporte cada e limpeza/exit0. Qwen/ShowUI reais repetem carga fria cancelada, recarga/inferência, force e shutdown sem limpeza emergencial. Smoke checkout main/React/preload/IPC/catálogo normal/privado/shutdown passa com o seletor novo; não executa tarefa restaurada ativa nem inferência nesse bootstrap.

## Limites mantidos

Manifesto consistente não é autenticidade: assinatura/notarização do pacote e das bibliotecas continua gate obrigatório. Escritor que altera arquivos e manifesto juntos pode construir inventário consistente; pins de origem não reconstroem/autenticam o arquivo executado. Snapshot é invalidação observável, não imutabilidade/FD selado, e check/open/mmap/races de ativação ou restauração privilegiada de metadados continuam abertos. Ambiente/loader/dependências transitivas exigem revisão própria; inventário não prova biblioteca efetivamente carregada em cada SO. Não há prova nativa Windows/Linux nem pacote instalado/assinado. ONNX/Laya não recebem este verificador.

18/55 tarefas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Todas as obrigações de qualidade/recursos/lifecycle/main/UI/recuperação e distribuição permanecem; planejamento/flags preservados, relatórios anteriores ligados aos candidatos originais.
