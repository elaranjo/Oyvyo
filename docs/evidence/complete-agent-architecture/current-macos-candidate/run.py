import json,subprocess,hashlib,os
from pathlib import Path
r=Path(__file__).resolve().parent;v=json.loads((r/'paths.json').read_text());bundle=Path(v['bundle']);frozen=json.loads((r/'frozen-before.json').read_text())
def sha(p):
 h=hashlib.sha256()
 with Path(p).open('rb')as f:
  for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
 return h.hexdigest()
def inventory():
 return {str(p.relative_to(bundle)):{'link':os.readlink(p)}if p.is_symlink()else{'sha256':sha(p)}for p in sorted(bundle.rglob('*'))if p.is_file()or p.is_symlink()}
assert json.loads((r/'package-process.json').read_text())['exitCode']==0
with(r/'packaged-resources.log').open('w')as f:subprocess.run(['node','src/scripts/verify_packaged_resources.cjs','darwin','arm64',v['packageOutput']],stdout=f,stderr=subprocess.STDOUT,check=True)
(r/'bundle-before.json').write_text(json.dumps({'inventory':inventory()},indent=2)+'\n')
# Exact current compiled content must be in the archive/native resource.
js="const a=require('@electron/asar'),fs=require('node:fs'),c=require('node:crypto');let v=JSON.parse(fs.readFileSync(process.argv[1])),bundle=process.argv[2],out={};for(const [p,h]of Object.entries(v.compiledSha256)){let data=p==='target/release/oyvyo-agent'?fs.readFileSync(bundle+'/Contents/Resources/bin/oyvyo-agent'):a.extractFile(bundle+'/Contents/Resources/app.asar',p);let got=c.createHash('sha256').update(data).digest('hex');if(got!==h)throw Error(p);out[p]=got;}process.stdout.write(JSON.stringify(out,null,2)+'\\n');"
with(r/'packaged-modules.json').open('w')as f:subprocess.run(['node','-e',js,str(r/'frozen-before.json'),str(bundle)],stdout=f,check=True)
receipts=[]
for n in range(1,4):
 with(r/f'round-{n}.log').open('w')as f:p=subprocess.run(['node','src/scripts/smoke_packaged_agent_runtime.cjs',str(bundle),v['models'],str(r/f'round-{n}')],stdout=f,stderr=subprocess.STDOUT)
 receipt={'round':n,'exitCode':p.returncode}
 report=r/f'round-{n}/results.json'
 if report.exists():
  d=json.loads(report.read_text());receipt.update({k:d.get(k)for k in ['passed','mainExitCode','componentExitCode','temporaryRootRemoved','forcedAppCleanup']})
 receipts.append(receipt);(r/'round-processes.json').write_text(json.dumps(receipts,indent=2)+'\n');print(json.dumps(receipt),flush=True)
 if p.returncode!=0:raise SystemExit(p.returncode)
(r/'bundle-after.json').write_text(json.dumps({'inventory':inventory()},indent=2)+'\n');assert json.loads((r/'bundle-before.json').read_text())==json.loads((r/'bundle-after.json').read_text())
for p,h in frozen['compiledSha256'].items():assert sha(p)==h,p
print('Three independent native package rounds passed; exact bundle and compiled bytes unchanged.',flush=True)
