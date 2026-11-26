/* Packaged sidecar -> local Ollama -> cloud model, synthetic text only. */
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const binary = process.argv[2]; if (!binary) throw new Error('Expected packaged sidecar path');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-external-provider-'));
const client = new RustSidecarClient({executablePath:path.resolve(binary),env:{...process.env,OYVYO_USER_DATA_DIR:profile}});
(async()=>{let code=0; try {
  const status=await client.start(); assert.equal(status.state,'ready');
  assert.ok(status.capabilities.includes('providers.external-only-planning.v1'));
  for(const capability of ['models.qwen-chat','models.showui-vision','laya.permanent-decision']) assert.ok(!status.capabilities.includes(capability));
  const models=await client.listProviderModels('ollama','http://127.0.0.1:11434');
  assert.ok(models.includes('deepseek-v4.1-flash:cloud'));
  const response=await client.planWithProvider('ollama','deepseek-v4.1-flash:cloud',
    [{role:'user',content:'Responda apenas a palavra OK.'}],{endpoint:'http://127.0.0.1:11434',timeoutMs:60000});
  assert.match(response.trim(),/^OK[.!]?$/i);
  console.log(JSON.stringify({passed:true,packagedSidecar:true,provider:'ollama',model:'deepseek-v4.1-flash:cloud',processing:'remote',syntheticTextOnly:true,realAgentTask:false,realModelQualityAttested:false}));
} catch(error) {code=1;console.error(error.stack||String(error));}
finally {await client.stop(5000).catch(()=>{});fs.rmSync(profile,{recursive:true,force:true});process.exitCode=code;}})();
