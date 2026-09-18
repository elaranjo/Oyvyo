## 1. Contratos de navegação e resolução de entrada

- [ ] 1.1 Confirmar como pré-requisitos os contratos de `ProfileContext`/`browser-default-settings`, `internal-page-registry` e hardening, sem duplicar seus schemas; verificar com testes de contrato que uma janela resolve preferência/route/origem somente pelo contexto registrado e que remetente não registrado é rejeitado.
- [ ] 1.2 Definir os tipos serializáveis de snapshot navegacional, revisão, estado de documento, erro e segurança, mantendo compatibilidade com o payload atual de tabs; verificar com testes de tipo e testes unitários de serialização que todos os estados do spec são representáveis.
- [ ] 1.3 Implementar o resolvedor puro de entrada para URL absoluta, host HTTPS, pesquisa, vazio e esquema bloqueado; verificar com testes tabelados para domínios, localhost, IP, Unicode, espaços e esquemas permitidos/proibidos.
- [ ] 1.4 Consumir o record de motor efetivo de `browser-default-settings` e aplicar validação defensiva no envio, sem criar store/schema próprio; verificar com teste de integração de dois `ProfileContext`s que cada consulta usa seu provider e que record inválido bloqueia navegação sem persistir nada.
- [ ] 1.5 Definir adaptadores opcionais para `add-browser-history-session-recovery` e bookmarks; verificar com teste parametrizado de inicialização que a omnibox funciona quando cada fonte opcional está ausente.

## 2. Snapshot navegacional no main process

- [ ] 2.1 Após 1.2, separar no estado de cada tab a projeção navegacional do runtime do `BrowserView`; verificar com testes unitários que URL, título e favicon existentes continuam sendo publicados sem regressão.
- [ ] 2.2 Derivar snapshots revisionados dos eventos de navegação principal, redirect, navegação in-page, loading e capacidades back/forward; verificar com testes de eventos simulados que revisões crescem e snapshots equivalentes não são republicados.
- [ ] 2.3 Tratar falhas do frame principal separadamente de falhas de subframe e registrar URL tentada e categoria; verificar com testes que somente falha principal altera `documentStatus` e sempre encerra loading.
- [ ] 2.4 Expor snapshot completo nos payloads de lista e atualização de tabs via preload/IPC tipado; verificar com teste de integração IPC que um renderer atrasado consegue obter um estado inicial coerente e rejeitar revisão anterior.
- [ ] 2.5 Atualizar a sincronização com `BrowserManager` para ocorrer antes da publicação final em trocas de aba; verificar com teste de integração que o target CDP e o snapshot ativo apontam para a mesma tab.

## 3. Sugestões locais e ranking

- [ ] 3.1 Após 1.3 e 2.4, criar adaptadores de consulta limitados e profile-scoped para abas abertas, favoritos e histórico local; verificar com fixture de dois perfis que falha/ausência de uma fonte não elimina as demais e nenhum resultado cruza contextos.
- [ ] 3.2 Implementar normalização de URL, deduplicação e ranking determinístico por correspondência, fonte, recência/frequência e chave final; verificar com fixtures repetidas que a mesma entrada produz ordem idêntica e uma única entrada por destino equivalente.
- [ ] 3.3 Adicionar a opção explícita de pesquisa sem chamar provedores remotos durante digitação; verificar com teste de rede/spy que consultas não confirmadas geram apenas acessos locais.
- [ ] 3.4 Expor a busca de sugestões por IPC com limite, sequence ID e `ProfileContext` derivado do sender; verificar com teste de concorrência de dois senders que respostas antigas/acima do limite são descartadas e resultados permanecem isolados.

## 4. Estado e interface da omnibox

