## Why

O navegador não salva credenciais nem preenche formulários, e o importador explicitamente ignora senhas. Como credenciais são dados de máximo risco, a capacidade deve ter threat model e fronteira próprios em vez de ser anexada a ferramentas genéricas.

## What Changes

- Armazenar credenciais por perfil usando Electron `safeStorage` somente quando a runtime comprovar backend forte; desabilitar a feature em `password-store=basic`, plaintext ou backend indisponível.
- Detectar submissões de login e solicitar consentimento explícito antes de salvar ou atualizar.
- Oferecer autofill somente para origem correspondente, após gesto do usuário e sem expor senha ao renderer não confiável.
- Criar gerenciador inicial restrito a listar/pesquisar metadados e excluir credenciais, sem revelar, copiar, editar ou exportar segredos neste incremento.
- Bloquear preenchimento em origens inseguras, lookalikes e frames de origem incompatível; registrar apenas diagnósticos sem segredos.
- Versionar um threat model verificável, checklist e matriz de plataformas/backends como gates reproduzíveis de suporte.

## Capabilities

### New Capabilities

- `password-manager`: armazenamento, consentimento, consulta e ciclo de vida seguro de credenciais.
- `form-autofill`: preenchimento controlado de credenciais e dados de formulário por origem.

### Modified Capabilities

- Nenhuma.

## Impact

Afeta preload/IPC, injeção controlada em páginas, Electron `safeStorage`, perfis, settings e UI. Depende de `restore-browser-security-boundaries` e `establish-browser-profile-foundation`. O suporte é decidido por checklist versionado, testes e matriz de backend/plataforma, não por aprovação subjetiva.
