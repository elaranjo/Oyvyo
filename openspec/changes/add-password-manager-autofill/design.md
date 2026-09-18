## Context

O aplicativo força `password-store=basic` no Linux para estabilidade de API keys; isso não é proteção aceitável para passwords. A primeira entrega usa somente Electron `safeStorage` quando uma matriz deny-by-default e probes automatizados comprovam backend forte. `threat-model.md` versão PM-TM-1 é o gate executável, não uma aprovação humana subjetiva.

## Goals / Non-Goals

**Goals:**

- Falhar fechado em basic/plaintext/unknown/unavailable.
- Manter plaintext fora do renderer da chrome e do IPC público.
- Salvar/atualizar/preencher com consentimento e origem exata.
- Listar metadados e excluir registros sem expor segredo.

**Non-Goals:**

- Revelar, copiar, editar ou exportar passwords.
- Importar, sincronizar, gerar passkeys ou armazenar pagamentos.
- Suportar backend apenas porque `safeStorage.isEncryptionAvailable()` retorna true sem classificação efetiva.

## Decisions

### PM-TM-1 e matriz são fonte de suporte

Um detector produz evidência estruturada do backend efetivo. A decisão cruza essa evidência com `threat-model.md`. Combinação ausente ou ambígua é desabilitada. Testes packaged confirmam que flags/runtime não alteraram o backend.

### Cofre no main process e profile-scoped

Índice versionado guarda metadados; payload de password é produzido/consumido por `safeStorage` apenas no main process e store do perfil. O fallback basic das API keys não é reutilizado. Mudança/downgrade do backend bloqueia decrypt/fill e preserva ciphertext para recuperação futura.

### APIs orientadas a capacidade

Preload lista metadados, confirma save/update/delete e solicita fill target-bound. Não existe getter de password/ciphertext nem reveal/copy/export. Fill usa token curto, single-use, ligado a profile, exact origin, frame, document generation, gesture e field.

### Observador isolado e candidato efêmero

O observer envia descritores mínimos. Submissão cria candidato somente em memória e sucesso é heurístico; persistência sempre exige consentimento. Never-save é política por origem/perfil.

### Gerenciador mínimo

A UI renderiza origem, username/metadados e datas, com busca e exclusão confirmada. O conjunto reduzido evita autenticação/reveal/export prematuros e mantém o threat model fechado.

## Risks / Trade-offs

- [Detecção de backend Electron insuficiente em uma plataforma] → Classificar como unknown/disabled até existir probe reproduzível e row específica.
- [Forced basic global afeta o cofre] → Detector identifica a condição e mantém toda feature desabilitada.
- [Página falsifica prompt] → Prompt vive na chrome confiável e mostra origem canônica.
- [Race muda documento/campo] → Token single-use e revalidação imediatamente antes de preencher.
- [Segredo aparece em observabilidade] → Sentinel scanning obrigatório em logs, IPC, errors, snapshots e packaged tests.

## Migration Plan

1. Aplicar security e profile foundation.
2. Adicionar PM-TM-1, detector e matriz com feature disabled por padrão.
3. Implementar cofre/metadados e testes de redaction/isolation.
4. Implementar observer, consentimento e fill tokens.
5. Habilitar somente rows cuja suíte development + packaged passa.

Rollback: desligar save/fill/manager sem apagar payloads; nenhum fallback mais fraco é permitido.
