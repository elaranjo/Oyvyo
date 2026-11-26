// Explicitly injected rename failure; executes real old/current CLI with its
// original module location, isolated output and actual pinned ONNX payload.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const original=path.resolve('src/scripts/stage_onnx_runtime.cjs'),root=path.resolve(process.argv[4]),target=path.join(root,'onnxruntime'),rename=fs.renameSync;let injected=false;
fs.renameSync=(from,to)=>{if(path.resolve(String(to))===target&&!injected){injected=true;throw Object.assign(new Error('Controlled activation rename failure'),{code:'EACCES'});}return rename(from,to);};
process.on('exit',code=>fs.writeFileSync(path.join(root,'fault-receipt.json'),JSON.stringify({exitCode:code,renameFaultInjected:injected,baseline:process.env.OYVYO_STAGING_BASELINE==='1',faultIsFixture:true},null,2)+'\n'));
const source=process.env.OYVYO_STAGING_BASELINE==='1'?fs.readFileSync(path.join(__dirname,'onnx-before.cjs'),'utf8'):fs.readFileSync(original,'utf8');const child=new Module(original,module);child.filename=original;child.paths=Module._nodeModulePaths(path.dirname(original));child._compile(source,original);
