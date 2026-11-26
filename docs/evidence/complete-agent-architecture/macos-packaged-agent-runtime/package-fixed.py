from pathlib import Path
import json,os,subprocess
r=Path(__file__).resolve().parent;paths=json.loads((r/'paths-fixed.json').read_text());env=os.environ.copy();env['PATH']='/Users/ernanelaranjo/.nvm/versions/node/v24.22.1/bin:'+env['PATH'];env['CSC_IDENTITY_AUTO_DISCOVERY']='false'
args=['node_modules/.bin/electron-builder','--mac','--arm64','--dir','--publish','never','--config.mac.forceCodeSigning=false','--config.mac.notarize=false','--config.npmRebuild=false','--config.directories.output='+paths['packageOutput']]
with(r/'package-fixed.log').open('w')as log:p=subprocess.run(args,env=env,stdout=log,stderr=subprocess.STDOUT)
(r/'package-fixed-receipt.json').write_text(json.dumps({'exitCode':p.returncode,'arguments':args,'unsigned':True,'nativeDependenciesRebuilt':False,'output':paths['packageOutput']},indent=2)+'\n');raise SystemExit(p.returncode)
