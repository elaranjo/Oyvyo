# Matriz de capacidades do navegador

**Versão:** 1.0<br>
**Revisada em:** 2026-10-27<br>
**Escopo:** primeira versão pública de Oyvyo para desktop
**Change coordenadora:** [`validate-browser-production-release`](../openspec/changes/validate-browser-production-release/proposal.md)

Esta matriz é a fonte de escopo para as tarefas de prontidão. “Implementado” significa que há comportamento no código e cobertura de desenvolvimento; só significa “pronto para produção” quando a evidência de pacote e plataforma indicada abaixo também existe. Nenhuma capacidade sem classificação deve ser anunciada.

## Plataformas de lançamento

| Plataforma de produto | Versão mínima proposta | Matriz nativa de validação | Alvo de pacote |
|---|---|---|---|
| macOS Apple Silicon | macOS 15 Sequoia ou posterior ainda mantido pela Apple | macOS 15 e versão atual da Apple em runner Apple Silicon | `darwin-arm64`, DMG e ZIP |
| Windows | Windows 11 x64, versão 25H2 ou posterior ainda mantida pela Microsoft; Windows 10 e Windows 11 24H2 Home/Pro ficam fora da base inicial | Windows 11 25H2 e a versão atual mantida, em runner Windows x64 com versão/build reportados | `win32-x64`, NSIS |
| Linux | Ubuntu Desktop 24.04 LTS x64 ou posterior ainda em suporte padrão; testar sessões X11 e Wayland quando disponíveis | Ubuntu 24.04 LTS e Ubuntu 26.04 LTS, em runner Linux x64 com versão/build e sessão registrados | `linux-x64`, AppImage e DEB |

As versões mínimas acima são uma política inicial de suporte do produto, mais restrita que o mínimo técnico do Electron. Electron 45 requer macOS 13 ou posterior; macOS 15 é escolhido como piso inicial de suporte/teste. Windows 11 24H2 Home/Pro chegou ao fim das atualizações em 13/10/2026, por isso a base começa em 25H2. Ubuntu 24.04 LTS permanece em manutenção de segurança padrão até maio de 2029. Reavaliar a versão mínima antes de cada release principal.

