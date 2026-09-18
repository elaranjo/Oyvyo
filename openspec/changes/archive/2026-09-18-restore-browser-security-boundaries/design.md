## Context

O processo principal configura hoje argumentos globais do Chromium, preferências de `webPreferences`, validação de certificados, remote debugging e um bridge WebSocket. Essas decisões atravessam a criação de toda janela e aba e tornam impossível tratar uma correção isoladamente. O contrato esperado já existe em `browser-security-hardening`; esta mudança o transforma em invariantes verificáveis. Veja `proposal.md` para a motivação.

## Goals / Non-Goals

**Goals:**

- Centralizar opções seguras de criação de conteúdo web e aplicá-las uniformemente a janelas, abas e popups.
- Remover bypasses globais de SOP/TLS e preservar uma exceção de desenvolvimento impossível de transportar para produção.
- Reduzir automação e IPC a canais locais, mínimos, validados e vinculados ao ciclo de vida da instância.
- Tornar as fronteiras observáveis por testes sem depender de páginas externas.

**Non-Goals:**

- Criar a UI completa de permissões por site ou limpeza de dados, tratada em mudança posterior.
- Construir uma página avançada de diagnóstico de certificados ou permitir exceções permanentes.
- Reprojetar o protocolo funcional do agente além da substituição do transporte interno inseguro.

## Decisions

### Uma fábrica única definirá preferências seguras de conteúdo

Toda criação de `BrowserWindow`, `BrowserView` e popup consumirá a mesma configuração que fixa sandbox, context isolation, ausência de Node integration e preload mínimo. Call sites poderão acrescentar somente opções não relacionadas a segurança; chaves protegidas serão sobrescritas pela fábrica.

Isso reduz deriva entre abas e janelas. A alternativa de corrigir cada call site separadamente foi rejeitada porque novas superfícies poderiam reintroduzir defaults inseguros.

### Segurança web e TLS serão defaults invariantes de produção

Flags de bypass e handlers que aprovam certificados serão removidos. Falhas TLS seguirão o fluxo de erro do Chromium e serão traduzidas em uma superfície interna de erro que não carrega a origem rejeitada. Uma exceção de desenvolvimento exigirá simultaneamente build não empacotada e opt-in explícito; a build empacotada não conterá um caminho funcional para ativá-la.

Foi rejeitada a manutenção de uma allowlist persistente de certificados autoassinados porque ela amplia o modelo de confiança e conflita com o objetivo de restabelecer uma base segura.

### Automação CDP usará obrigatoriamente `webContents.debugger`

O main process anexará `webContents.debugger` somente ao target ativo e gerenciado, enviará comandos CDP pela API Electron e desanexará ao trocar, fechar ou invalidar o target. Nenhuma porta de remote debugging, endpoint HTTP/WebSocket ou promessa de autenticação sobre o endpoint bruto do Chromium fará parte do runtime normal.

Manter uma porta fixa, escolher porta aleatória ou tentar autenticar externamente o endpoint Chromium foram rejeitados: o endpoint bruto não oferece a fronteira de autenticação exigida e continua ampliando a superfície local. Remover CDP totalmente também foi rejeitado porque o runtime agêntico depende de comandos de depuração.

### Um registro único governará todas as páginas internas

O scheme privilegiado será registrado antes de `ready`. Um roteador no main process mapeará IDs fechados a entrypoints empacotados e metadados de segurança: CSP, preload dedicado opcional, navegações externas permitidas e capacidades. O handler não aceitará caminhos do renderer e bloqueará traversal. A página de erro TLS será o primeiro consumidor; nova aba e reader mode deverão se registrar nessa fundação.

Schemes separados por feature e `file://` foram rejeitados por duplicar decisões, dificultar CSP consistente e ampliar acesso a arquivos. Um servidor HTTP local foi rejeitado por criar outra superfície de rede desnecessária.

### O bridge interno migrará de TCP/WebSocket para IPC tipado

Chat, streaming, cancelamento e eventos do agente serão mapeados para um conjunto explícito de mensagens request/response e eventos. O preload exporá métodos específicos, validará formatos básicos e o main process validará remetente, schema, limites e estado antes de executar. O bridge manterá cancelamento e encerramento por janela para evitar streams órfãos.

Manter WebSocket em loopback com token foi rejeitado: seria mais seguro que o estado atual, mas continuaria criando uma superfície de rede desnecessária para comunicação dentro do mesmo aplicativo.

### Verificação combinará testes de configuração e ataques negativos

Testes unitários inspecionarão a configuração efetiva e os validadores de IPC. Testes de integração tentarão acesso cross-origin, Node/Electron a partir de conteúdo remoto, certificado inválido controlado, conexão externa ao CDP e invocação de canais não permitidos. Esse conjunto valida comportamento, não apenas presença de flags.

## Risks / Trade-offs

- [Integrações atuais podem depender de CORS desabilitado ou TLS inválido] → Inventariar falhas em testes e corrigir a integração na origem; não adicionar bypass global.
- [Sandbox pode quebrar preloads que usam Node diretamente] → Mover operações privilegiadas para handlers estreitos no main process antes de habilitar a invariante em todos os call sites.
- [Migração do streaming pode alterar ordenação ou cancelamento] → Definir IDs de request, sequência terminal única e testes de compatibilidade antes de remover o servidor antigo.
- [`webContents.debugger` pode disputar anexação com DevTools ou outro cliente] → Centralizar ownership, detectar conflito explicitamente e desanexar em toda troca/fechamento de target.
- [Página interna pode concentrar privilégios demais] → Preload dedicado por ID, CSP declarativa e testes negativos de rota, script e remetente.
- [Página de erro TLS pode induzir confiança excessiva] → Não oferecer bypass nesta etapa e apresentar origem e motivo sem renderizar conteúdo remoto.

## Migration Plan

1. Introduzir a fábrica segura e testes de invariantes, ainda sem alterar todos os consumidores.
2. Migrar janelas, abas e popups para a fábrica e corrigir dependências de preload.
3. Migrar chat e eventos do agente para IPC com compatibilidade temporária apenas em desenvolvimento/testes.
4. Migrar automação para `webContents.debugger`, removendo por completo o bootstrap da remote debugging port.
5. Registrar o scheme/roteador interno e mover a página TLS para o registro comum.
6. Remover flags, handlers TLS permissivos e servidor WebSocket da build de produção.
7. Executar a suíte de ataques negativos e smoke tests de navegação, páginas internas e agente.

Rollback: reverter a release como unidade. Não reativar bypasses globais em produção; durante desenvolvimento, usar somente o opt-in explicitamente limitado a build não empacotada.
