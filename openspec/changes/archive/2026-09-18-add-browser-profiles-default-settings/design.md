## Context

`establish-browser-profile-foundation` fornece registry, contexto, partição, storage e IPC profile-scoped; esta change é consumidora e não duplica esses mecanismos. Preferências de startup, busca e downloads precisam existir antes ou independentemente de seus consumidores para evitar ciclos entre settings, omnibox, sessão e download manager.

## Goals / Non-Goals

**Goals:**

- Entregar administração visível de perfis usando exclusivamente contratos da foundation.
- Definir um schema canônico e versionado de preferências por perfil.
- Resolver startup deterministicamente com adapters opcionais.
- Permitir testar busca e download prefs sem omnibox ou download manager.

**Non-Goals:**

- Implementar registry, partições, migração `Default` ou autorização IPC.
- Implementar sugestões da omnibox, ciclo de download ou persistência de sessão.
- Criar página de nova aba, histórico, bookmarks ou credenciais.

## Decisions

### Foundation é pré-requisito unidirecional

UI/serviços desta change chamam contratos administrativos da foundation. Nenhum módulo da foundation importa settings ou componentes de perfil. Exclusão usa estado pendente/close handles da foundation e só atualiza a UI após confirmação.

### Schema discriminado para startup

`startup` será uma união: `{mode:'new-tab'}`, `{mode:'home-pages', urls: URL[]}` ou `{mode:'restore'}`. Não haverá campos paralelos ambíguos como `restore=true` junto de uma homepage. URLs são normalizadas/validadas no processo principal.

### Bootstrap por adapters opcionais

O orquestrador consulta a preferência e chama `NewTabProvider` ou `SessionRestoreProvider` quando registrado. `restore` sem provider/sessão cai explicitamente em nova aba; isso permite concluir e testar a change antes das features consumidoras.

### Busca como catálogo + função pura

O schema de provider contém ID, nome e template HTTPS com um placeholder obrigatório. Uma função pura recebe provider e consulta e retorna URL validada. A omnibox futura só consome esse contrato.

### Download prefs sem ownership de download

Settings valida e persiste diretório e `askEveryTime`. Um contrato de leitura expõe valores; `add-web-download-management` decide quando usá-los, colisão, segurança e lifecycle.

### UI profile-scoped pelo sender

Preload não envia profile ID para ler/gravar settings. O main resolve o contexto do sender via foundation. Ações administrativas que selecionam outro perfil usam IDs apenas em endpoints estreitos da foundation, não para abrir stores arbitrários.

## Risks / Trade-offs

- [Consumer ausente torna uma opção sem efeito imediato] → Explicar fallback e testar adapters ausentes, mantendo preferência válida para instalação futura.
- [Dois owners tentam definir search/download defaults] → Exportar contratos canônicos daqui e remover schemas duplicados das changes consumidoras.
- [Exclusão parcial engana o usuário] → Manter item pendente e só remover após confirmação da foundation.
- [Home pages criam muitas abas] → Validar limite configurável e ordem determinística.

## Migration Plan

1. Aplicar security foundation e profile foundation.
2. Registrar schema de settings na storage factory.
3. Migrar settings globais compatíveis para `Default` pelo adapter consumidor.
4. Habilitar profile selector e editor de preferências.
5. Conectar adapters de sessão, nova aba, omnibox e downloads conforme essas changes forem aplicadas.

Rollback: ocultar múltiplos perfis e usar `Default`; preservar preferências discriminadas sem convertê-las para formatos de consumers ausentes.