**Limite da evidência atual:** `package.json` define os três alvos de arquitetura e os formatos. O CI de build/package está agora configurado em `macos-15`, `windows-2025` e `ubuntu-24.04`; a referência oficial do GitHub identifica `windows-2025` como Windows Server 2025, não como o Windows 11 25H2 x64 de produto. O Linux 26.04 e a versão macOS atual também não estão na matriz executada. O workflow foi configurado, mas ainda não rodou com estas alterações; logo isso não prova aceite do commit nem das versões exatas de produto. [Runners hospedados pelo GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

## Inventário de capacidades e decisão de lançamento

| Capacidade | Decisão para primeira versão | Change dona / owner | Dependências | Critério de aceite e evidência requerida | Estado comprovado hoje |
|---|---|---|---|---|---|
| Navegação web, omnibox e histórico local | Obrigatória | `browser-release-readiness` / Release | Isolamento de contexto e persistência de perfil | Navegar por URL e pesquisa, redirect, voltar/avançar/recarregar; histórico consultável após restart e limitado ao perfil correto no pacote de cada target | Cobertura de código/testes existente; aceite amplo instalado ainda não demonstrado para o commit atual |
| Abas, grupos, fixação, busca, áudio, operações em lote e múltiplas janelas | Obrigatória | `complete-tab-navigation-and-productivity` / Tabs | Ownership de janela/perfil; lifecycle para persistência | Jornadas instaladas de criação/ordem/grupos/busca/mute/transferência/fechamento e restauração, sem mudança de aba/janela por ação concorrente | Change concluída em 75/75; testes locais direcionados passaram; smoke de pacote cobre a barra visível, não todo o contrato de produtividade |
| Find in page, zoom, menus contextuais, imprimir/PDF, salvar/compartilhar | Obrigatória | `add-everyday-browser-tools` / Page tools | Contexto de aba e perfil; APIs nativas por plataforma | Cada ação funciona e retorna sucesso/cancelamento/erro no pacote; impressão, picker e compartilhamento conferidos em hosts nativos | Change concluída em 30/30; cobertura local direcionada passou; diálogos e resultado instalado não foram todos validados por target nesta história |
| Perfis comuns, janela privada, troca de perfil, close e recuperação após crash | Obrigatória | `complete-browser-lifecycle-and-recovery` / Lifecycle | `enforce-browser-context-isolation` | Duas janelas/perfis simultâneos, privado sem persistência, `beforeunload`, renderer travado, restart e recuperação com dados corretos e nenhuma fuga entre perfis | Change aberta, 0/25; não pronta |
| Segurança e isolamento por sessão, janela, aba e partição | Obrigatória | `enforce-browser-context-isolation` / Security | Atualização de Electron/dependências | Testes Electron com dois perfis e privado provam permissões, cookies, downloads, IPC, sugestões e logs limitados ao originador | Change aberta, 0/24; não pronta |
| Links HTTP/HTTPS do sistema, deep links e segunda instância | Obrigatória | `browser-default-settings` + `browser-release-readiness` / Platform integration | Lifecycle e política de roteamento de perfil; lock de instância | Abrir link com app fechado/aberto em exatamente uma aba/contexto comum escolhido; instalar e remover associação nos três targets | Lacuna conhecida no código/registro do SO; não pronta |
| Navegador padrão e estado real de associação do SO | Obrigatória | `browser-default-settings` / Platform integration | APIs de consulta/solicitação específicas do SO | UI corresponde ao estado real do SO; associação só ocorre por ação explícita; cenário instala/desfaz em ambiente de teste | Adaptador atual cobre somente parte da associação HTTP; HTTP/HTTPS e verificação integral por target pendentes |
| Fullscreen solicitado por conteúdo | Obrigatória | `tab-management` + `browser-release-readiness` / Browser runtime | Ownership por janela/aba e política de fullscreen | Vídeo/conteúdo autorizado entra em fullscreen; ESC restaura chrome, foco e bounds; outra janela permanece inalterada | Bloqueio deliberado de `requestFullscreen` identificado; não pronta |
| Forms, redirects, cookies, uploads, popups e login de sites | Obrigatória | `browser-release-readiness` / Browser runtime | Isolamento; OAuth no fluxo permitido pelo provedor | Fixture e sites de teste validam submissão, cookies, seleção de arquivo, popups e login sem regressão de segurança em pacote instalado | Smoke atual cobre HTTPS/popup em alguns targets; matriz completa não executada para o commit atual |
| TLS, certificados, câmera, microfone e captura de tela | Obrigatória | `enforce-browser-context-isolation` + `browser-release-readiness` / Security | Sessões e grants por origem/perfil | Certificado inválido falha com aviso; permissões têm consentimento por origem/capacidade, revogam efetivamente e não atravessam perfil | Há specs e testes de domínio; decisão real por SO e revogação em pacote pendentes |
| Downloads, áudio/vídeo, impressão e PDF em sites | Obrigatória | `enforce-browser-context-isolation` + `browser-release-readiness` / Browser runtime | Sessão/owner de janela; consentimentos do SO | Download é seguro e visível ao owner; reprodução e captura funcionam; impressão/PDF termina, cancela ou falha com feedback correto | Ferramentas de página têm implementação/testes; matriz instalada multi-plataforma pendente |
| Importação de favoritos e histórico (Chrome, Edge, Opera, Brave, Firefox, Safari) | Obrigatória, mas **não suportada pela UI até correção e aceite instalado** | `browser-import` / Data portability | API UI↔preload↔IPC; sidecar empacotado; escopo de perfil | UI chama contrato real, perfis detectados são validados, favoritos/histórico são importados idempotentemente; caminho sem sidecar/perfil inválido falha sem perda parcial; teste empacotado verifica dados resultantes | Pacote temporário atual-source no macOS importou 1 favorito e 1 visita pelo preload e retornou `INVALID_PROFILE` no erro sintético. A UI continua sem suporte: `SettingsPanel.tsx` chama `detectInstalledBrowsers`/`importFromBrowser`, ausentes do preload, que expõe `detectBrowsers`/`importBrowserData`; IPC espera objeto `BrowserProfile`. Não declarar disponível até corrigir e validar a jornada pela UI |
| Vault de senhas e autofill por origem/perfil | Obrigatória para a primeira versão com salvamento automático anunciado; indisponível até implementar | `add-password-manager-autofill` / Credentials | Isolamento; fundação de perfis; backend `safeStorage` forte | Salvar só após consentimento, preencher só por origem/frame/gesto correspondentes; backend fraco/indisponível não persiste segredo e UI explica indisponibilidade | Change aberta, 0/16. `safeStorage` existente protege chaves de IA, não senhas de sites |
| OAuth, Google login, passkeys e TOTP | Login OAuth obrigatório conforme política do provedor; passkeys condicionais por plataforma/RP; TOTP fica sob controle do usuário | `browser-release-readiness` / Identity | Roteamento externo/callback seguro; plataforma e RP para passkey | OAuth usa fluxo permitido e callback validado; passkey só é anunciada após criação e autenticação no pacote para RP elegível; não copiar cookies, senhas ou código TOTP de outro app | Login atual não comprova fluxo Google permitido em produção; integração universal com vault de terceiros não existe; passkey exige aceite por RP/plataforma |
| Reader Mode, tradução e Picture-in-Picture | Condicionada à inclusão explícita de cada subcapacidade na matriz; proposta de primeira versão é incluir Reader e PiP, tradução consentida | `add-reading-translation-media-tools` / Reading & media | `MediaState` da change de abas; isolamento; provider/consentimento para tradução | Reader não executa conteúdo hostil; tradução envia payload mínimo após consentimento; PiP inicia/encerra sem estado duplicado de áudio/mute | Change aberta, 0/17; não pronta |
| Acessibilidade, teclado, foco, layout responsivo e leitor de tela | Obrigatória em todos os fluxos de lançamento | `improve-browser-accessibility-responsive-ux` / Accessibility | Aplicada continuamente a cada superfície | Superfícies essenciais são operáveis sem mouse, nomes/estados/foco são expostos, contraste/layout passam; leitor de tela testado em cada target | Change aberta, 0/31; não pronta |
| Desempenho, estabilidade e uso de recursos | Obrigatória; budgets definidos a partir de baseline | `optimize-browser-runtime-performance` / Performance | Baseline cedo; limite final após isolamento/lifecycle | Startup, p50/p95, CPU, memória, handles, troca de abas, 5/15/30 abas, vídeo e histórico dentro de budgets por OS | Change aberta, 0/18; sem baseline/budgets aceitos |
| Instalação, assinatura, atualização, rollback e distribuição | Obrigatória | `validate-browser-production-release` / Release engineering | Dependências, compatibilidade, backups e assinatura por target | Instalação limpa, upgrade, rollback, assinatura e hashes aprovados no mesmo commit; falha de gate bloqueia publicação | Change aberta; updater, rollout e prova final de release não concluídos |
| Extensões WebExtensions | Adiada após primeira versão; sem promessa pública até decisão e change próprias | Produto / Product owner | Modelo de permissões, isolamento, loja/distribuição e threat model | Se incluída: instalar, atualizar, remover, limitar APIs/permissões e auditar extensão hostil em pacote por OS | Sem capacidade/change identificada; não suportada |
| Sincronização entre dispositivos | Adiada após primeira versão | Produto / Product owner | Serviço/conta, criptografia, conflitos, recuperação, política de dados e privacidade | Se incluída: sincronização consistente e revogável de dados explicitamente escolhidos, com threat model e aceite multi-dispositivo | Sem capacidade/change identificada; não suportada |
| Proteção/reputação de sites e phishing | Adiada após primeira versão | Produto + Security / Product owner | Fonte de reputação, privacidade de consultas e tratamento offline | Se incluída: bloquear/avisar com atualização verificada, comportamento offline definido e falsos positivos controláveis | Sem serviço/change identificada; não suportada |
| Corretor ortográfico | Adiado após primeira versão | Produto / Product owner | Dicionários por idioma, privacidade de texto e integração com campos | Se incluído: idiomas suportados, correção em campos editáveis e política local/remota declaradas | Sem configuração/capacidade identificada; suporte ainda não comprovado |
| Autofill de endereço e pagamento | Adiado após primeira versão | Produto + Security / Product owner | Consentimento, proteção de dados sensíveis, armazenamento seguro e compatibilidade de formulário | Se incluído: preencher apenas por solicitação e domínio compatível, sem armazenar cartão sem proteção e consentimento adequados | Sem implementação/contrato identificado; não suportado |
| Mídia protegida/DRM | Fora do escopo inicial; esclarecer limitações em caso de uso afetado | Produto / Product owner | Licenças, CDM, pipeline de distribuição e aceite dos provedores | Só declarar suporte após reprodução real em serviços licenciados por OS e distribuição | Sem suporte/contrato identificado; não suportado |

## Jornadas obrigatórias e evidência

1. **Instalação limpa e primeira execução:** pacote assinado quando aplicável, perfil novo, janela navegável, ícones/sidecar/recursos presentes e desinstalação sem apagar dados silenciosamente.
2. **Navegação:** fixture HTTP e HTTPS local, redirect, certificado confiável de teste e certificado inválido, formulários, cookies, popup e upload.
3. **Organização:** abas/grupos/fixadas/mute, busca, operações em lote, duas janelas e restauração após fechar e reiniciar.
4. **Perfis e privacidade:** dois perfis comuns e janela privada; cookies, histórico, permissões, sugestões e downloads não cruzam contexto; privado não sobrevive ao restart.
5. **Arquivos e mídia:** download, impressão/PDF, áudio/vídeo, fullscreen, câmera, microfone e captura de tela com consentimento/revogação do SO.
6. **Identidade e portabilidade:** login OAuth permitido, erro/retorno de autenticação, vault indisponível e disponível conforme backend; importação válida, parcial, duplicada e falha sem corrupção.
7. **Acessibilidade e desempenho:** teclado/foco/leitor de tela, layout compacto, baixa largura; cenários de 5/15/30 abas, mídia e histórico com traces sem URLs ou conteúdo.
8. **Atualização e recuperação:** upgrade de perfil representativo, download adulterado/interrompido, rollback, preservação de favoritos/histórico/cookies e hashes dos artefatos aprovados.

Para cada jornada, arquivar comando/versão, OS/build/arquitetura, commit, hash do pacote, resultado, logs sanitizados e screenshot/vídeo quando uma observação visual for necessária. Testes unitários e mudanças marcadas como completas são evidência de implementação, não aceite do pacote final.

### Fixture HTTPS local repetível já existente

- Servidor e certificado descartável: `.github/fixtures/https/`.
- Harness de pacote instalado: `src/scripts/smoke_packaged_https_security.cjs`.
- Trust temporário do CA: `src/scripts/manage_https_smoke_ca.cjs trust`, executar smoke, depois `remove` mesmo em falha.
- Comando após pacote nativo: `node src/scripts/smoke_packaged_https_security.cjs <caminho-do-executável>`; Linux em CI usa Xvfb.
- A fixture verifica navegação HTTPS em secure context e popup. Ela **não** substitui os cenários de formulário, credenciais, arquivos, permissões, fullscreen, mídia ou lifecycle.
- CA/chave são exclusivamente de teste e não entram no pacote.

### Evidências examinadas para esta revisão

- `openspec list --json`: `complete-tab-navigation-and-productivity` 75/75 e `add-everyday-browser-tools` 30/30; as demais changes relevantes permanecem abertas.
- Testes focados `tab_productivity_acceptance.test.ts`, `page_tools_e2e_and_security.test.ts`, `browser_importer.test.ts` e `browser_history_import.test.ts`: 4 arquivos, 9 testes passaram nesta revisão; cobrem desenvolvimento, não toda a aplicação empacotada.
- Pacote de diretório unsigned gerado da fonte `a1efeb4`, Electron 45, executado em macOS 26.6.2 arm64: `smoke_packaged_tab_bar.cjs` passou com barra visível de 234×69 px e preload disponível. Isso não comprova todos os cenários avançados de abas nem testa o piso macOS 15.
- No mesmo pacote, importação via `electronBrowser.importBrowserData` leu 1 favorito e 1 visita de fixture Chrome e persistiu a visita; perfil inválido retornou `INVALID_PROFILE`. A avaliação do renderer mostrou `detectInstalledBrowsers` e `importFromBrowser` como `undefined`; portanto o caminho de configurações não está ligado ao backend e a capacidade não é aceita.
- `.github/workflows/ci.yml`: package-native tem runners e smokes de tab bar, HTTPS/popup e sidecar, mas não importa dados de navegador nem exercita todas as jornadas.
- `docs/dependency-update-2026-10-21.md` e `docs/evidence/update-browser-dependencies/`: evidência histórica de pacote macOS/Linux e staging cruzado Windows; os próprios relatórios excluem aceitação em Windows real e release assinado. Registrar a proveniência antes de reutilizar como evidência do commit atual.
- Fonte de importação: `src/browserImporter.ts`, `src/main/ipc.ts`, `src/preload_api.ts`, `src/ui/SettingsPanel.tsx`, `crates/oyvyo-agent-sidecar/src/browser_import.rs` e `openspec/specs/browser-import/spec.md`.

#### Change legada de produtividade de abas

`improve-tab-productivity` está aberta em 0/37, mas seu escopo funcional (menu contextual, pin/mute, grupos, busca, overflow, persistência e fechamento da última aba) foi absorvido pela change mais abrangente `complete-tab-navigation-and-productivity`, concluída em 75/75. A proposta da change concluída já declara substituir ou marcar o escopo antigo como supersedido e preservar seus artefatos. A comparação dos escopos não encontrou capacidade exclusiva da change antiga que precise continuar como trabalho de produto. Para o release, ela fica **supersedida sem residual funcional**; as caixas de tarefa antigas não são evidência de trabalho pendente nem devem ser marcadas como concluídas. O histórico OpenSpec permanece intacto.

## Fontes externas para os pisos de SO

- Electron 45 e retirada de suporte a macOS 12: <https://www.electronjs.org/docs/latest/breaking-changes>.
- Microsoft Windows release health e versões mantidas: <https://learn.microsoft.com/en-us/windows/release-health/status-windows-11-24h2>.
- Ciclo de suporte Ubuntu 24.04 LTS: <https://ubuntu.com/about/release-cycle?product=ubuntu&release=ubuntu&version=24.04+LTS>.

As versões do sistema mudam; revisar fontes e atualizar este arquivo antes de cada release principal.
