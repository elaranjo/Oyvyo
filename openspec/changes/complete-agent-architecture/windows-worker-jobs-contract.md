# Posse da árvore de workers no Windows — 4.7 parcial

O Windows anteriormente usava somente Child::kill/wait: encerrar o líder não encerrava seus filhos. O caminho agora cria um Job Object anônimo com KILL_ON_JOB_CLOSE e atribui o processo durante CreateProcessW, usando PROC_THREAD_ATTRIBUTE_JOB_LIST. A atribuição ocorre antes da primeira thread executar; não há janela entre spawn e AssignProcessToJobObject. O job não permite breakaway e seu handle não é herdável. Esta é contenção de processos associados ao job, não uma sandbox contra processos externos/serviços privilegiados. [Criação atômica recomendada pela Microsoft](https://devblogs.microsoft.com/oldnewthing/20230209-00/?p=107812/), [Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).

## Posse e finalização

WorkerCommand expõe somente programa/args/env/env_remove, fixando stdin/stdout nulos e stderr herdado. Unix conserva Command::process_group e sua estratégia de líder não reaproveitado. Windows usa CreateProcessW com aplicação absoluta, ambiente Unicode explícito e lista de somente três handles stdio. O Job Object fica fora dessa lista. Os valores de atributos continuam vivos até destruir a lista; seu buffer é alinhado e limitado. OwnedHandle fecha job/processo/thread/stdio, sem implementações manuais de Send/Sync e sem sinalizar nomes globais/PIDs. Falha em configurar/atribuir/conferir o job recusa o lançamento, sem fallback sem contenção. [Atributos de criação](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute).

Polling do líder terminado passa por stop antes de publicar status. stop solicita TerminateJobObject e espera até ActiveProcesses=0 e o handle do líder sinalizado, dentro de5s. Preserva o exit code anterior do líder. Erro/prazo não confirma liberação, não preenche o cache terminal e mantém a política existente de conservar o slot quando stop falha. Drop mantém KILL_ON_JOB_CLOSE como última barreira ao perder o supervisor. A documentação da API sustenta o desenho; o comportamento Windows ainda precisa ser executado nativamente. [TerminateJobObject](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-terminatejobobject).

## Argumentos e ambiente

O transporte preserva UTF-16, inclusive surrogate sem par. argv[0] tem tratamento de pathname; os argumentos restantes escapam aspas/backslashes conforme CRT. Recusa NUL e command line acima de32767unidades incluindo terminador. O ambiente herda o processo e aplica edições case-insensitive via CompareStringOrdinal, preserva entradas internas de drive e é ordenado/double-NUL. Valores e nomes inválidos, mais de1MiB ou4096entradas recusam o lançamento. Os limites são defensivos, não budgets de desempenho medidos. A remoção das três credenciais de providers e LLAMA_ARG_THREADS=2 permanece em model_runtime. O wrapper impede aceitar silenciosamente estado std::Command que o launcher não suporta. [CreateProcessW](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw), [regras CRT](https://learn.microsoft.com/en-us/cpp/c-language/parsing-c-command-line-arguments?view=msvc-170).

windows-sys=0.61.2 já estava no lockfile; agora é dependência direta somente no alvo Windows com features Win32 específicas. Não há mudança de versão/transitivo: o diff deste incremento no lockfile é uma única aresta no pacote sidecar. O mínimo técnico da API não altera a política Windows11x64 de docs/browser-capability-matrix.md.

## Provas e execução pendente

Cinco testes portáveis novos exercitam quoting/UTF16, limites/NUL, ambiente/remoção case-insensitive, entradas internas e falha do comparador; seis testes Unix existentes continuam exercitando processos reais, descendentes, polling/Drop/idempotência e proteção contra reaper externo. A suíte Rust macOS tem563passagens/9ignorados. Os testes nativos Windows criados são:

- stop idempotente encerra descendentes e preserva outro worker;
- líder terminado mantém código7 e encerra descendente antes de publicar status;
- Drop encerra descendente sem polling prévio;
- morte abrupta do supervisor sem Rust Drop fecha o último handle não herdado e encerra líder/filho;
- CompareStringOrdinal real aplica remoção de chave e substituição Unicode case-insensitive.

Há também um teste fixture ignorado que os quatro testes de job invocam em subprocessos. Esses cinco testes Windows não foram executados neste host macOS. O CI native-rust existente já executa testes de workspace em Windows, mas configuração não é execução; Windows Server2025 tampouco substitui aceite instalado na versão Windows11 de produto. Não se promove10.3 ou4.7.

A checagem de tipos usa um crate temporário com os módulos reais via path e windows-sys fixado, sem stubs Win32, para x86_64-pc-windows-gnu e x86_64-pc-windows-msvc. Compila inclusive os testes Windows, sem link/execução e sem compilar o workspace inteiro Windows. A primeira tentativa com rustc Homebrew e std oficial falhou por metadata incompatível; log preservado. A etapa final usa rustc1.93.1 e std oficiais, arquivos conferidos contra SHA256 do distribuidor, em diretório temporário. Sem instalação global, nightly ou RUSTC_BOOTSTRAP. cross-toolchain.json e frozen-before-run.json preservam origem/inputs. Os componentes temporários são removidos somente após terminar os produtores e verificar seus hashes.

O binário macOS é reconstruído porque WorkerCommand também participa do caminho Unix. As regressões por candidato registram execução de grupos reais e startup/cancelamento/inferência Qwen0.5B por Electron/chat/SDK/Rust com shell/intent controlados. Não são holdout/qualidade, UI principal renderizada, RSS, pacote assinado ou prova Windows.

30/55 tarefas,25abertas;18/32/13origens,124cenários/63critérios;aceite not-attested. Sem downloads/substituição de modelos, contas/cloud/assinatura/publicação/commit. A matriz integral de recursos4.7 e distribuição10 permanece pendente. Inventário atualizado não renova evidências históricas.

Provas finais neste incremento:563Rust/9ignorados no macOS; três processos de11testes de codificação/grupo Unix e três processos Electron/chat/SDK/Rust/Qwen0.5B no novo binário, todos sem cleanup emergencial. SHA dos pesos/runtime/binários conferidos antes/depois; nenhum download de modelo. Cross-check GNU/MSVC final passou; componentes oficiais temporários foram conferidos novamente e removidos após processos terminais. TS e compilados JS permanecem idênticos ao predecessor4155/220, cujos testes não são renovados aqui. A primeira admissão do novo produtor recusou um hash digitado incorretamente no script; o catálogo TS/Rust e pesos instalados coincidiam e não mudaram, e nenhum processo nativo havia iniciado. Erro/rascunho preservados; correção limitada ao produtor.
