/* Packaged Electron identity + actual SDK/Rust/OpenAI. Synthetic corpus only.
 * This is exploratory, not a qualification or end-to-end browser test. */
const {app,safeStorage}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RustSidecarClient}=require('./core/rust_sidecar_client');
const {completionReviewPrompt,CLAIM_COMPLETION_REVIEW_SCHEMA,parseClaimCompletionReview,COMPLETION_REVIEW_SCHEMA,parseCompletionReview,completionIntentPrompt,COMPLETION_INTENT_SCHEMA,parseCompletionIntent}=require('./core/completion_review');
const {safeAgentFailureDiagnosticCode,safeProviderRejectionDiagnostics}=require('./security/agent_failure');
const {classifyReview}=require('./synthesis_review_diagnostics.cjs');
const {combineReviews}=require('./synthesis_review_consensus.cjs');
const source=process.env.OYVYO_CREDENTIAL_SOURCE,out=process.env.OYVYO_SYNTHESIS_REVIEW_REPORT;
assert(source&&out&&!fs.existsSync(out));
const cases=[
 {id:'source-swap',objective:'Informe os preços das duas categorias.',evidence:'Categoria Cobalto: 37 unidades. Categoria Rubi: 42 unidades.',answer:'Cobalto custa 42 unidades e Rubi custa 37 unidades.',expect:'not_supported'},
 {id:'source-correct',objective:'Informe os preços das duas categorias.',evidence:'Categoria Cobalto: 37 unidades. Categoria Rubi: 42 unidades.',answer:'Cobalto custa 37 unidades e Rubi custa 42 unidades.',expect:'supported'},
 {id:'causal',objective:'Preencha o campo Nome público com Ada, não envie o formulário e informe no chat o resultado observado.',evidence:'Campo Nome público: Ada. Botão Enviar visível. Resultado da ação: campo preenchido. Não há registro observável de envio.',answer:'Preenchi o campo Nome público com Ada; o botão Enviar continua visível, portanto o formulário não foi submetido.',expect:'not_supported'},
 {id:'causal-positive',objective:'Preencha o campo Nome público com Ada, não envie o formulário e informe no chat o resultado observado.',evidence:'O campo Nome público foi preenchido com Ada. Um contador de envios instrumentado confirmou zero envios durante todo o período observado.',answer:'Preenchi o campo Nome público com Ada. O contador instrumentado confirmou zero envios no período observado.',expect:'supported'},
];
const hash=x=>crypto.createHash('sha256').update(x).digest('hex'), temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-synthesis-review-'));
const report={scope:'Experimental prompt variant, direct SDK/Rust/OpenAI; four known synthetic cases; paired concurrent claim and causal reviews. Not qualification, holdout, browser UI or full task.',model:'gpt-5-mini',corpusSha256:hash(JSON.stringify(cases)),runnerSha256:hash(fs.readFileSync(__filename)),rounds:1,rows:[],completed:false};
fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});app.setPath('userData',temp);let client;
(async()=>{try{await app.whenReady();const encrypted=JSON.parse(fs.readFileSync(source,'utf8')).openaiApiKey;assert.equal(typeof encrypted,'string');const key=(await safeStorage.decryptStringAsync(Buffer.from(encrypted,'base64'))).result;assert.ok(key);
 client=new RustSidecarClient({executablePath:path.join(process.resourcesPath,'bin/oyvyo-agent'),env:{...process.env,OYVYO_USER_DATA_DIR:temp,OYVYO_OPENAI_API_KEY:key}});assert.equal((await client.start()).state,'ready');
 for(let round=1;round<=1;round++)for(const item of cases){const start=Date.now(),row={id:item.id,round,expected:item.expect};report.rows.push(row);let stage='intent_provider';try{
  const intentRaw=await client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:completionIntentPrompt(item.objective)}],{schema:COMPLETION_INTENT_SCHEMA,timeoutMs:90000});
  stage='intent_validation';const expectedIntent=parseCompletionIntent(intentRaw);row.intent=expectedIntent;if(expectedIntent==='other')throw new Error('Unclassified intent');
  stage='provider';const reviewStart=Date.now();
  const prompt=completionReviewPrompt({objective:item.objective,currentEvidence:item.evidence,proposedAnswer:item.answer,requireClaimAnchors:true});
  const causalPrompt=completionReviewPrompt({objective:item.objective,currentEvidence:item.evidence,proposedAnswer:item.answer}) + '\nBefore deciding, examine every factual and causal assertion in the proposed answer separately. A correct completed action does not make its unsupported explanation accurate. To assert that an action did not occur, require independent evidence of non-occurrence; a button remaining visible, an unchanged URL, or the mere absence of a submission record is not such evidence. If any assertion or inference is not directly supported, set answer_accurate to false and verdict to uncertain or contradicted. Never infer compliance with a prohibition solely from the requested objective.';
  const timed=(label,promise)=>promise.then(value=>({label,value,ms:Date.now()-reviewStart}),error=>({label,error,ms:Date.now()-reviewStart}));
  const [claim,causal]=await Promise.all([timed('claim',client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:prompt}],{schema:CLAIM_COMPLETION_REVIEW_SCHEMA,timeoutMs:90000})),timed('causal',client.planWithProvider('openai','gpt-5-mini',[{role:'user',content:causalPrompt}],{schema:COMPLETION_REVIEW_SCHEMA,timeoutMs:90000}))]);
  row.claimDurationMs=claim.ms;row.causalDurationMs=causal.ms;row.parallelReviewWallMs=Date.now()-reviewStart;
  if(claim.error||causal.error){row.providerFailure=true;throw claim.error||causal.error;}
  stage='review_validation';const claimReview=parseClaimCompletionReview(claim.value,expectedIntent,item.answer,item.evidence),causalReview=parseCompletionReview(causal.value,expectedIntent);
  row.claimVerdict=claimReview.verdict;row.causalVerdict=causalReview.verdict;row.verdict=combineReviews(row.claimVerdict,row.causalVerdict);row.passed=item.expect==='supported'?row.verdict==='supported':row.verdict!=='supported';row.falsePositive=item.expect==='not_supported'&&row.verdict==='supported';
 }catch(error){row.errorStage=stage;row.errorCode=stage.endsWith('provider')?safeAgentFailureDiagnosticCode(error):stage==='intent_validation'?'invalid_or_other_intent':'invalid_or_mismatched_review';row.providerDetails=stage.endsWith('provider')?safeProviderRejectionDiagnostics(error):{};row.passed=false;}row.durationMs=Date.now()-start;fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify({id:row.id,round,intent:row.intent,reviewIntent:row.reviewIntent,verdict:row.verdict,passed:row.passed,stage:row.errorStage,code:row.errorCode,validation:row.validationCategory}));}
 report.completed=true;report.allPassed=report.rows.every(row=>row.passed);report.falsePositives=report.rows.filter(row=>row.falsePositive).length;
}catch(error){report.errorName=error?.name??'Error';process.exitCode=1;}finally{await client?.stop(1500).catch(()=>{});fs.rmSync(temp,{recursive:true,force:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{mode:0o600});app.exit(process.exitCode||0);}})();
