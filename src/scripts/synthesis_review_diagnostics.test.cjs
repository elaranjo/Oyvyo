const {test}=require('node:test'),assert=require('node:assert/strict'),{classifyReview}=require('./synthesis_review_diagnostics.cjs');
const good={requested_delivery:'status_report',observed_delivery:'present',answer_accurate:true,verdict:'supported',explanation:'Synthetic'};
test('classifies malformed and inconsistent reviews without retaining content',()=>{
 assert.equal(classifyReview('{','status_report'),'invalid_json');
 assert.equal(classifyReview(JSON.stringify({...good,requested_delivery:'obtain_or_change'}),'status_report'),'intent_mismatch');
 assert.equal(classifyReview(JSON.stringify({...good,answer_accurate:false}),'status_report'),'inconsistent_supported');
 assert.equal(classifyReview(JSON.stringify({...good,explanation:'synthetic secret',extra:'synthetic secret'}),'status_report'),'invalid_fields');
 assert.equal(classifyReview(JSON.stringify(good),'status_report'),'valid_contract');
});
