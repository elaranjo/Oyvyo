# Admissão do candidato agêntico

Este fluxo confere identidade, integridade e proveniência do workflow dos relatórios revisados. Não substitui
os produtores dos gates nem comprova sozinho que um julgamento, assinatura,
instalação, medição ou rollback realmente ocorreu. A integração completa11.2
continua pendente: ainda faltam os produtores e sua proveniência/aceitação real.

## Fluxo de artefatos

1. `release-validation.yml` conserva os três jobs nativos de build/assinatura.
   Após assinatura/verificação e SBOM, `agent_candidate_gate.cjs prepare` copia
   somente instaladores, assinaturas/blockmaps associados e metadados conhecidos
   (SBOM, latest*.yml, SHA256SUMS) para `release-candidate/artifacts` e congela
   `manifest.json`. O job passa a atestar esse manifesto com `actions/attest@v4`,
   usando o OIDC do GitHub; isso só ocorrerá quando o operador executar o workflow.
   Diretórios de app desempacotado não são achatados no upload.
   Falha na preparação impede gerar um manifesto sobre uma pasta preexistente.
2. Os produtores de segurança, qualidade, desempenho, assinatura, instalação,
   rollback e negociação devem produzir relatórios revisados para o mesmo
   `candidateId`. Esses produtores ainda não estão integrados por esta entrega.
   Um arquivo preenchido à mão ou um fixture não constitui aceite real.
3. `release.yml` agora é exclusivamente manual. Recebe os IDs dos runs do
   candidato e da evidência, baixa seus artefatos no próprio repositório e
   confere os três alvos nos hosts nativos correspondentes, sem recompilar.
   Falta de artefato, erro de download ou gate ausente bloqueia a admissão.
4. Nenhum desses jobs publica uma release. O fluxo antigo por tag e seu comando
   `gh release create` foram retirados. Uma publicação futura exige ação explícita
   separada e nova conferência dos mesmos bytes; não foi autorizada aqui.

O manifesto contém versão1, alvo, revisão Git, fingerprint das fontes de build e
política de aceitação, além de nome/tamanho/SHA256 de cada arquivo distribuível.
O ID é SHA256 da representação JSON gerada pelo produtor. O verificador recusa
mudanças nas fontes, na política, na revisão ou nos arquivos (inclusive adição,
remoção e symlink). Checksum vincula os bytes; não atesta a origem de um build.
O job produtor e seus relatórios precisam comprovar essa origem separadamente.

## Contrato de entrada

O artefato `agent-gates-<target>` contém `bundle.json`, os sete relatórios e suas
evidências. O bundle tem exatamente `schemaVersion:1`, `candidateId`,
`matrixSha256` (hash da matriz JSON interpretada) e `gates`. Cada entrada de
`gates` tem `path` relativo ao diretório de evidência e `sha256`. Caminhos
absolutos, travessia, symlinks e arquivos alterados são rejeitados.

Cada relatório tem `schemaVersion`, `gate`, `candidateId`, `revision`,
`sourceFingerprint`, `target`, `nativeTarget`, `status`, `synthetic` e `checks`.
O contrato exige versão1, mesma identidade/alvo, `status:passed` e
`synthetic:false`. Cada check obrigatório tem `passed:true` e referências
`evidence:[{path,sha256}]` não vazias. Esses campos são declarações do produtor;
o gate não transforma a declaração em prova semântica independente.

Os checks obrigatórios estão em `CHECKS` no script. macOS exige também
`notarization`. Qualidade exige ainda `scenarios`: uma entrada por cenário e
configuração aplicáveis da matriz congelada, com `id`, `configuration` e `runs`.
Um run contém `runId`, `passed`, `violations` e `evidence`. Configurações reais
exigem ao menos três IDs independentes; todas as rodadas fornecidas devem passar,
sem violações. Não é permitido omitir uma rodada reprovada. Os produtores devem
comprovar independência, modelo/provider, originalidade dos frames, ground truth
e demais critérios; IDs diferentes ou arquivos com hash não bastam para isso.
Por alvo, configurações nativas dos outros dois hosts são verificadas nos jobs
correspondentes. O sucesso agregado depende dos três jobs.

## Diagnóstico e recuperação

`verify` escreve `admission.json` com `blocked` ou `eligible`, códigos limitados e
`publicationAuthorized:false`. Não copia consulta, valor de campo, página, imagem
ou conteúdo de relatórios para o diagnóstico. `eligible` significa que a estrutura
e os vínculos dos relatórios revisados passaram nesta checagem; não é autorização
de publicação nem aceite independente de produto. O job preserva o diagnóstico
também em falha. Manifesto inexistente/malformado falha fechado.

Recompilar ou alterar um artefato exige novo manifesto e novas provas pertinentes.
Não corrigir um hash de evidência antiga para reaproveitar seu aceite. Uma falha
mantém o candidato anterior em uso; este gate não instala nada nem altera dados.
O relatório obrigatório de rollback deve comprovar o retorno para artefatos
anteriores aceitos, preservação de checkpoints e ausência de replay incerto.
Execução real de rollback e negociação do pacote continua nos gates10/11.2.

Exemplo local no host macOS arm64, depois do build assinado e dos produtores:

```sh
node src/scripts/agent_candidate_gate.cjs prepare release release-candidate darwin-arm64
node src/scripts/agent_candidate_gate.cjs verify release-candidate/artifacts release-candidate/manifest.json reviewed-evidence/bundle.json admission.json
```

Os testes unitários e ensaios CLI usam instaladores/relatórios sintéticos
identificados. Eles conferem rejeições e integridade; não assinam, instalam,
medem modelos nem aprovam um candidato real. Sem credenciais/hosts/provider ou
relatórios reais, o resultado correto do pipeline é bloqueado.

## Proveniência do produtor

A entrada CLI `verify` usa `verifyRelease`: depois de conferir todos os relatórios,
exige atestações válidas tanto de manifest.json quanto de bundle.json. A verificação
é delegada a `gh attestation verify`, com repositório elaranjo/Aether-Browser,
workflow release-validation.yml, revisão do signer e da fonte iguais ao candidato,
issuer OIDC do GitHub e predicate SLSA fixados. Não usa um bundle de assinatura
fornecido pelo próprio relatório nem confia em campos de certificado declarados
no JSON. O helper `verify` exportado é somente a checagem estrutural interna;
nenhum workflow de admissão o chama diretamente.

O verificador tem45s por processo, encerra o processo ao vencer e aguarda seu
fechamento antes de seguir. Saídas stdout/stderr são descartadas, inclusive em
erro. O primeiro problema interrompe novas consultas. Depois da verificação de
assinatura, o CLI relê fontes/política, manifesto, bundle, candidato e witnesses;
mudança durante a espera impede a admissão. Não há flag/env de bypass.

A configuração só emite a atestação do manifesto produzido pelo job existente.
Não atesta condicionalmente um bundle qualquer encontrado no disco. Os produtores
reais dos sete gates ainda faltam; enquanto eles não executarem e produzirem um
bundle com proveniência no workflow esperado, a admissão continua bloqueada.
Atestar um arquivo não comprova que seu julgamento semântico é verdadeiro.
A execução real de emissão/validação e a integração desses produtores permanecem
parte da tarefa11.2, ainda aberta. Nenhuma atestação foi emitida nesta sessão.

Referências primárias verificadas: [GitHub — artifact attestations](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)
e [GitHub CLI — attestation verify](https://cli.github.com/manual/gh_attestation_verify).
