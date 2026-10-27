## Context

Ver `proposal.md` e deltas em `specs/`. `release.yml` pode publicar tags sem passar pela validação manual de assinatura/notarização; o app não tem fluxo de atualização automática. Associação de protocolo HTTP isolada não resolve abertura por sistema/segunda instância, e script bloqueia `requestFullscreen` indiscriminadamente. Suítes de domínio não provam o comportamento do aplicativo empacotado.

## Goals / Non-Goals

**Goals:** critérios verificáveis de liberação nas plataformas alvo; corrigir lacunas básicas de browser; atualização segura e recuperável; publicar somente artefatos validados. **Non-Goals:** exigir sync, extensões ou um gerenciador de senhas como pré-requisito universal sem decisão explícita de escopo do produto; agente não compõe a matriz browser-only.

## Decisions

1. **Matriz de jornada e plataforma é gate.** Definir macOS arm64, Windows x64 e Linux x64 conforme config; executar installer real e fixture HTTPS local para navegação, forms/auth, WebRTC, tela, áudio/vídeo, downloads, print/PDF, fullscreen, certificados, private/profile, recuperação, teclado e screen reader. Marcar obrigatório/condicionado por suporte do SO, registrar evidência de E2E/manual, sem considerar task marcada `x` como prova.
2. **Fullscreen controlado por owner.** Remover bloqueio global de `requestFullscreen` para origem autorizada, sincronizar fullscreen da página/BrowserWindow com tab/janela e restaurar bounds/foco e chrome na saída. Negar transições de sender destruído ou cross-window; testar vídeo real em cada host. Alternativa de bloquear fullscreen mantém falha evidente de mídia.
3. **Entrada de URL pelo sistema.** Uma instância processa argumentos iniciais, `open-url` (macOS) e segunda instância em Windows/Linux; valida http/https, roteia para janela comum escolhida conforme política e separa links recebidos do sistema de partições privadas. Declarar associação de protocolos no pacote e refletir resultado de registro do OS na UI. Não tomar protocolo global durante teste ou instalação sem gesto do usuário.
4. **Update e rollback confiáveis.** Escolher canal de distribuição com manifesto assinado/verificado e HTTPS, avaliar suporte dos formatos empacotados e implementar fluxo de check/download/install com consentimento, status, retry e assinatura; backup do perfil e migrações retrocompatíveis ou restauração verificável em rollback. Não publicar auto-update em plataforma sem suporte comprovado; fornecer update manual seguro como política explícita somente se for aceito na matriz.
5. **Publicação depende de um único commit e hashes.** Workflow de release chama/requer validação, auditoria de deps e desempenho das quatro changes, builds por plataforma, assinatura mac/win, notarização mac, assinatura/verificação linux conforme formato, instalação/upgrade limpos e análise de asar/binários. Artefatos e provenance são ligados a hashes, promoção só após todos gates; segredo ausente causa falha.
6. **Reconciliação de escopo existente.** Avaliar `improve-browser-accessibility-responsive-ux`, `add-reading-translation-media-tools`, `add-password-manager-autofill` e `complete-tab-navigation-and-productivity`: registrar quais fluxos são necessários para primeira versão e evidência real, sem refazer a lógica do agente e sem declarar entregues recursos sem implementação.

## Risks / Trade-offs

- [Infra de mídia/segredos não disponível em CI] → separar teste automatizado determinístico de aceite manual obrigatório em host real e impedir promoção até evidência.
- [Atualizador depende do formato Linux/macOS/Windows] → compatibilizar canal/instalador por plataforma antes da implementação, manter alternativa manual explícita onde update automático não é suportado.
- [Migração de dados dificulta rollback binário] → versionar esquema, backup antes de upgrade e teste da versão anterior com dados pós-upgrade.
- [Gate longo atrasa correções] → paralelizar builds independentes no CI, sem eliminar verificação de assinatura/instalação.

## Migration Plan

Criar matriz e falhas conhecidas; corrigir fullscreen e URLs; integrar updater e teste de rollback; condicionar release workflow a evidências do commit exato; fazer release candidate em canal de teste e promover os mesmos hashes para produção. Em falha, reter versão anterior assinada e plano de recuperação de perfil.
