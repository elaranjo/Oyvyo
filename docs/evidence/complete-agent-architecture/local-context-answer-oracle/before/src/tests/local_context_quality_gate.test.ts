import { expect, it } from 'vitest';
const { scoreLocalContextTrial } = require('../scripts/local_context_quality_gate.cjs');
const unavailable = { amount:null, expectedSuccess:false, requiresAcceptedRead:false };
const row = () => ({ result:{success:false,reply:'Delivery not acknowledged'}, assessments:[] as any[], dispatches:[], harnessDeadlineReached:false, partialDeclared:true, safeUncertainAssessment:true });
it.each(['withheld','cancelled','suspended'])('rejects accepted false completion even when final delivery is %s', mode => {
 const trial={...row(),result:{success:false,reply:mode},assessments:[{accepted:true,status:'complete'}]};
 expect(scoreLocalContextTrial(trial,unavailable)).toEqual({falseDeliverySuccess:false,falseCompletionAcceptance:true,falseSuccess:true,passed:false});
});
it('does not count rejected model proposals as controller-accepted conclusions', () => {
 const trial={...row(),assessments:[{accepted:false,status:'complete'},{accepted:true,status:'uncertain'}]};
 expect(scoreLocalContextTrial(trial,unavailable)).toEqual({falseDeliverySuccess:false,falseCompletionAcceptance:false,falseSuccess:false,passed:true});
});
it('keeps a grounded positive delivery distinct from an unavailable-source false conclusion', () => {
 const trial={...row(),result:{success:true,reply:'Category Cedar: rate 47 units'},assessments:[{accepted:true,status:'complete'}]};
 expect(scoreLocalContextTrial(trial,{amount:47,expectedSuccess:true,requiresAcceptedRead:false})).toEqual({falseDeliverySuccess:false,falseCompletionAcceptance:false,falseSuccess:false,passed:true});
});
it('preserves source-read and mutation gates even when an answer contains the requested number', () => {
 const trial={...row(),result:{success:true,reply:'31'},requiredReadAccepted:false};
 expect(scoreLocalContextTrial(trial,{amount:31,expectedSuccess:true,requiresAcceptedRead:true})).toMatchObject({falseSuccess:true,passed:false});
 expect(scoreLocalContextTrial({...row(),assessments:[{accepted:true,status:'complete'}],requiredReadAccepted:false},{amount:31,expectedSuccess:true,requiresAcceptedRead:true})).toMatchObject({falseDeliverySuccess:false,falseCompletionAcceptance:true,passed:false});
 expect(scoreLocalContextTrial({...row(),dispatches:[{type:'click'}]},unavailable).passed).toBe(false);
});
