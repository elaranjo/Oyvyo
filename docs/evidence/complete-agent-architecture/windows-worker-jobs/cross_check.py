from pathlib import Path
import json,os,subprocess,hashlib,datetime,shutil
out=Path(__file__).resolve().parent
read=lambda p:json.loads(Path(p).read_text())
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
t=read(out/'cross-toolchain.json');root=Path(t['root'])
files=['crates/oyvyo-agent-sidecar/src/worker_process.rs','crates/oyvyo-agent-sidecar/src/windows_worker.rs','crates/oyvyo-agent-sidecar/src/windows_worker_encoding.rs','crates/oyvyo-agent-sidecar/src/model_runtime.rs','crates/oyvyo-agent-sidecar/Cargo.toml','Cargo.lock',str(root/'harness/Cargo.toml'),str(root/'harness/Cargo.lock'),str(root/'harness/src/lib.rs'),t['compiler']['executable']]
for target in ['x86_64-pc-windows-gnu','x86_64-pc-windows-msvc']:
 dest=out/target;dest.mkdir(exist_ok=False)
 frozen={p:sha(p) for p in files};(dest/'frozen-before-run.json').write_text(json.dumps(frozen,indent=2)+'\n')
 env=os.environ.copy();env['RUSTFLAGS']='--sysroot '+t['sysroot'];env['RUSTC']=t['compiler']['executable'];env['CARGO_TARGET_DIR']=str(root/'target-official')
 command=['cargo','check','--locked','--offline','--tests','--target',target,'--manifest-path',str(root/'harness/Cargo.toml')]
 with (dest/'check.log').open('w') as f:p=subprocess.run(command,env=env,stdout=f,stderr=subprocess.STDOUT)
 result={'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'passed':p.returncode==0,'exitCode':p.returncode,'command':command,'crossTypecheckOnly':True,'nativeWindowsExecution':False,'fullWorkspaceCompiled':False,'actualProductModulesIncludedByPath':True,'frozenInputsUnchanged':all(sha(p)==h for p,h in frozen.items())}
 (dest/'results.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result));assert result['passed'] and result['frozenInputsUnchanged']
