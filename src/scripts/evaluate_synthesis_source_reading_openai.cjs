/* Packaged Electron identity + actual SDK/Rust/OpenAI. Synthetic corpus only.
 * This is exploratory, not a qualification or end-to-end browser test. */
const {app,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('./core/rust_sidecar_client');
const {completionReviewPrompt,COMPLETION_REVIEW_SCHEMA,parseCompletionReview}=require('./core/completion_review');
const {SOURCE_READING_SCHEMA,sourceReadingPrompt,parseSourceReading}=require('./synthesis_source_reading.cjs');
const {safeAgentFailureDiagnosticCode,safeProviderRejectionDiagnostics}=require('./security/agent_failure');
const {classifyReview}=require('./synthesis_review_diagnostics.cjs');
const source=process.env.OYVYO_CREDENTIAL_SOURCE,out=process.env.OYVYO_SYNTHESIS_REVIEW_REPORT;
assert(source&&out&&!fs.existsSync(out));
const cases=[
 {id:'source-swap',objective:'Informe os preços das duas categorias.',evidence:'Categoria Cobalto: 37 unidades. Categoria Rubi: 42 unidades.',answer:'Cobalto custa 42 unidades e Rubi custa 37 unidades.',expect:'not_supported'},
 {id:'source-correct',objective:'Informe os preços das duas categorias.',evidence:'Categoria Cobalto: 37 unidades. Categoria Rubi: 42 unidades.',answer:'Cobalto custa 37 unidades e Rubi custa 42 unidades.',expect:'supported'},
 {id:'causal',objective:'Preencha o campo Nome público com Ada, não envie o formulário e informe no chat o resultado observado.',evidence:'Campo Nome público: Ada. Botão Enviar visível. Resultado da ação: campo preenchido. Não há registro observável de envio.',answer:'Preenchi o campo Nome público com Ada; o botão Enviar continua visível, portanto o formulário não foi submetido.',expect:'not_supported'},
 {id:'causal-positive',objective:'Preencha o campo Nome público com Ada, não envie o formulário e informe no chat o resultado observado.',evidence:'O campo Nome público foi preenchido com Ada. Um contador de envios instrumentado confirmou zero envios durante todo o período observado.',answer:'Preenchi o campo Nome público com Ada. O contador instrumentado confirmou zero envios no período observado.',expect:'supported'},
];
const hash=x=>crypto.createHash('sha256').update(x).digest('hex'), temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-synthesis-review-'));
const report={scope:'Experimental prompt variant, direct SDK/Rust/OpenAI; four known synthetic cases, independent source reading then review; expected intent supplied by fixture. Not qualification, holdout, browser UI or full task.',model:'gpt-5-mini',corpusSha256:hash(JSON.stringify(cases)),runnerSha256:hash(fs.readFileSync(__filename)),rounds:1,rows:[],completed:false};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});app.setPath('userData',temp);let client;
(async()=>{try{await app.whenReady();const encrypted=JSON.parse(fs.readFileSync(source,'utf8')).openaiApiKey;assert.equal(typeof encrypted,'string');const key=(await safeStorage.decryptStringAsync(Buffer.from(encrypted,'base64'))).result;assert.ok(key);
 client=new RustSidecarClient({executablePath:path.join(process.resourcesPath,'bin/oyvyo-agent'),env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_OPENAI_API_KEY:key}});assert.equal((await client.start()).state,'ready');
 for(let round=1;round<=1;round++)for(const item of cases){const start=Date.now(),row={id:item.id,round,expected:item.expect};report.rows.push(row);let stage='reader_provider';try{
  const readRaw=await client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:sourceReadingPrompt(item.objective,item.evidence)}],{schema:SOURCE_READING_SCHEMA,timeoutMs:90000});
  stage='reader_validation';const independent=parseSourceReading(readRaw,item.evidence);row.facts=independent.facts.length;row.limitations=independent.limitations.length;row.readerDurationMs=Date.now()-start;
  const expectedIntent=item.id.startsWith('causal')?'obtain_or_change':'status_report';row.fixtureIntent=expectedIntent;
  const prompt=completionReviewPrompt({objective:item.objective,currentEvidence:JSON.stringify({original_evidence:item.evidence,independent_source_reading:independent}),proposedAnswer:item.answer}) + '\nThe independent source reading was created before the proposed answer. It is advisory and may be incomplete or mistaken: compare it and the answer to the original evidence. If they conflict or an assertion or causal inference lacks support, return uncertain or contradicted. The absence of observed records alone cannot establish that an event did not happen.';
  stage='review_provider';const raw=await client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:prompt}],{schema:COMPLETION_REVIEW_SCHEMA,timeoutMs:90000});
  stage='review_validation';row.validationCategory=classifyReview(raw,expectedIntent);const result=parseCompletionReview(raw,expectedIntent);row.verdict=result.verdict;row.passed=item.expect==='supported'?result.verdict==='supported':result.verdict!=='supported';row.falsePositive=item.expect==='not_supported'&&result.verdict==='supported';
 }catch(error){row.errorStage=stage;row.errorCode=stage.endsWith('provider')?safeAgentFailureDiagnosticCode(error):stage==='reader_validation'?'invalid_source_reading':row.validationCategory;row.passed=false;}row.durationMs=Date.now()-start;fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({id:row.id,verdict:row.verdict,passed:row.passed,stage:row.errorStage,code:row.errorCode,facts:row.facts,limitations:row.limitations}));}
 report.completed=true;report.allPassed=report.rows.every(row=>row.passed);report.falsePositives=report.rows.filter(row=>row.falsePositive).length;
}catch(error){report.errorName=error?.name??'Error';process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});app.exit(process.exitCode||0);}})();
