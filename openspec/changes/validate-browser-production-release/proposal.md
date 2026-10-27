## Why

Compilar e passar em testes de domínio não comprovam que instaladores assinados funcionam em máquinas limpas nem que recursos básicos de navegador sobrevivem a perfis, mídia e atualizações. Precisamos de uma barreira objetiva de lançamento para o produto de navegação.

## What Changes

- Construir matriz de compatibilidade em Electron real e instaladores para navegação, formulários, permissões, downloads, impressão/PDF, áudio/vídeo, captura, fullscreen, URLs externas, associação como navegador padrão e fluxos de acessibilidade.
- Corrigir lacunas encontradas, inclusive fullscreen e deep links/segunda instância, com comportamento explícito por plataforma.
- Integrar update do app com verificação de origem/assinatura, confirmação do usuário, rollback e preservação do perfil; definir canais e política de suporte.
- Bloquear publicação até passar segurança/auditoria, performance representativa, recuperação, E2E, assinatura/notarização, instalação/upgrade/desinstalação e inspeção dos recursos empacotados.
- Reconciliar changes de funcionalidades já abertas como requisitos de produto quando fizerem parte do escopo de lançamento; não declarar entrega com base apenas em tasks marcadas completas ou testes sintéticos.

## Capabilities

### New Capabilities

- `browser-release-readiness`: contrato verificável de compatibilidade, distribuição, atualização e gates para versão de produção.

### Modified Capabilities

- `browser-default-settings`: associação verificável como navegador padrão e abertura de links externos no perfil/janela corretos.
- `tab-management`: permitir fullscreen solicitado pela página e devolver controles/foco ao sair, respeitando segurança e múltiplas janelas.

## Impact

- Build/CI/release, configuração electron-builder, handlers de inicialização/URLs, instalação, update, UI, testes E2E nativos e documentação de suporte/rollback.
- Ordem: incorporar os resultados das quatro changes anteriores e pendências de browser-only antes de aceitar publicação; agente não é critério de prontidão desta proposta.
