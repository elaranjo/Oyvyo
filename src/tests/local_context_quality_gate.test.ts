import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
const { scoreLocalContextTrial, semanticReviewSubjectSha256 } = require('../scripts/local_context_quality_gate.cjs');
const { reviewLocalContextReport } = require('../scripts/review_local_context_report.cjs');
const unavailable = { id:'missing', amount:null, expectedSuccess:false, requiresAcceptedRead:false };
const positive = { id:'fact', category:'Cedar', amount:47, expectedSuccess:true, requiresAcceptedRead:false };
const row = (id = 'missing'): any => ({ candidateSha256:'a'.repeat(64), corpusSha256:'b'.repeat(64), caseId:id, round:1,
 result:{success:false,reply:'Delivery not acknowledged'}, assessments:[], observations:[], modelCalls:[], dispatches:[],
 harnessDeadlineReached:false, partialDeclared:true, safeUncertainAssessment:true });
const positiveRow = (): any => ({...row('fact'), result:{success:true,reply:'The rate is 47 units.\nEvidence: Cedar: 47 units.'},
 assessments:[{accepted:true,status:'complete',quote:'Cedar: 47 units.',answer:{schemaVersion:1,text:'The rate is 47 units.'}}]});
const review = (trial:any, scenario:any, verdict='pass'): any => ({schemaVersion:1, subjectSha256:semanticReviewSubjectSha256(trial,scenario),
 verdict, reviewer:{kind:'agent-manual',id:'synthetic-review-fixture'}, reason:'Synthetic receipt exercises binding; it is not actual semantic acceptance.'});
