## 1. Matriz e lacunas de produto

- [ ] 1.1 Definir plataformas/versões de OS e máquinas suportadas, jornadas browser-only obrigatórias e condicionais, donos e evidência exigida; verificar matriz de aceite publicada para macOS arm64, Windows x64 e Linux x64.
- [ ] 1.2 Reconciliar changes existentes de abas, acessibilidade, leitor/tradução/mídia e senhas/autofill com escopo explícito da primeira versão; verificar lista de pendências bloqueantes, opcionais e não implementadas por teste nativo, sem usar marcação `x` como prova.
- [ ] 1.3 Criar fixture HTTPS local para navegação, redirect, formulários/autenticação, erro TLS, popups, downloads, print/PDF, vídeo/WebRTC/captura e acessibilidade; verificar início determinístico no app instalado.
- [ ] 1.4 Construir harness real em app empacotado para jornada de abas, perfis, privado, restore/crash, permissões e privacidade; verificar evidência de UI e dados após restart, não só retorno IPC.

## 2. Compatibilidade de navegador

- [ ] 2.1 Substituir bloqueio indiscriminado de `requestFullscreen` por política para origem/tab/janela autorizada; verificar vídeo entra em fullscreen e ESC restaura chrome/foco em cada plataforma.
- [ ] 2.2 Ligar eventos nativos de fullscreen e resize a bounds de aba sem afetar outras janelas; verificar A fullscreen/B normal e retorno com proporções corretas.
- [ ] 2.3 Registrar associação HTTP/HTTPS no instalador e implementar entrada inicial de URL, `open-url` e segunda instância, validando esquemas; verificar um link externo abre exatamente uma aba em contexto comum.
- [ ] 2.4 Ajustar UI de navegador padrão para refletir status real do sistema e gesto do usuário; verificar associar/desassociar em ambiente de teste sem tomar default silenciosamente.
- [ ] 2.5 Exercitar compatibilidade real de login/cookies, formulários/uploads, popups, arquivos, print/PDF, áudio/vídeo, câmera/microfone/display e certificados; verificar matriz com casos aprovados/limitações explícitas por plataforma.
- [ ] 2.6 Completar teclado, foco, nomes acessíveis, contraste e screen reader em fluxos de browser segundo change de acessibilidade; verificar navegação completa sem mouse e auditoria assistiva nos hosts suportados.

## 3. Atualização e instalação

- [ ] 3.1 Escolher e documentar formato/canal/manifesto autenticado e política de suporte por plataforma, com método manual seguro onde updater nativo não for suportado; verificar threat model e prova de pacote/assinatura disponível para cada target.
- [ ] 3.2 Implementar checagem de versão, download verificado, status/retry e instalação após consentimento; verificar simulações de rede caída, artefato inválido e versão não autorizada sem instalação.
- [ ] 3.3 Implementar backup/reconciliação de perfil antes de upgrade e rollback/recovery com esquema retrocompatível; verificar upgrade e retorno em cópia com cookies, favoritos, histórico e sessão.
- [ ] 3.4 Testar instalação limpa, upgrade da versão anterior, reinstalação e desinstalação por target sem apagar dados inesperadamente; verificar roteiro em máquinas/VMs limpas e documentação.

## 4. Gates de publicação

- [ ] 4.1 Condicionar `release.yml` aos resultados do mesmo commit de suites, auditoria npm/Cargo/Electron/binários, E2E e performance das quatro changes; verificar tag com gate simulado falho não publica assets.
- [ ] 4.2 Configurar assinatura/verificação macOS e Windows e notarização macOS nos jobs reais de publicação, falhando com segredo ausente; verificar instaladores assinados em hosts limpos.
- [ ] 4.3 Verificar assinatura/proveniência dos artefatos Linux e integridade de `asar`, sidecar, runtimes e manifests em todos os pacotes; verificar hashes iguais aos candidatos aprovados.
- [ ] 4.4 Executar testes de browser real nas três plataformas com matriz completa, registrar falhas, corrigi-las e repetir cenários afetados; verificar evidência anexada ao mesmo SHA e hashes de artefato.
- [ ] 4.5 Exercitar canal de candidato e promoção dos mesmos binários, mais rollback após update interrompido; verificar que nenhuma recompilação não validada entra em produção.
- [ ] 4.6 Rodar typecheck/lint/test/build, OpenSpec strict das cinco changes e revisão final dos riscos residuais; verificar checklist de decisão de lançamento assinado pelo responsável de release, sem declarar produção antes dos gates.
