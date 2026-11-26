from pathlib import Path
import os,subprocess,tempfile,json,hashlib,shutil,platform
r=Path(__file__).resolve().parent/'cli-final';r.mkdir(exist_ok=False);script='src/scripts/agent_candidate_gate.cjs'
e=os.environ.copy();e['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+e['PATH']
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
files=[script,'src/tests/agent_candidate_gate.test.ts','.github/workflows/release.yml','.github/workflows/release-validation.yml','openspec/changes/complete-agent-architecture/acceptance-matrix.json']
frozen={p:sha(p)for p in files};(r/'cli-frozen-before.json').write_text(json.dumps(frozen,indent=2)+'\n')
target=subprocess.check_output(['node','-p',"process.platform+'-'+process.arch"],env=e,text=True).strip();rows=[]
for i in range(1,4):
 out=r/f'cli-{i}';out.mkdir(exist_ok=False);tmp=Path(tempfile.mkdtemp(prefix='oyvyo-candidate-cli-'));source=tmp/'source';source.mkdir();(source/'Synthetic.dmg').write_text('SYNTHETIC CLI FIXTURE - NOT AN INSTALLER');(source/'private.json').write_text('{"fixture":"not distributable"}');dest=tmp/'candidate'
 calls=[]
 def run(label,args,expected):
  p=subprocess.run(['node',script]+args,env=e,capture_output=True,text=True);(out/f'{label}.stdout').write_text(p.stdout);(out/f'{label}.stderr').write_text(p.stderr);calls.append({'label':label,'exitCode':p.returncode,'expected':expected});assert p.returncode==expected,(label,p.stdout,p.stderr)
 run('prepare',['prepare',str(source),str(dest),target],0)
 assert not(dest/'artifacts/private.json').exists();shutil.copyfile(dest/'manifest.json',out/'manifest.json');manifest=json.loads((dest/'manifest.json').read_text());assert manifest['target']==target
 bundle=tmp/'evidence/bundle.json';bundle.parent.mkdir();diagnostic=tmp/'admission.json'
 run('missing-gates',['verify',str(dest/'artifacts'),str(dest/'manifest.json'),str(bundle),str(diagnostic)],1);missing=json.loads(diagnostic.read_text());assert missing['status']=='blocked' and not missing['publicationAuthorized'];(out/'missing-gates.json').write_text(json.dumps(missing,indent=2)+'\n')
 (dest/'artifacts/Synthetic.dmg').write_text('SYNTHETIC RECOMPILED BYTES')
 run('changed-artifact',['verify',str(dest/'artifacts'),str(dest/'manifest.json'),str(bundle),str(diagnostic)],1);changed=json.loads(diagnostic.read_text());assert 'candidate_artifacts_changed'in changed['issueCodes'];(out/'changed-artifact.json').write_text(json.dumps(changed,indent=2)+'\n')
 shutil.rmtree(tmp);assert not tmp.exists();rows.append({'round':i,'calls':calls,'target':target,'temporaryRoot':str(tmp),'removed':True,'fixtureInstallerAndAbsentReports':True,'noSignatureInstallModelOrPublication':True,'frozenInputsUnchanged':all(sha(p)==h for p,h in frozen.items())});assert rows[-1]['frozenInputsUnchanged']
(r/'cli-results.json').write_text(json.dumps(rows,indent=2)+'\n');print(json.dumps({'rounds':3,'processes':9,'fixtureOnly':True,'passed':True}))
