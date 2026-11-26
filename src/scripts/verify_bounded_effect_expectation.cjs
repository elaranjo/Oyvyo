// Actual SDK/Rust with a loopback fixture planner. No browser/model/semantic-quality proof.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const binary=path.resolve(process.env.OYVYO_SIDECAR_PATH||'target/release/oyvyo-agent');
const out=path.resolve(process.env.OYVYO_EXPECTATION_REPORT_DIR);fs.mkdirSync(out,{recursive:true});assert(!fs.existsSync(path.join(out,'results.json')));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report={passed:false,acceptance:'not-attested',actualSdkRust:true,syntheticPlanner:true,modelInference:false,browserDispatches:0,cases:[],frozenSha256:Object.fromEntries([__filename,binary,'dist/core/rust_sidecar_client.js'].map(p=>[path.relative(process.cwd(),p),sha(p)]))};
fs.writeFileSync(path.join(out,'frozen-before-run.json'),JSON.stringify(report,null,2)+'\n');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-effect-bound-'));let client,server,thought,calls=0;
const prefix='Requested results become visible ';const exact=prefix+'🦜'.repeat(160-Array.from(prefix).length);
const rows=[['truncated-only-effect','click field input button '.repeat(8)+'Requested results become visible',false],['redacted-only-effect','user@public.test receipt@public.test',false],['expanded-redaction','a@b '.repeat(25)+'Results become visible',false],['duplicated-evidence-term','result result',false],['limit-exceeded',exact+'🦜',false],['public','Requested public results become visible',true],['redacted-public','Public receipt user@public.test is available',true],['unicode-limit',exact,true]];
(async()=>{try{
 server=http.createServer(async(req,res)=>{for await(const chunk of req)void chunk;calls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify({action_type:'click',target_id:7,x:null,y:null,value:null,thought,effect_dependency:'independent'})},done:true}));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:root,OYVYO_MODELS_DIR:path.join(root,'absent-models')}});assert.equal((await client.start()).state,'ready');const native=client.child;
 for(const [mode,value,allowed] of rows){thought=value;const id='expectation-'+mode;const scope={profileId:'public-profile',tabId:'public-tab'};
  await client.startTask(id,'Display the requested public results',false,scope.profileId,scope.tabId,'direct_local_action',8,[{host:'public.test',decision:'allow',reason:'Public fixture source'}]);
  await client.observeTask(id,{...scope,generation:1,url:'https://public.test',title:'Public results',pageText:'The requested public results are not yet visible',fields:[],nodes:[{targetId:7,nodeId:'public-button',role:'button',name:'Public results',isActionable:true,boundingBox:{x:20,y:20,width:100,height:30,centerX:70,centerY:35}}]});
  const previous=calls;const response=await client.request('agent_next_action',{task_id:id,action_planner:{provider:'ollama',endpoint:'http://127.0.0.1:'+server.address().port,model:'fixture'}},30000);
  const state=await client.getTaskState(id);const admitted=response.type==='agent_action';const expected=response.payload?.expected_outcome,actionThought=response.payload?.action?.thought;
  const normalized=value.split(/\s+/u).filter(Boolean).map(token=>token.includes('@')?'[redacted]':token).join(' ');
  const passed=allowed?admitted&&expected===normalized&&actionThought===expected:!admitted&&calls-previous>0&&calls-previous<=6&&state.step_count===0;
  report.cases.push({mode,passed,allowed,admitted,responseType:response.type,state:state.status,stepCount:state.step_count,providerCalls:calls-previous,inputScalars:Array.from(value).length,expectedScalars:typeof expected==='string'?Array.from(expected).length:null,actionAndExpectedIdentical:admitted?actionThought===expected:null});
  assert.notEqual(state.status,'Completed');await client.cancelTask(id,'Fixture complete without browser dispatch');
 }
 await client.stop(5000);report.normalShutdown=native.exitCode===0&&!native.killed;report.passed=report.cases.every(c=>c.passed)&&report.normalShutdown;
}catch(e){report.error=String(e.stack||e);}finally{
 await client?.stop(5000);if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 fs.rmSync(root,{recursive:true,force:true});report.temporaryDataRemoved=!fs.existsSync(root);
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));if(!report.passed)process.exitCode=1;
}})();
