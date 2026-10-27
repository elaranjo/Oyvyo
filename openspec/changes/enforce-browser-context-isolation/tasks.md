## 1. Mapa de confiança e factory de sessão

- [ ] 1.1 Inventariar todas as criações de `session.fromPartition`, `webContents`, janela, popup e callbacks de sessão, junto aos IPCs que aceitam ID/contexto do renderer; verificar mapa de owner e lista de canais sem cobertura.
- [ ] 1.2 Introduzir factory idempotente para sessão comum/privada que resolve perfil/partição confiáveis e instala políticas antes da primeira aba; verificar teste que falha criação se qualquer handler obrigatório não for instalado.
- [ ] 1.3 Mover permission request/check para cada sessão efetiva e negar capacidade desconhecida/sem handler; verificar fixture de perfil separado onde o pedido não é aprovado por default.
- [ ] 1.4 Anexar cookies, download coordinator e políticas de navegação a cada sessão do registry, com teardown único ao destruir o contexto; verificar contagem de handlers e nenhum listener órfão após fechar janela privada.

## 2. Resolução e migração de IPC

- [ ] 2.1 Implementar resolver de `sender`/`senderFrame` principal/owner de janela/aba/perfil/partição/origem, rejeitando sender destruído e payload cruzado; verificar testes de IDs de outro perfil e subframe.
- [ ] 2.2 Criar schemas de payload e erro uniforme para canais privilegiados e validar alvos ao executar callbacks assíncronos; verificar payload inválido, race com close e ausência de mutação.
- [ ] 2.3 Migrar comandos de janela minimizar/maximizar/fechar/isMax e seleção de aba para owner do sender; verificar duas janelas onde fechar B não afeta A.
- [ ] 2.4 Migrar navegação legada back/forward/reload/go/index/url e criação/fechamento de abas para janela ativa do sender, eliminando fallback global; verificar com B globalmente ativa que comando emitido por A altera somente A.
- [ ] 2.5 Migrar zoom, impressão/PDF, salvar página, copiar, menu/contexto e outras page tools para aba owner do sender; verificar que ação de A não usa URL/documento de B.
- [ ] 2.6 Atualizar preload e UI para APIs com intenção explícita e resultados escopados, mantendo wrappers legados seguros; verificar testes de contrato e busca estática sem handler privilegiado que leia aba global.

## 3. Privacidade, sugestões e downloads

- [ ] 3.1 Filtrar busca de abas, omnibox e sugestões locais por perfil, partição e privacidade antes de ranking/publicação; verificar que título e URL exclusivos de B não aparecem em A.
- [ ] 3.2 Tornar contexto de caller obrigatório em listar/pausar/retomar/cancelar/repetir/abrir downloads e comparar perfil **e** partição com registro; verificar context missing, outro perfil e partição privada.
- [ ] 3.3 Roteador de eventos de download envia item/progresso somente às janelas autorizadas, inclusive secundária; verificar que A não recebe detalhes de B e B atualiza durante transferência.
- [ ] 3.4 Derivar partição de inventário/limpeza de site do sender e validar escolhas explícitas de outros perfis; verificar tentativa de apagar dados de outra partição sem alteração.
- [ ] 3.5 Persistir preferência de cookies por perfil e aplicá-la às sessões reais; verificar dois perfis com escolhas diferentes antes/depois de restart.
- [ ] 3.6 Substituir regra dos dois últimos rótulos por domínio registrável com PSL mantida e schemeful same-site; verificar `com.br`, subdomínio, IP, localhost e IDN em fixtures.

## 4. Permissões de mídia e logs

- [ ] 4.1 Alinhar permission check com grants persistidos e decisões temporárias por origem/perfil/partição; verificar novo pedido após revogação e check em outro perfil.
- [ ] 4.2 Separar câmera e microfone em pedidos compostos e registrar decisão por capacidade; verificar autorizar só uma delas em fixture de chamada.
- [ ] 4.3 Configurar seleção explícita de display e consentimento de OS para captura de tela; verificar fixture que não recebe tela sem escolha e funciona após consentimento.
- [ ] 4.4 Implementar interrupção/invalidação de streams ao revogar mídia e cleanup ao fechar aba/janela; verificar indicadores e stream em Electron real, com fallback visível onde API nativa exigir recarga.
- [ ] 4.5 Redigir URL de autenticação/popup antes do logger, removendo userinfo/token/código e dados privados; verificar captura de logs com URL de teste contendo segredos.

## 5. Prova integrada

- [ ] 5.1 Executar testes IPC e Electron real com duas janelas de perfis distintos e uma privada, navegando, imprimindo, alterando cookies, pedindo permissão e baixando; verificar ausência de fuga e sucesso no owner correto.
- [ ] 5.2 Executar typecheck/lint/suíte, build empacotado, casos de frame comprometido, sender destruído e handlers ausentes, e `openspec validate enforce-browser-context-isolation --strict`; verificar gates verdes e evidência por plataforma.
- [ ] 5.3 Documentar novos canais, política fail-closed e migração de callers legados; verificar que nenhum caminho do UI usa ID de partição como autoridade.
