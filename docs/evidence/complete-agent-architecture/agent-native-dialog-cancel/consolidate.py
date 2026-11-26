from pathlib import Path
import hashlib,json,datetime
r=Path(__file__).resolve().parent.relative_to(Path.cwd());c=Path('openspec/changes/complete-agent-architecture');read=lambda p:json.loads(Path(p).read_text());sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest();f=read(r/'frozen-before.json');a=read(c/'baseline-audit.json');assert sha(c/'baseline-audit.json')==f['sourceSha256'][str(c/'baseline-audit.json')];assert all(sha(p)==h for p,h in f['compiledSha256'].items())
note='agent-native-dialog-cancel:8.2/9.3 parciais. Trial3:entrada handleChatInput real com planejamento/julgamentos/permissão fixture,seletorOS eCUA reais. Cancelamento retorna7ms antes do pickerfechar,slotpendente bloqueia substituição;SaveCUA posterior devolve destino canônico ao serviço,zero captura/arquivo eRustCancelled.89compilados idênticos,processo normal/perfil removido após handles. Trial1reportedpassed rejeitado pois assertinterceptou retorno de path divergente;trial2picker encerrou antes do cancelamento e exportouPDFpúblico,recolhido deDocumentos,efoirejeitado. Fontes/relatórios preservados,sem causa antecipada atribuída. Sem UIchat renderizada/modeloreal/pacote/assinatura;33/55,22abertas;21/29/13,not-attested;ver review/selo.'
for name in ['tasks.md','implementation-evidence.md','traceability.md']:
 p=c/name;
 if note not in p.read_text():p.write_text(p.read_text()+'\n\n'+note+'\n')
newpaths=[str(c/'agent-native-dialog-cancel-review.md'),str(r/'probe_chat_dialog.cjs'),str(r/'run_native.py')]
changed=[]
for p,h in a['sourceSnapshot'].items():
 if sha(p)!=h:assert p in f['sourceSha256']and f['sourceSha256'][p]==h,p;a['sourceSnapshot'][p]=sha(p);changed.append(p)
for anchor in a['activePath']:
 if anchor['path']in changed:anchor['sha256']=sha(anchor['path'])
for entry in a['evidenceRegistry'].values():
 for p,h in entry['sourceSha256'].items():
  if sha(p)!=h:assert p in changed,p;entry['sourceSha256'][p]=sha(p)
for p in newpaths:assert p not in a['sourceSnapshot'];a['sourceSnapshot'][p]=sha(p)
paths=newpaths+[str(r/'trial-3'/p)for p in ['results.json','picker-settled.json','task-cancelled-ready-for-cua.json','cua-picker-observed.json','cua-selection-receipt.json']]+[str(r/p)for p in ['trial-3-process-receipt.json','trial-1-review.json','trial-2/review.json']]
a['evidenceRegistry']['agent-native-dialog-cancel']={'kind':'current-contract-tests-and-native-fixtures','scope':note,'paths':paths,'sourceSha256':{p:sha(p)for p in paths}};a['incrementNotes'].append(note);a['reviewedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(c/'baseline-audit.json').write_text(json.dumps(a,ensure_ascii=False,indent=2)+'\n');print(len(a['sourceSnapshot']))
