## Context

Reader mode precisa de página interna segura, tradução precisa de provider concreto, e áudio/mute já pertencem a `improve-tab-productivity`. Esta change depende de `internal-page-registry` fornecido pelo hardening, `ProfileContext`, `MediaState` de tab productivity e primitives acessíveis/responsivas. Não registra novo scheme e não cria um segundo estado de áudio.

## Goals / Non-Goals

**Goals:**

- Extrair/sanitizar conteúdo uma vez para reader e tradução.
- Registrar reader mode no internal-page registry.
- Entregar adapter HTTP LibreTranslate-compatible HTTPS, configurável e testável.
- Adicionar play/pause/PiP consumindo `MediaState` canônico.

**Non-Goals:**

- Possuir áudio, mute, grupos ou persistência de tabs.
- Criar router/scheme interno.
- Oferecer tradução offline ou fallback remoto automático.
- Contornar DRM/autoplay ou baixar mídia.

## Decisions

### Dependências explícitas e unidirecionais

Hardening fornece `internal-page-registry`; profile foundation fornece contexto; tab productivity fornece `MediaState`; accessibility fornece padrões de controles. Esta change apenas registra descriptor reader, lê snapshots e envia comandos narrow. Falta de dependência produz unavailable, não implementação substituta.

### Documento extraído como dados não confiáveis

Um isolated-world extractor gera árvore allowlisted. Reader renderiza componentes internos; tradução envia apenas segmentos textuais. HTML remoto nunca é reinjetado.

### Reader registrado no internal-page-registry

A feature registra route/descriptor/preload mínimo. Registry resolve scheme, CSP baseline, profile partition e uniqueness. O conteúdo extraído permanece untrusted e links voltam ao roteamento web.

### Adapter HTTP LibreTranslate-compatible

Config contém endpoint HTTPS, source/target, API key opcional mantida fora do renderer, timeout e limites. Adapter possui `languages`/health opcional e `translate` contract. Não há default público implícito: sem endpoint válido a UI exibe unavailable/configure.

Testes contract rodam contra servidor mock compatível; E2E sobe fixture HTTP local somente no harness controlado ou endpoint TLS fixture confiável, verificando request, consentimento, cancelamento e reconstrução. Produção exige HTTPS.

### Consentimento por fronteira remota

Antes do primeiro envio ao endpoint configurado, UI mostra host/provider e categorias de conteúdo. Consentimento é profile-scoped e revogável. Trocar endpoint invalida consentimento anterior.

### MediaState é read model canônico

Controles leem sessão/estado/version/document generation de tab productivity. Comandos retornam ack e aguardam novo snapshot antes de mudar UI. PiP é associado à sessão/aba e limpo por lifecycle. Nenhum campo de audible/muted é persistido aqui.

## Risks / Trade-offs

- [Endpoint compatível diverge do contrato] → Contract check, validação estrita e unavailable sem fallback.
- [HTTP local de teste relaxa produção] → Exceção somente no harness injetado; validator de produção aceita apenas HTTPS.
- [Sanitização falha] → DOM allowlist, CSP do registry e corpus adversarial.
- [MediaState atrasado] → Versões monotônicas e UI pending até ack/snapshot.
- [Change aplicada sem dependência] → Gate de prerequisite e estados unavailable explícitos.

## Migration Plan

1. Aplicar hardening/internal-page-registry, profile foundation, tab productivity e accessibility.
2. Adicionar extractor/model e registrar reader descriptor.
3. Implementar configuração/adapter LibreTranslate-compatible e contract tests.
4. Adicionar consentimento, UI unavailable e E2E com servidor compatível mock.
5. Adicionar comandos play/pause/PiP sobre MediaState.

Rollback: remover descriptor/controles/providers por flags; snapshots extraídos/traduzidos são efêmeros e MediaState permanece pertencendo a tab productivity.
