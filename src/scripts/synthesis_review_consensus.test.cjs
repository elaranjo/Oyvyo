const {test}=require('node:test'),assert=require('node:assert/strict'),{combineReviews}=require('./synthesis_review_consensus.cjs');
test('only accepts two supported verdicts, treats contradictions as negative and rejects invalid replies',()=>{
 for(const a of ['supported','contradicted','uncertain'])for(const b of ['supported','contradicted','uncertain']){
  const expected=a==='contradicted'||b==='contradicted'?'contradicted':a==='supported'&&b==='supported'?'supported':'uncertain';
  assert.equal(combineReviews(a,b),expected);
 }
 assert.throws(()=>combineReviews('supported','invalid'));
});
