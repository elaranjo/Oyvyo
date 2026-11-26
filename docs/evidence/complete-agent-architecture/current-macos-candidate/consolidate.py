from pathlib import Path
import json,hashlib,datetime,shutil
r=Path(__file__).resolve().parent;b=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
frozen=read(r/'frozen-before.json');prior=Path(frozen['previousValidation']);old=read(prior)
assert sha(prior)==frozen['previousValidationSha256']
for p,h in old['evidenceSha256'].items():assert sha(p)==h,p
for p,h in frozen['compiledSha256'].items():assert sha(p)==h,p
for p,h in frozen['sourceSha256'].items():assert sha(p)==h,p
modules=read(r/'packaged-modules.json');assert len(modules)==81 and modules==frozen['compiledSha256']
assert read(r/'bundle-before.json')==read(r/'bundle-after.json')
receipts=read(r/'round-processes.json');assert len(receipts)==3
for n,receipt in enumerate(receipts,1):
 assert receipt['exitCode']==0 and receipt['passed']and receipt['mainExitCode']==0 and receipt['componentExitCode']==0 and receipt['temporaryRootRemoved']and not receipt['forcedAppCleanup']
 d=read(r/f'round-{n}/results.json')
 for k in ['passed','actualMainBootstrap','actualModelInference','mainOwnedQwenInference','visibleChat','frozenResourcesAndSourceWeightsUnchanged','temporaryRootRemoved']:assert d[k],(n,k)
 assert d['surface']['bridge']and d['configuredProvider']=='embedded'and d['componentQwen']['ready']and not d['ownProcessesRemaining']and not Path(d['temporaryRoot']).exists()
 assert d['resourceSha256']['bin/oyvyo-agent']==frozen['nativeBinarySha256']
 assert d['layaDecision']['answers']['status']['choice']=='ready'and d['layaDecision']['answers']['obstacle']['choice']=='none'
 assert abs(d['layaDecision']['answers']['status']['probabilities']['ready']-.8081)<.0002 and abs(d['layaDecision']['answers']['obstacle']['probabilities']['none']-.6471)<.0002
 assert .66<=d['showuiPoint']['x']<=.95 and .58<=d['showuiPoint']['y']<=.73
assert read(r/'visual-review.json')['allThreeChatFramesObserved']
contract=b/'current-macos-candidate-review.md'
contract.write_text('''# Candidato macOS corrente — renovação técnica de 10.2

O bundle anterior tinha 80 artefatos compilados; o diagnóstico de invalidação alterou três e adicionou um. Foi gerado um bundle macOS arm64 isolado com os 81 artefatos atuais, sem recompilar fontes, substituir release existente, baixar modelos, assinar ou publicar. A comparação extrai cada artefato do asar (ou do recurso binário), confronta o SHA-256 com o checkout e congela toda a árvore do app, incluindo links, antes/depois dos ensaios.

Três rodadas independentes passaram com processos/perfis novos e os mesmos bytes. O main real do pacote iniciou a UI React, a ponte createTab, o sidecar e Laya; Qwen0.5B respondeu Olá pelo chat e a resposta foi observada nos três frames. Depois de fechar o app, o controlador SDK separado com mesmos bytes do pacote verificou Qwen estruturado, grounding ShowUI dentro do retângulo conhecido e as decisões/probabilidades golden Laya. App e componente saíram com código zero, sem cleanup forçado ou processos remanescentes; perfis temporários removidos. Resources/bin, pesos instalados e a árvore inteira do bundle permaneceram iguais.

PATH do app e componentes restrito ao sistema; HOME/cwd isolados e pesos previamente instalados sem downloads. Node é controlador externo do ensaio; não é runtime de produto. Não é instalação limpa nem boot frio do SO. A execução usa um único Mac, com hardware/versões em environment.json. ShowUI/Laya no componente separado não comprovam tarefa visual end-to-end pelo chat; greeting e golden conhecido não comprovam qualidade semântica geral, pesquisa, recuperação ou holdout.

Evidência: docs/evidence/complete-agent-architecture/current-macos-candidate/validation.json; caminhos em paths.json; inventários em bundle-before.json/bundle-after.json; hashes dos 81 artefatos em packaged-modules.json; recibos em round-processes.json; resultados e screenshots em round-1..3. Provas anteriores de 80 artefatos continuam históricas; não foram alteradas ou reetiquetadas.

A tarefa 10.2 já estava concluída e agora tem prova técnica do candidato corrente. Nenhuma tarefa adicional é promovida: 32/55 completas, 23 abertas; 18/32/13 origens, 124 cenários/63 origens, not-attested. Assinatura/notarização, instalação limpa/upgrade/rollback, desempenho agregado, segurança/qualidade completas e Windows/Linux continuam com os critérios integrais. Qwen0.5B preservado; nenhuma comparação de modelo, conta/cloud, commit ou publicação.
''')
summary='current-macos-candidate:renovação técnica de10.2 para os81 artefatos atuais. Novo bundle isolado, três processos/perfis com Qwen real no main/chat/React e ShowUI/Laya no componente SDK separado; frames observados, goldens mantidos, exit0/limpeza e árvore integral preservada. Provas80artefatos permanecem históricas; sem qualidade geral, desempenho, assinatura, instalação limpa ou outros alvos.32/55,23abertas;18/32/13,124cenários/63origens,not-attested. Ver current-macos-candidate-review.md e selo próprio.'
changed=[str(b/f)for f in ['tasks.md','implementation-evidence.md','traceability.md','baseline-audit.json']]
for p in changed:
 dest=r/'before'/p;dest.parent.mkdir(parents=True,exist_ok=True);assert not dest.exists();shutil.copy2(p,dest)
for p in changed[:3]:
 with Path(p).open('a')as f:f.write('\n\n'+summary+'\n')
a=read(b/'baseline-audit.json');before=read(r/'before'/b/'baseline-audit.json');a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();a['incrementNotes'].append(summary)
paths=[str(contract),'src/scripts/smoke_packaged_agent_runtime.cjs','src/scripts/verify_packaged_resources.cjs']+[str((r/f'round-{n}/results.json').relative_to(Path.cwd()))for n in range(1,4)]
a['evidenceRegistry']['current-macos-candidate']={'kind':'current-unsigned-macos-bundle-real-inference','scope':summary,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}}
for p in changed[:3]:
 if p in a['sourceSnapshot']:assert sha(r/'before'/p)==a['sourceSnapshot'][p];a['sourceSnapshot'][p]=sha(p)
for row in a['activePath']:
 if row['path']in changed[:3]:assert sha(r/'before'/row['path'])==row['sha256'];assert row['anchor']in Path(row['path']).read_text().splitlines()[row['line']-1];row['sha256']=sha(row['path'])
for e in a['evidenceRegistry'].values():
 for p in changed[:3]:
  if p in e['sourceSha256']:assert sha(r/'before'/p)==e['sourceSha256'][p];e['sourceSha256'][p]=sha(p)
(b/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n')
print('Consolidated three real package rounds; no task promotion.')