- [ ] 4.1 Após 2.4, implementar no renderer a máquina de estados `idle`, `editing` e `submitting`, separada do snapshot confirmado; verificar com testes de componente que mudanças de favicon/loading não sobrescrevem o texto em edição.
- [ ] 4.2 Implementar regras de confirmação, cancelamento, redirect, navegação externa e troca de aba; verificar com testes de componente todos os cenários de “Estado editado separado do estado confirmado”.
- [ ] 4.3 Após 3.4, construir popup de sugestões com origem, item ativo e seleção de aba existente; verificar com testes de UI que Enter ativa a tab sugerida sem criar navegação duplicada.
- [ ] 4.4 Aplicar semântica ARIA de combobox/listbox, foco `Ctrl/Cmd+L`, setas, Enter e Escape; verificar com testes de teclado e auditoria de acessibilidade que foco e `aria-activedescendant` permanecem coerentes.
- [ ] 4.5 Assinar alterações do motor efetivo publicadas por `browser-default-settings` e atualizar a opção de pesquisa sem editar/persistir a preferência na omnibox; verificar com teste de UI automatizado que troca de perfil/provider atualiza a próxima pesquisa e record inválido mostra erro determinístico.

## 5. Comandos e atalhos de navegação

- [ ] 5.1 Após 2.4, criar dispatcher de comandos para navigate, back, forward, reload, stop, home e focus-location, resolvendo a tab ativa no momento da execução; verificar com testes unitários que alvo ausente retorna falha sem mutação.
- [ ] 5.2 Migrar toolbar e omnibox para o dispatcher e refletir enablement/back-forward/loading no snapshot; verificar com teste de integração que controles desabilitados não navegam e reload alterna para stop durante carregamento.
- [ ] 5.3 Registrar atalhos reservados em conteúdo web e chrome contra o mesmo dispatcher, removendo caminhos duplicados; verificar com instrumentação/teste end-to-end que cada combinação executa exatamente um comando em ambos os focos.
- [ ] 5.4 Consumir home efetiva de `browser-default-settings` pelo `ProfileContext`; verificar com testes parametrizados de dois perfis e configuração ausente/válida/corrompida que cada tab recebe somente seu destino correto.

## 6. Segurança de origem e páginas de erro

- [ ] 6.1 Após o contrato do hardening estar disponível, mapear sinais estruturados para origens secure-web, insecure-web, internal, file, error e blocked; verificar com testes de matriz que `https:` com certificado inválido nunca é classificado como seguro.
- [ ] 6.2 Renderizar identidade de origem e certificado na omnibox a partir do snapshot, não do texto digitado; verificar com teste de UI para HTTPS válido, HTTP, interno e TLS inválido.
- [ ] 6.3 Registrar o descriptor/route de erro no `internal-page-registry`, reutilizando scheme, CSP baseline e resolução de `ProfileContext`; verificar com teste de contrato do registry que rota duplicada é recusada e o documento não obtém Node nem IPC genérico.
- [ ] 6.4 Implementar retry pelo token resolvido no main process e preservar o destino tentado; verificar com teste end-to-end de falha DNS/offline que retry repete a URL original na mesma tab.
- [ ] 6.5 Integrar erros TLS ao interstitial/política do hardening sem autoaceite; verificar com certificado de teste inválido que o estado é visível e a página não é marcada como carregada com sucesso.

## 7. Migração, regressão e aceite

- [ ] 7.1 Manter os campos legados derivados do snapshot durante o cutover e depois remover polling de URL e handlers redundantes; verificar antes e depois com a suíte existente de tab-management sem alterar os resultados básicos.
- [ ] 7.2 Adicionar testes end-to-end para URL, pesquisa, redirects, back/forward, reload/stop, sugestões, troca de tab, erro e retry; verificar executando a suíte E2E com todos os casos aprovados.
- [ ] 7.3 Executar `npm run typecheck`, `npm run lint`, `npm test`, a suíte E2E da omnibox, `npm run build` e `openspec validate upgrade-omnibox-navigation-experience --strict`; verificar exit code zero em cada comando.
- [ ] 7.4 Adicionar teste automatizado com servidor/proxy local capturando requests durante digitação não submetida; verificar que o log capturado permanece vazio até Enter e contém somente a consulta confirmada do perfil correto.
