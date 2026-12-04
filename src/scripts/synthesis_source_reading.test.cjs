const {test}=require('node:test'),assert=require('node:assert/strict'),{sourceReadingPrompt,parseSourceReading}=require('./synthesis_source_reading.cjs');
test('reader sees no proposed answer and enforces exact bounded source anchors',()=>{
 const prompt=sourceReadingPrompt('Summarize','Observed value 17.');assert.ok(!prompt.includes('PRIVATE_ANSWER_MARKER'));
 const valid={facts:[{fact:'Value is 17.',quote:'value 17'}],limitations:['History unavailable']};
 assert.deepEqual(parseSourceReading(JSON.stringify(valid),'Observed value 17.'),valid);
 for(const value of [{...valid,facts:[{...valid.facts[0],quote:'value 71'}]},{...valid,facts:[]},{...valid,facts:[{...valid.facts[0],secret:'x'}]},{...valid,limitations:['']},{...valid,extra:'x'}])assert.throws(()=>parseSourceReading(JSON.stringify(value),'Observed value 17.'));
});
