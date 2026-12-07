## Why

A suíte Vitest apresentou 68 falhas com Node 24.22.1, incluindo expectativas e fixtures desatualizadas, uma classificação de permissão questionável e casos críticos de runtime ainda sem diagnóstico conclusivo. Dois testes do sidecar Rust também falharam na execução local; a baseline não pode ser considerada confiável enquanto esses resultados não forem reconciliados.

## What Changes

- Reproduzir e classificar as falhas no estado vigente, corrigindo regressões reais e atualizando fixtures ou asserções somente após conferir o contrato atual.
- Distinguir navegação comum de acesso a dados sensíveis pelo contexto, preservando a autoridade de permissão e as proteções de dados pessoais.
- Restaurar verificações significativas para revisão independente, imagens, autorização, cancelamento, observações atuais, recuperação e proveniência de release.
- Investigar as duas falhas Rust e os testes instáveis, identificando ambiente, concorrência ou defeito antes da correção.
- Validar a suíte completa com Node fixado e os testes Rust, registrando revisão, comandos, resultados e limites da evidência.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `agent-permissions`: distinguir um link de navegação não sensível de um campo que solicita dado pessoal, sem afrouxar autorizações baseadas em efeito e contexto.
- `test-coverage`: exigir a reconciliação rastreável das falhas e preservar as verificações de comportamento e segurança ao atualizar testes.

## Impact

Afeta testes Vitest, fixtures de runtime e release, política de permissões e os pontos de implementação TS ou Rust cuja investigação comprovar defeito. Interage com `complete-agent-architecture` e seus artefatos de auditoria; não concede aceite de produção, altera regras de publicação ou inclui refatoração geral e correção de lint não relacionada.
