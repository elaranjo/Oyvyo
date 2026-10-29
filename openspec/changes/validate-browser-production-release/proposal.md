## Why

O projeto tem changes de segurança, ciclo de vida, acessibilidade, desempenho e recursos de navegação em estados diferentes, mas ainda não há um plano único que diga o que é necessário para um navegador de produção, o que depende de quê e qual evidência encerra cada item. Esta change coordena esses trabalhos e transforma o escopo decidido em critérios de aceite por plataforma, sem tratar planos ou testes isolados como funcionalidades entregues.

## What Changes

- Criar um inventário completo de capacidades de navegador com decisão explícita por versão e plataforma: obrigatório, condicionado, adiado ou fora de escopo; cada item terá owner, dependências e evidência de conclusão.
- Coordenar a atualização de dependências e a fundação de isolamento de contexto; tornar o isolamento pré-requisito para ciclo de vida, permissões, dados, downloads e credenciais.
- Ordenar os fluxos fundamentais de navegador: múltiplas janelas e perfis, privado, fechamento/restauração, entrada de URLs do sistema, navegador padrão, fullscreen, formulários/autenticação, popups, uploads, certificados, downloads, impressão/PDF, mídia e permissões.
- Incorporar segurança de credenciais com limites explícitos: vault/autofill por perfil e consentimento dependem de armazenamento seguro suportado; OAuth usa fluxo compatível com o provedor; passkeys são avaliadas por plataforma e relying party, sem prometer acesso a vaults de outros navegadores nem contornar MFA.
- Coordenar acessibilidade como requisito transversal e reader mode, tradução e picture-in-picture como capacidades com aceite definido; estabelecer baseline e orçamento de desempenho em jornadas representativas.
- Reconciliar escopo e evidência de funcionalidades já concluídas ou planejadas, incluindo produtividade de abas, ferramentas básicas, importação de dados, extensões, sync, proteção contra sites maliciosos, corretor ortográfico, autofill de endereço/pagamento e mídia protegida.
- Condicionar publicação à validação instalada nas plataformas suportadas, à auditoria e assinatura aplicáveis, à instalação/atualização/recuperação e à evidência ligada ao mesmo commit e hashes dos artefatos.

## Capabilities

### New Capabilities

- `browser-release-readiness`: inventário, decisões de escopo, dependências e evidência exigida para declarar uma versão de navegador pronta para produção.

### Modified Capabilities

- `browser-default-settings`: associação como navegador padrão e roteamento correto de URLs entregues pelo sistema.
- `tab-management`: fullscreen controlado pela aba/janela originadora e restaurado com segurança.

## Impact

- Coordenação das changes `update-browser-dependencies`, `enforce-browser-context-isolation`, `complete-browser-lifecycle-and-recovery`, `improve-browser-accessibility-responsive-ux`, `optimize-browser-runtime-performance`, `add-password-manager-autofill` e `add-reading-translation-media-tools`, além da validação das entregas de abas e ferramentas básicas.
- Afeta o inventário de produto, specs e critérios de aceite, Electron/main process, sessões/perfis, IPC/preload, armazenamento, UI, build/CI, instaladores, updater e testes em aplicação empacotada.
- A matriz inicial considera macOS arm64, Windows x64 e Linux x64 conforme os targets do projeto. Recursos sem decisão ou suporte verificável não podem ser apresentados como disponíveis.
