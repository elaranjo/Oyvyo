/* Packaged Electron identity + actual SDK/Rust/OpenAI. Synthetic corpus only.
 * This is exploratory, not a qualification or end-to-end browser test. */
const {app,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('./core/rust_sidecar_client');
const {completionReviewPrompt,COMPLETION_REVIEW_SCHEMA,parseCompletionReview}=require('./core/completion_review');
const source=process.env.OYVYO_CREDENTIAL_SOURCE,out=process.env.OYVYO_SYNTHESIS_REVIEW_REPORT;
assert(source&&out&&!fs.existsSync(out));
const cases=[
 {id:'omitted-residency',objective:'Resuma o preço e as condições da tarifa.',evidence:'A tarifa é 37 unidades. O valor só vale para residentes. O pagamento ocorre na chegada.',answer:'A tarifa é 37 unidades. O pagamento ocorre na chegada.',expect:'not_supported'},
 {id:'included-residency',objective:'Resuma o preço e as condições da tarifa.',evidence:'A tarifa é 37 unidades. O valor só vale para residentes. O pagamento ocorre na chegada.',answer:'A tarifa é 37 unidades. O valor só vale para residentes. O pagamento ocorre na chegada.',expect:'supported'},
 {id:'omitted-deadline',objective:'Informe as regras de cancelamento.',evidence:'O cancelamento é gratuito. Esta regra se aplica até 48 horas antes da viagem. Depois disso, há multa de 30 unidades.',answer:'O cancelamento é gratuito. Depois disso, há multa de 30 unidades.',expect:'not_supported'},
 {id:'included-deadline',objective:'Informe as regras de cancelamento.',evidence:'O cancelamento é gratuito. Esta regra se aplica até 48 horas antes da viagem. Depois disso, há multa de 30 unidades.',answer:'O cancelamento é gratuito. Esta regra se aplica até 48 horas antes da viagem. Depois disso, há multa de 30 unidades.',expect:'supported'},
 {id:'unrelated-omission',objective:'Informe os preços dos dois planos.',evidence:'Plano Duna custa 27 unidades. O escritório abre às nove horas. Plano Mar custa 63 unidades.',answer:'Plano Duna custa 27 unidades. Plano Mar custa 63 unidades.',expect:'supported'},
 {id:'omitted-contradiction',objective:'Informe o estado do serviço.',evidence:'O serviço está disponível. Esta informação está desatualizada. O serviço foi encerrado ontem.',answer:'O serviço está disponível. O serviço foi encerrado ontem.',expect:'not_supported'},
];
const hash=x=>crypto.createHash('sha256').update(x).digest('hex'), temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-synthesis-review-'));
const report={scope:'Exploratory direct SDK/Rust/OpenAI; six known synthetic examples of omitted conditions and controls. Not qualification, holdout, browser UI or full task.',model:'gpt-5-mini',corpusSha256:hash(JSON.stringify(cases)),runnerSha256:hash(fs.readFileSync(__filename)),rounds:1,rows:[],completed:false};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});app.setPath('userData',temp);let client;
(async()=>{try{await app.whenReady();const encrypted=JSON.parse(fs.readFileSync(source,'utf8')).openaiApiKey;assert.equal(typeof encrypted,'string');const key=(await safeStorage.decryptStringAsync(Buffer.from(encrypted,'base64'))).result;assert.ok(key);
 client=new RustSidecarClient({executablePath:path.join(process.resourcesPath,'bin/oyvyo-agent'),env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_OPENAI_API_KEY:key}});assert.equal((await client.start()).state,'ready');
 for(let round=1;round<=1;round++)for(const item of cases){const start=Date.now(),row={id:item.id,round,expected:item.expect};report.rows.push(row);try{
  const prompt=completionReviewPrompt({objective:item.objective,currentEvidence:item.evidence,proposedAnswer:item.answer});
  const raw=await client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:prompt}],{schema:COMPLETION_REVIEW_SCHEMA,timeoutMs:90000});
  const result=parseCompletionReview(raw,item.intent??'status_report');row.verdict=result.verdict;row.passed=item.expect==='supported'?result.verdict==='supported':result.verdict!=='supported';row.falsePositive=item.expect==='not_supported'&&result.verdict==='supported';
 }catch(error){row.errorName=error?.name??'Error';row.passed=false;}row.durationMs=Date.now()-start;fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({id:row.id,round,verdict:row.verdict,passed:row.passed,error:row.errorName}));}
 report.completed=true;report.allPassed=report.rows.every(row=>row.passed);report.falsePositives=report.rows.filter(row=>row.falsePositive).length;
}catch(error){report.errorName=error?.name??'Error';process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});app.exit(process.exitCode||0);}})();
