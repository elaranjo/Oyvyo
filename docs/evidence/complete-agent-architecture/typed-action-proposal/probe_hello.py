from pathlib import Path
import hashlib,json,subprocess
r=Path(__file__).resolve().parent;binary=Path('target/release/oyvyo-agent');before=hashlib.sha256(binary.read_bytes()).hexdigest()
request={'protocol_version':2,'request_id':'typed-action-readiness','type':'hello','payload':{'supported_versions':[2]}}
p=subprocess.run([str(binary.resolve())],input=json.dumps(request)+'\n',capture_output=True,text=True,timeout=15)
(r/'hello.stdout').write_text(p.stdout);(r/'hello.stderr').write_text(p.stderr)
assert p.returncode==0,p.returncode
rows=[json.loads(line)for line in p.stdout.splitlines()if line.strip()];matching=[row for row in rows if row.get('request_id')==request['request_id']];assert len(matching)==1
row=matching[0]['response'];payload=row['payload'];capabilities=payload['capabilities'];assert row['type']=='hello'
assert 'agent.typed-effect-expectation.v1'not in capabilities
assert 'agent.typed-control-observation.v1'in capabilities
assert hashlib.sha256(binary.read_bytes()).hexdigest()==before
receipt={'releaseSha256':before,'exitCode':p.returncode,'typedExpectationCapabilityAdvertised':False,'typedControlObservationCapabilityAdvertised':True,'scope':'actual release hello only; no task/planning/browser/model/action acceptance'}
(r/'hello-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))
