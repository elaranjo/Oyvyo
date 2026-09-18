## 1. Dispatcher e contratos compartilhados

- [ ] 1.1 Confirmar como pré-requisitos `ProfileContext`/effective default zoom, o snapshot/dispatcher da omnibox e as fronteiras do hardening; verificar com testes de contrato que sender registrado resolve uma tab/perfil e sender não registrado é recusado.
- [ ] 1.2 Definir IDs de comando, payloads estreitos, envelope success/cancelled/error e IDs de operação/tab; verificar com testes de tipo e serialização que nenhum payload contém `webContents` ou caminho arbitrário não validado.
- [ ] 1.3 Implementar dispatcher main-process que resolve a tab ativa e seu `ProfileContext`, valida lifecycle e aplica a política de bloqueio agêntico; verificar com testes para alvo válido, destruído, trocado e comando proibido durante controle do agente.
- [ ] 1.4 Expor métodos individuais e eventos tipados no preload, sem invoke genérico; verificar com teste de contrato que somente os comandos declarados ficam disponíveis no renderer.
- [ ] 1.5 Consolidar o mapa de atalhos reservados e menu accelerators no dispatcher; verificar com teste de instrumentação que um chord executa exatamente uma vez com foco no chrome e no conteúdo.

## 2. Busca na página

- [ ] 2.1 Após 1.3, implementar sessão de `findInPage` por tab/operação com eventos de resultado revisionados; verificar com testes que resultados atrasados de consulta anterior são ignorados.
- [ ] 2.2 Implementar UI de consulta, contagem, próximo/anterior, case option e fechamento por Escape; verificar com testes de componente os estados zero, uma e múltiplas correspondências com wrap-around.
- [ ] 2.3 Encerrar find e limpar highlights ao fechar, navegar, trocar ou destruir a tab fonte; verificar com teste de integração que nenhuma marca permanece na tab anterior.
- [ ] 2.4 Integrar `Ctrl/Cmd+F` ao dispatcher e restaurar foco ao conteúdo ao fechar; verificar em teste end-to-end com foco inicial no chrome e na página.

## 3. Zoom por origem

- [ ] 3.1 Após 1.3, integrar limites/passos e resolução em camadas do `browser-default-settings`, usando chave `{ProfileContext, canonicalOrigin}` e separando páginas internas/erro; verificar com testes tabelados de dois perfis, origens e limites.
- [ ] 3.2 Persistir somente o override por origem no store do perfil e aplicar o valor efetivo após commit; verificar reiniciando duas fixtures de perfil que mesma/diferente origem reutiliza apenas seu próprio override/default.
- [ ] 3.3 Adicionar controles, percentual e atalhos `Ctrl/Cmd++`, `-` e `0`, fazendo `0` remover o override; verificar com teste de UI parametrizado para defaults 90%, 100% e 125% que o valor após reset coincide com o default efetivo, não com constante.
- [ ] 3.4 Validar que zoom não altera tab ou perfil errado durante troca rápida; verificar com teste concorrente de dois senders alternando tabs antes da execução do comando.

## 4. Menus contextuais seguros

- [ ] 4.1 Após 1.3, registrar menus no main process e derivar ações de parâmetros confiáveis para página, seleção, link, imagem, mídia e campo editável; verificar com testes de matriz que somente ações aplicáveis aparecem.
- [ ] 4.2 Validar esquemas e URLs de link/mídia antes de abrir, copiar ou salvar; verificar com casos HTTP(S), URL inválida, `javascript:`, `data:` e esquema externo permitido/bloqueado.
- [ ] 4.3 Implementar abrir link em tab ativa, nova tab e tab de fundo com flag explícita de ativação; verificar com teste de tab-management que aba de fundo não muda seleção.
- [ ] 4.4 Conectar undo/redo/cut/copy/paste/select-all às capacidades reais do campo; verificar com teste de integração parametrizado que cada capability habilita sua ação e itens desabilitados não executam.
- [ ] 4.5 Aplicar a política de bloqueio agêntico também aos menus nativos; verificar que o menu não contorna os controles desabilitados do renderer.

## 5. Impressão e PDF

- [ ] 5.1 Após 1.2–1.3, implementar impressão assíncrona com diálogo nativo e envelope normalizado; verificar com adaptador mockado os resultados sucesso, cancelamento, erro e tab destruída.
- [ ] 5.2 Implementar salvar como PDF usando somente caminho retornado pelo picker e escrita atômica; verificar gerando PDF em diretório temporário e validando assinatura/tamanho não vazio.
- [ ] 5.3 Adicionar feedback de progresso e resultado sem bloquear navegação; verificar trocando de tab durante diálogo que a ação não é aplicada silenciosamente ao novo alvo.
- [ ] 5.4 Integrar menu/toolbar e atalhos de impressão ao dispatcher; verificar em teste end-to-end que todos os pontos chamam o mesmo comando uma vez.

## 6. Copiar, salvar e compartilhar

- [ ] 6.1 Implementar copiar URL exclusivamente do snapshot confirmado da tab ativa; verificar com draft não confirmado na omnibox que a área de transferência recebe a URL commitada.
- [ ] 6.2 Implementar salvar página por picker nativo e capability suportada pelo runtime; verificar sucesso, cancelamento, erro de escrita e destruição da tab em testes de integração.
- [ ] 6.3 Criar adapter opcional de compartilhamento com detecção de capability e payload limitado/sanitizado; verificar com mocks de plataforma presente e ausente que a ação habilita ou desaparece corretamente.
- [ ] 6.4 Expor feedback localizado para resultados de salvar/compartilhar; verificar com teste de UI que cancelamento não aparece como erro e sucesso só aparece após conclusão.

## 7. Integração, segurança e aceite

- [ ] 7.1 Integrar enablement dos comandos ao snapshot de tab, estado modal e controle agêntico; verificar com testes que ações indisponíveis falham também no main process, não apenas na UI.
- [ ] 7.2 Adicionar testes end-to-end cobrindo find, zoom, impressão/PDF mockada, menus, copy, save e ausência de share; verificar que a suíte passa com foco alternado entre chrome e conteúdo.
- [ ] 7.3 Executar `npm run typecheck`, `npm run lint`, `npm test`, a suíte E2E de browser tools, `npm run build` e `openspec validate add-everyday-browser-tools --strict`; verificar exit code zero em cada comando.
- [ ] 7.4 Revisar entradas vindas de página e filesystem para esquemas, comprimento e paths; verificar com casos adversariais que nenhuma string controlada pela página vira comando shell ou caminho de gravação arbitrário.
