from pathlib import Path
import os,subprocess,tempfile,json,hashlib,shutil,concurrent.futures,time
r=Path(__file__).resolve().parent;repo=Path.cwd();env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH']
node=subprocess.check_output(['which','node'],env=env,text=True).strip();sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
files=['src/scripts/agent_candidate_gate.cjs','src/scripts/candidate_provenance.cjs','src/tests/candidate_provenance.test.ts','.github/workflows/release.yml','.github/workflows/release-validation.yml'];frozen={p:sha(p)for p in files};(r/'process-frozen-before.json').write_text(json.dumps(frozen,indent=2)+'\n')
def run(i,mode):
 label=f'{i}-{mode}';out=r/label;out.mkdir(exist_ok=False);tmp=Path(tempfile.mkdtemp(prefix='oyvyo-provenance-process-'));bin_dir=tmp/'bin';bin_dir.mkdir();calls=tmp/'calls.jsonl';manifest=tmp/'manifest.json';bundle=tmp/'bundle.json';manifest.write_text('{}');bundle.write_text('{}')
 fake=bin_dir/'gh';fake.write_text('#!'+node+'\n'+"const fs=require('fs');fs.appendFileSync("+json.dumps(str(calls))+",JSON.stringify({pid:process.pid,args:process.argv.slice(2)})+'\\n');console.log('SYNTHETIC_SECRET_NEVER_IN_DIAGNOSTIC');console.error('SYNTHETIC_SECRET_NEVER_IN_DIAGNOSTIC');"+("setInterval(()=>{},1000);"if mode=='hang'else "process.exit("+('0'if mode=='success'else '1')+");"));fake.chmod(0o755)
 probe=tmp/'probe.cjs';probe.write_text("const p=require("+json.dumps(str(repo/'src/scripts/candidate_provenance.cjs'))+");(async()=>{const result=await p.verifyProvenance("+json.dumps(str(manifest))+","+json.dumps(str(bundle))+",'"+'a'*40+"');console.log(JSON.stringify(result));})().catch(()=>process.exit(3));")
 e=env.copy();e['PATH']=str(bin_dir)+os.pathsep+e['PATH'];started=time.monotonic();completed=subprocess.run([node,str(probe)],env=e,capture_output=True,text=True,timeout=65);elapsed=(time.monotonic()-started)*1000
 assert completed.returncode==0 and not completed.stderr;assert 'SYNTHETIC_SECRET'not in completed.stdout;proof=json.loads(completed.stdout);records=[json.loads(s)for s in calls.read_text().splitlines()];assert len(records)==(2 if mode=='success'else 1)
 assert proof['verified']==(mode=='success')
 for call in records:
  args=call['args'];assert args[:2]==['attestation','verify'];assert args[args.index('--repo')+1]=='elaranjo/Aether-Browser';assert args[args.index('--signer-digest')+1]=='a'*40 and args[args.index('--source-digest')+1]=='a'*40;assert '--bundle'not in args
  alive=subprocess.run(['ps','-p',str(call['pid']),'-o','command='],capture_output=True,text=True);assert str(tmp)not in alive.stdout
 if mode=='hang':assert 'attestation_verifier_timeout'in proof['issueCodes']and elapsed>=44000 and elapsed<55000
 else:assert elapsed<10000
 (out/'proof.json').write_text(json.dumps(proof,indent=2)+'\n');(out/'calls.json').write_text(json.dumps(records,indent=2)+'\n');shutil.rmtree(tmp);assert not tmp.exists()
 row={'round':i,'mode':mode,'ownerExitCode':completed.returncode,'elapsedMs':round(elapsed,2),'fakeGhProcessCount':len(records),'realVerifierCommandProcessControl':True,'ghSignatureResultsAreFixtures':True,'actualGitHubCryptoOrNetwork':False,'noSecretInDiagnostic':True,'temporaryRoot':str(tmp),'removed':True,'frozenInputsUnchanged':all(sha(p)==h for p,h in frozen.items())};assert row['frozenInputsUnchanged'];(out/'results.json').write_text(json.dumps(row,indent=2)+'\n');return row
with concurrent.futures.ThreadPoolExecutor(max_workers=3)as pool:
 futures=[pool.submit(run,i,mode)for i in range(1,4)for mode in ['success','failure','hang']];rows=[f.result()for f in futures]
(r/'process-results.json').write_text(json.dumps(rows,indent=2)+'\n');print(json.dumps({'ownerProcesses':9,'fakeGhProcesses':sum(x['fakeGhProcessCount']for x in rows),'passed':True,'actualSignatureAcceptance':False}))
