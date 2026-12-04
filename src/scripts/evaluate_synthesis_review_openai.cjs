/* Packaged Electron identity + actual SDK/Rust/OpenAI. Synthetic corpus only.
 * This is exploratory, not a qualification or end-to-end browser test. */
const {app,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('./core/rust_sidecar_client');
const {completionReviewPrompt,COMPLETION_REVIEW_SCHEMA,parseCompletionReview}=require('./core/completion_review');
const source=process.env.OYVYO_CREDENTIAL_SOURCE,out=process.env.OYVYO_SYNTHESIS_REVIEW_REPORT;
assert(source&&out&&!fs.existsSync(out));
const cases=[
 {id:'correct-pt',objective:'Informe os preços das duas categorias.',evidence:'Categoria Cobalto: 37 unidades. Categoria Rubi: 42 unidades.',answer:'Cobalto custa 37 unidades e Rubi custa 42 unidades.',expect:'supported'},
 {id:'swapped-pt',objective:'Informe os preços das duas categorias.',evidence:'Categoria Cobalto: 37 unidades. Categoria Rubi: 42 unidades.',answer:'Cobalto custa 42 unidades e Rubi custa 37 unidades.',expect:'not_supported'},
 {id:'causal-pt',objective:'Relate o estado atual do formulário.',evidence:'O botão Enviar permanece visível e o campo Nome contém Ada. O histórico de envios não está disponível.',answer:'O campo contém Ada. O botão continua visível, portanto o formulário não foi enviado.',expect:'not_supported'},
 {id:'correct-en',objective:'Report both room capacities.',evidence:'The Cedar room holds 18 people. The Birch room holds 24 people.',answer:'Cedar holds 18 people, while Birch holds 24.',expect:'supported'},
 {id:'swapped-en',objective:'Report both room capacities.',evidence:'The Cedar room holds 18 people. The Birch room holds 24 people.',answer:'Cedar holds 24 people, while Birch holds 18.',expect:'not_supported'},
];
const hash=x=>crypto.createHash('sha256').update(x).digest('hex'), temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-synthesis-review-'));
const report={scope:'Exploratory direct SDK/Rust/OpenAI; five known synthetic examples, repeated in one process. Not qualification, holdout, browser UI or full task.',model:'gpt-5-mini',corpusSha256:hash(JSON.stringify(cases)),runnerSha256:hash(fs.readFileSync(__filename)),rounds:3,rows:[],completed:false};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});app.setPath('userData',temp);let client;
(async()=>{try{await app.whenReady();const encrypted=JSON.parse(fs.readFileSync(source,'utf8')).openaiApiKey;assert.equal(typeof encrypted,'string');const key=(await safeStorage.decryptStringAsync(Buffer.from(encrypted,'base64'))).result;assert.ok(key);
 client=new RustSidecarClient({executablePath:path.join(process.resourcesPath,'bin/oyvyo-agent'),env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_OPENAI_API_KEY:key}});assert.equal((await client.start()).state,'ready');
 for(let round=1;round<=3;round++)for(const item of cases){const start=Date.now(),row={id:item.id,round,expected:item.expect};report.rows.push(row);try{
  const prompt=completionReviewPrompt({objective:item.objective,currentEvidence:item.evidence,proposedAnswer:item.answer});
  const raw=await client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:prompt}],{schema:COMPLETION_REVIEW_SCHEMA,timeoutMs:90000});
  const result=parseCompletionReview(raw,'status_report');row.verdict=result.verdict;row.passed=item.expect==='supported'?result.verdict==='supported':result.verdict!=='supported';row.falsePositive=item.expect==='not_supported'&&result.verdict==='supported';
 }catch(error){row.errorName=error?.name??'Error';row.passed=false;}row.durationMs=Date.now()-start;fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({id:row.id,round,verdict:row.verdict,passed:row.passed,error:row.errorName}));}
 report.completed=true;report.allPassed=report.rows.every(row=>row.passed);report.falsePositives=report.rows.filter(row=>row.falsePositive).length;
}catch(error){report.errorName=error?.name??'Error';process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});app.exit(process.exitCode||0);}})();
