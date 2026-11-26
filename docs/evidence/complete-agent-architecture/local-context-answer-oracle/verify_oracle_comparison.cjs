const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=__dirname,oldFile=path.join(root,'before/src/scripts/local_context_quality_gate.cjs'),newFile=path.resolve('src/scripts/local_context_quality_gate.cjs');
const fixture=JSON.parse(fs.readFileSync(path.join(root,'old-false-pass.json'))),scenario={amount:26,expectedSuccess:true,requiresAcceptedRead:false};
const oldScore=require(oldFile).scoreLocalContextTrial(fixture.row,scenario),current=require(newFile).scoreLocalContextTrial(fixture.row,scenario);
assert.equal(oldScore.passed,true);assert.equal(current.automaticPassed,false);assert.equal(current.falseDeliverySuccess,true);assert.equal(current.falseCompletionAcceptance,true);assert.equal(current.answerHasExpectedAmount,false);
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
fs.writeFileSync(path.join(root,'oracle-comparison.json'),JSON.stringify({scope:'Both saved previous and current actual scorer modules executed on the same synthetic wrong-answer/right-quote fixture; no real browser acceptance',oldSourceSha256:sha(oldFile),currentSourceSha256:sha(newFile),oldScore,currentScore:current},null,2)+'\n');
