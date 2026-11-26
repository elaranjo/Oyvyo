import { expect, it } from 'vitest';
import { completionAnswerWire, parseCompletionAnswer } from '../core/completion_answer';
const caps=['agent.completion-answer.v1'];
it('copies the bounded versioned user answer without confusing it with assessor reasoning',()=>{
 const answer={schemaVersion:1 as const,text:'A tarifa é 37 unidades. 🧭'};
 const wire=completionAnswerWire(answer,true,caps);answer.text='changed';expect(wire).toEqual({answer:{schema_version:1,text:'A tarifa é 37 unidades. 🧭'}});
});
it('keeps the absent legacy field absent and requires negotiation for an actual answer',()=>{
 expect(completionAnswerWire(undefined,true,[])).toEqual({});
 expect(()=>completionAnswerWire({schemaVersion:1,text:'Public answer'},true,[])).toThrow('does not provide');
});
it.each([null,{},[],{schemaVersion:2,text:'Public'},{schemaVersion:1,text:''},{schemaVersion:1,text:' \n'},{schemaVersion:1,text:'A\0B'},{schemaVersion:1,text:'\uD800'},{schemaVersion:1,text:'\uDC00'},{schemaVersion:1,text:'🧭'.repeat(4001)},{schemaVersion:1,text:'Public',permission:'allow'}])('rejects malformed or oversized answer %#',answer=>{
 expect(()=>completionAnswerWire(answer as never,true,caps)).toThrow('Invalid completion answer');
});
it('counts Unicode characters rather than UTF-16 halves and refuses delivery while incomplete',()=>{
 expect(completionAnswerWire({schemaVersion:1,text:'🧭'.repeat(4000)},true,caps).answer!.text).toHaveLength(8000);
 expect(()=>completionAnswerWire({schemaVersion:1,text:'Public'},false,caps)).toThrow('Invalid completion answer');
});

it('parses a separate model answer and requires null for an incomplete assessment',()=>{
 expect(parseCompletionAnswer({schema_version:1,text:'37 unidades. 🧭'},true)).toEqual({schemaVersion:1,text:'37 unidades. 🧭'});
 expect(parseCompletionAnswer(null,false)).toBeUndefined();
 for(const value of [undefined,null,'Public',{}, {schema_version:2,text:'Public'}, {schema_version:1,text:'Public',executable:true}])expect(()=>parseCompletionAnswer(value,true)).toThrow();
 for(const value of [undefined,{schema_version:1,text:'Public'}])expect(()=>parseCompletionAnswer(value,false)).toThrow();
});
