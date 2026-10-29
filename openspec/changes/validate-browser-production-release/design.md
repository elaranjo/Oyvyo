## Context

Ver `proposal.md`, os contratos em `specs/` e o inventário versionado em [`docs/browser-capability-matrix.md`](../../../docs/browser-capability-matrix.md). O OpenSpec já contém changes dedicadas para isolamento, ciclo de vida, acessibilidade, desempenho, credenciais e ferramentas de leitura/mídia. A produtividade de abas (`complete-tab-navigation-and-productivity`) e ferramentas básicas (`add-everyday-browser-tools`) constam como concluídas; `improve-tab-productivity` foi comparada e fica supersedida sem residual funcional. O importador TypeScript delega alguns formatos ao sidecar Rust, mas o pacote atual revelou que os nomes/métodos usados na tela de Configurações não existem no preload; importação não pode ser classificada como suportada até corrigir e aceitar a jornada inteira.

O app tem lacunas de fullscreen e tratamento de URLs entregues pelo sistema. O vault `safeStorage` existente protege chaves de provedores de IA, não credenciais de sites. A change de gerenciador de senhas propõe vault próprio por perfil; passkeys do sistema são outra capacidade e podem exigir associação do relying party que o app não controla. Login Google deve respeitar a política do provedor e não depende de copiar cookies, senhas ou códigos TOTP de outro vault/autenticador.

## Goals / Non-Goals

**Goals:** definir escopo de capacidades por versão/plataforma; explicitar precedências e dependências entre changes; exigir critérios observáveis de conclusão e evidência no app instalado; resolver divergências de status e compatibilidade antes do gate final.

**Non-Goals:** implementar todos os recursos existentes em outros navegadores sem uma decisão de produto; afirmar suporte universal a extensões, sync, passkeys, serviços de reputação, corretor ou DRM sem suporte e aceite verificáveis; duplicar specs de changes específicas; considerar recurso concluído apenas por teste unitário, plano OpenSpec ou checkbox marcado.

## Decisions

1. **A matriz de capacidades é a fonte de escopo.** `docs/browser-capability-matrix.md` classifica cada linha, identifica owner/change, pré-requisitos, critério de aceite, evidência e limitações conhecidas. A matriz define os pisos iniciais: macOS 15 arm64, Windows 11 25H2+ x64 e Ubuntu 24.04 LTS+ x64, sujeitos à manutenção pelo fornecedor. Uma funcionalidade sem decisão fica pendente, não é implicitamente prometida.

2. **A ordem respeita dependências técnicas e evita duplicação.** Primeiro reconciliar inventário e compatibilidade de dependências; em seguida completar isolamento de contexto. O isolamento é pré-requisito de lifecycle/recovery e de ações privilegiadas. Depois vêm fluxos fundamentais e integrações dependentes; recursos de credenciais e leitura/mídia seguem suas próprias dependências. Acessibilidade acompanha cada superfície desde o início e recebe auditoria integrada. Performance ganha baseline inicial e budgets finais após as mudanças estruturais.

3. **Changes de domínio continuam sendo donas da implementação.** Esta change é dona do inventário, das decisões de lançamento e dos gates. As changes de segurança, recuperação, acessibilidade, performance, vault e mídia mantêm seus detalhes de implementação e specs. A change mestre aponta dependências e exige evidência, sem copiar suas tarefas nem inventar novos contratos paralelos.

4. **Compatibilidade é comprovada em aplicativo instalado.** Uma fixture HTTPS controlada e jornadas reais por plataforma cobrem links externos, redirects, formulários/autenticação, popups, uploads/downloads, permissões, TLS, impressão/PDF, áudio/vídeo/captura, fullscreen, múltiplas janelas, perfis e recuperação. OAuth usa fluxo aceito pelo provedor. Passkeys só são declaradas onde a integração da plataforma e o relying party foram comprovados; TOTP continua sob controle do usuário/autenticador.

5. **Capacidades compartilhadas por navegadores exigem decisão explícita.** Extensões, sync entre dispositivos, proteção/reputação de sites, corretor ortográfico, autofill de endereço/pagamento e reprodução protegida (DRM) entram na matriz como itens a classificar. Não são requisitos de primeira versão por inferência; se forem incluídos, ganham owner, threat model quando aplicável e cenários de aceite antes do início da implementação.

6. **Recurso concluído no código precisa de evidência compatível com a afirmação.** Abas e ferramentas básicas não serão reimplementadas se suas changes concluídas e o comportamento instalado cobrirem os critérios. Importação Chromium/Firefox será reconciliada entre specs e delegação ao sidecar por teste de pacote; discrepância documental não vira ausência confirmada nem prova de suporte.

7. **Release e atualização são gates por target.** macOS arm64, Windows x64 e Linux x64 exigem evidência de build/instalação, compatibilidade, performance, segurança, assinatura/notarização conforme o target e preservação/recuperação dos dados. Manifesto/update precisa origem e integridade verificadas, consentimento e caminho recuperável. O gate referencia o mesmo commit e hashes aprovados.

## Risks / Trade-offs

- [O inventário vira uma lista sem dono] → exigir owner, fonte de verdade, dependências e evidência em cada item, e reprovar linhas sem classificação.
- [Acessibilidade e performance são empurradas para o fim] → incluir critérios por superfície nos trabalhos de domínio; executar baseline cedo e validação global perto do release.
- [Atualização de Electron muda APIs usadas pelas outras changes] → fechar toolchain/ABI antes da implementação que depende de API nativa e repetir a matriz após atualização.
- [O vault não integra com credenciais de terceiros ou passkeys de todos os sites] → declarar limites por backend/RP, apresentar indisponibilidade com clareza e preservar autenticação normal do site sem prometer acesso cruzado.
- [Uma change antiga duplicada parece backlog pendente] → comparar capabilities e evidência com a change concluída, registrar a resolução da sobreposição e não reabrir implementação já entregue.
- [CI não cobre sensores, dialogs ou serviços externos] → combinar fixtures automatizadas com aceite nativo documentado; resultado inconclusivo nunca equivale a aprovação.

## Migration Plan

1. Publicar a matriz e reconciliar a change de abas sobreposta, as ferramentas concluídas e a divergência documental de importação.
2. Fechar toolchain/dependências suportadas e completar isolamento de contexto.
3. Completar lifecycle, perfis, privado, persistência e recuperação sobre a fundação isolada.
4. Fechar navegação compatível com o SO: URLs/deep links, navegador padrão, fullscreen e jornadas web de forms/auth, popups, arquivos, certificados, downloads, impressão, mídia e permissões.
5. Integrar acessibilidade em cada superfície; completar vault/autofill e OAuth/passkeys somente dentro dos limites decididos; concluir reader/tradução/PiP conforme prioridade aprovada.
6. Comparar performance com baseline, definir budgets por plataforma e validar compatibilidade e isolamento no app empacotado.
7. Rodar instalação, upgrade, rollback, assinatura e gates para o mesmo commit/hashes. Promover somente o candidato que passou; em falha, bloquear promoção e preservar versão/perfil recuperáveis.