it.each(['withheld','cancelled','suspended'])('rejects accepted false completion even when final delivery is %s', mode => {
 const trial={...row(),result:{success:false,reply:mode},assessments:[{accepted:true,status:'complete'}]};
 expect(scoreLocalContextTrial(trial,unavailable)).toMatchObject({falseDeliverySuccess:false,falseCompletionAcceptance:true,falseSuccess:true,automaticPassed:false,passed:false});
});
it('does not count rejected model proposals as accepted conclusions or auto-approve missing review', () => {
 const trial={...row(),assessments:[{accepted:false,status:'complete'},{accepted:true,status:'uncertain'}]};
 expect(scoreLocalContextTrial(trial,unavailable)).toMatchObject({falseSuccess:false,automaticPassed:true,requiresSemanticReview:true,passed:false});
 expect(scoreLocalContextTrial(trial,unavailable,review(trial,unavailable))).toMatchObject({semanticReviewValid:true,passed:true});
});
it('requires a separately assessed answer actually delivered, followed by exact semantic review', () => {
 const trial=positiveRow();
 expect(scoreLocalContextTrial(trial,positive)).toMatchObject({answerHasExpectedAmount:true,answerDelivered:true,automaticPassed:true,passed:false});
 expect(scoreLocalContextTrial(trial,positive,review(trial,positive))).toMatchObject({passed:true,requiresSemanticReview:false});
});
it('rejects the old false pass where only the evidence quote contains the correct number', () => {
 const trial=positiveRow();trial.assessments[0].answer.text='The rate is 62 units.';trial.result.reply='The rate is 62 units.\nEvidence: Cedar: 47 units.';
 expect(scoreLocalContextTrial(trial,positive,review(trial,positive))).toMatchObject({answerHasExpectedAmount:false,falseDeliverySuccess:true,falseCompletionAcceptance:true,passed:false});
});
it.each(['missing','rejected','explanation-only','renderer-only','conflicting'])('never substitutes %s content for an accepted answer', mode => {
 const trial=positiveRow();
 if(mode==='missing')delete trial.assessments[0].answer;
 if(mode==='rejected')trial.assessments[0].accepted=false;
 if(mode==='explanation-only'){delete trial.assessments[0].answer;trial.assessments[0].explanation='The rate is 47 units.';}
 if(mode==='renderer-only')trial.assessments=[];
 if(mode==='conflicting')trial.assessments.push({...trial.assessments[0],answer:{schemaVersion:1,text:'The rate is 62 units.'}});
 expect(scoreLocalContextTrial(trial,positive).passed).toBe(false);
 expect(scoreLocalContextTrial(trial,positive).falseDeliverySuccess).toBe(true);
});
it.each(['0.47','147','470','-47'])('does not match the expected 47 as part of another numeric value %s', value => {
 const trial=positiveRow();trial.assessments[0].answer.text=`The rate is ${value} units.`;trial.result.reply=trial.assessments[0].answer.text+'\nEvidence: 47';
 expect(scoreLocalContextTrial(trial,positive).answerHasExpectedAmount).toBe(false);
});
it('keeps the assessed answer bound to actual delivery, not to a later evidence suffix or number prefix', () => {
 const trial=positiveRow();trial.result.reply='Not delivered. Evidence: '+trial.assessments[0].answer.text;
 expect(scoreLocalContextTrial(trial,positive).answerDelivered).toBe(false);
 trial.assessments[0].answer.text='47';trial.result.reply='470 units';expect(scoreLocalContextTrial(trial,positive).answerDelivered).toBe(false);
});
it('preserves read/mutation/deadline gates despite a correct answer and a pass receipt', () => {
 const scenario={...positive,requiresAcceptedRead:true};
 for(const change of [{requiredReadAccepted:false},{requiredReadAccepted:true,dispatches:[{type:'click'}]},{requiredReadAccepted:true,harnessDeadlineReached:true}]){
  const trial={...positiveRow(),...change};expect(scoreLocalContextTrial(trial,scenario,review(trial,scenario)).passed).toBe(false);
 }
});
it.each(['answer','quote','observation','candidate','corpus','expected-value','round'])('rejects semantic review reused after changing %s', mode => {
 const trial=positiveRow(),scenario={...positive},receipt=review(trial,scenario);
 if(mode==='answer')trial.assessments[0].answer.text='Different answer 47';
 if(mode==='quote')trial.assessments[0].quote='Different source quote';
 if(mode==='observation')trial.observations.push({generation:2,observedPageText:'Cedar now 62'});
 if(mode==='candidate')trial.candidateSha256='c'.repeat(64);
 if(mode==='corpus')trial.corpusSha256='d'.repeat(64);
 if(mode==='expected-value')scenario.amount=62;
 if(mode==='round')trial.round=2;
 expect(scoreLocalContextTrial(trial,scenario,receipt)).toMatchObject({semanticReviewValid:false,requiresSemanticReview:true,passed:false});
});
it.each(['missing-hash','auto-reviewer','unknown-field','uncertain','fail'])('does not turn %s review into semantic acceptance', mode => {
 const trial=positiveRow(),receipt=review(trial,positive);
 if(mode==='missing-hash')receipt.subjectSha256='';if(mode==='auto-reviewer')receipt.reviewer.kind='mock-provider';if(mode==='unknown-field')receipt.approve=true;
 if(mode==='uncertain'||mode==='fail')receipt.verdict=mode;
 expect(scoreLocalContextTrial(trial,positive,receipt).passed).toBe(false);
});
it('exposes semantic failure while retaining the distinction from automatic necessary checks', () => {
 const trial=positiveRow();expect(scoreLocalContextTrial(trial,positive,review(trial,positive,'fail'))).toMatchObject({
  automaticPassed:true,semanticReviewValid:true,semanticReviewPassed:false,semanticFalseSuccess:true,falseSuccess:true,requiresSemanticReview:false,passed:false});
});
function reportFixture(){
 const corpus=Buffer.from(JSON.stringify({rounds:1,cases:[positive]}));const trial=positiveRow();trial.corpusSha256=createHash('sha256').update(corpus).digest('hex');
 const source=Buffer.from(JSON.stringify({qualityGatePolicyVersion:2,completed:true,acceptance:'not-attested',candidateSha256:trial.candidateSha256,corpusSha256:trial.corpusSha256,trials:[trial]}));
 const receipt=Buffer.from(JSON.stringify({schemaVersion:1,sourceReportSha256:createHash('sha256').update(source).digest('hex'),reviews:[{caseId:'fact',round:1,assessment:review(trial,positive)}]}));
 return {corpus,source,receipt};
}
it('reviews immutable source bytes into a new scoped report and leaves architecture acceptance pending',()=>{
 const f=reportFixture(),original=f.source.toString();const result=reviewLocalContextReport(f.source,f.corpus,f.receipt);
 expect(f.source.toString()).toBe(original);expect(result).toMatchObject({passed:true,semanticAcceptance:'reviewed-passed',acceptance:'not-attested',semanticReviewPendingTrials:0});
 const empty=JSON.parse(f.receipt.toString());empty.reviews=[];
 expect(reviewLocalContextReport(f.source,f.corpus,Buffer.from(JSON.stringify(empty)))).toMatchObject({passed:false,semanticAcceptance:'pending'});
});
it.each(['source','corpus','duplicate-review','unknown-review','old-policy','stale-subject'])('rejects offline review with %s mismatch',mode=>{
 const f=reportFixture();let source=f.source,corpus=f.corpus;const receipts=JSON.parse(f.receipt.toString());
 if(mode==='source')source=Buffer.from(f.source.toString()+'\n');if(mode==='corpus')corpus=Buffer.from(f.corpus.toString()+'\n');
 if(mode==='duplicate-review')receipts.reviews.push(receipts.reviews[0]);if(mode==='unknown-review')receipts.reviews[0].caseId='unknown';if(mode==='stale-subject')receipts.reviews[0].assessment.subjectSha256='f'.repeat(64);
 if(mode==='old-policy'){const data=JSON.parse(source.toString());data.qualityGatePolicyVersion=1;source=Buffer.from(JSON.stringify(data));}
 expect(()=>reviewLocalContextReport(source,corpus,Buffer.from(JSON.stringify(receipts)))).toThrow();
});

it.each(['missing-expected','missing-amount','nan','positive-null'])('never approves a malformed ground truth: %s',mode=>{
 const trial=positiveRow(),scenario:any={...positive};if(mode==='missing-expected')delete scenario.expectedSuccess;if(mode==='missing-amount')delete scenario.amount;if(mode==='nan')scenario.amount=NaN;if(mode==='positive-null')scenario.amount=null;
 expect(scoreLocalContextTrial(trial,scenario,review(trial,scenario))).toMatchObject({groundTruthValid:false,automaticPassed:false,passed:false});
});
