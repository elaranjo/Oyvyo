# Laya decision model

## Decisão vigente

Laya é um serviço local permanente do navegador **quando instalado**. Após carregar, permanece residente durante a vida do navegador, independente da abertura ou fechamento do painel do agente. Permanente não significa que os pesos estejam instalados em todo ambiente.

Laya faz triagem estruturada. Não autoriza ações, altera risco ou confirma sozinho efeito visual ou conclusão. Qwen2.5-0.5B fornece reasoning local e ShowUI-2B faz grounding visual sob demanda. A observação primária é DOM/acessibilidade/CDP; vision-first foi abandonado pela demora e pelos erros frequentes relatados pelo usuário.

## Implementação e limites atuais

- `src/main.ts::initialiseAgents` constrói `RustLayaDecisionClient`, configura `DecisionGate` e chama `prepare()` em segundo plano. O serviço real de inferência pertence ao sidecar Rust.
- O caminho atual de preparação pode baixar artefatos ausentes. A decisão “permanente, se instalado” não comprova nem introduz uma política de instalação; a distinção entre instalar, preparar e manter residente ainda deve ser conferida na implementação.
- Artefatos ONNX são verificados por tamanho/hash antes da ativação. Estados de preparação, disponibilidade e erro são expostos à interface. O navegador deve permanecer utilizável durante preparação ou falha.
- `DecisionGate` possui modos internos `off`, `shadow` e `active`, mas esses mecanismos não definem Laya como recurso opcional controlado pelo painel. A configuração normal mantém o serviço ativo e migra valores legados conforme a implementação atual.
- A inferência aquecida é descrita no código como aproximadamente 0,9 s na máquina de referência; o timeout padrão é 2,5 s. Isso não representa uma garantia por hardware nem um ciclo agêntico abaixo de 50 ms.
- Limiares de confiança não substituem calibração. A existência de `ACTIVE_PROMOTION_THRESHOLDS` não comprova um gate automático de promoção ou uma avaliação holdout aprovada.
- `HeuristicIntentRouter`, em `oyvyo-core/src/router.rs`, classifica saudações/palavras-chave sem inferência. Seu nome distingue essa heurística do serviço real Laya/ONNX.

## Segurança e diagnóstico

Falha, baixa confiança ou indisponibilidade devem seguir o fallback explícito da capacidade, sem contornar autorização, fabricar análise visual ou declarar sucesso. Não se deve reativar um loop legado como fallback implícito.

Telemetria de decisão deve registrar gate, ramo, motivo, confiança, limiar, latência e identidade do modelo, preservando a privacidade de conteúdo e credenciais. O estado real de prontidão deve permanecer visível.

## Validação

Na auditoria de 2026-10-29 passaram 141 testes TypeScript e 123 testes Rust selecionados; um teste de inferência real do Laya foi ignorado por depender dos artefatos locais. Essa evidência não comprova calibração, desempenho fim a fim, build completo atual ou aceitação em todos os sistemas operacionais. As avaliações reais permanecem nas changes de verificação/recuperação e conclusão proativa.
