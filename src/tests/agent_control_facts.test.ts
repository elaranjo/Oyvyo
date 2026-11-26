import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { projectControlFacts, validateControlFacts, type ControlFacts } from '../core/agent_control_facts';
import { sanitizeAgentMarks } from '../security/agent_context_privacy';
import type { MarkedElement } from '../ai/visual_perception';
import type { ObservationWindowEvidence } from '../core/agent_observation_window';
const window: ObservationWindowEvidence = { schema_version:1, document_id:'a'.repeat(32), document_graph_sha256:'b'.repeat(64),capture_epoch:2,status:'consistent',reason:null,attempts:1,target_count:1 };
const mark = (extra: Partial<MarkedElement> = {}): MarkedElement => ({ id:7,targetIdentity:'c'.repeat(32),tagName:'input',text:'Accessible label',xpath:'/input',rect:{x:0,y:0,width:20,height:20},center:{x:10,y:10},value:'value',observable:{enabled:true,checked:false,expanded:false,visible:true,value_status:'complete',text:'DOM text',text_complete:true},...extra });
describe('typed control observation facts',()=>{
 const vectors: { cases: Array<{name:string;valid:boolean;facts:ControlFacts;window:ObservationWindowEvidence|undefined;nodes:Array<{targetId:number;nodeId:string}>}> } = JSON.parse(fs.readFileSync('src/tests/fixtures/typed_control_facts.v1.json','utf8'));
 it.each(vectors.cases)('shares the closed Rust vector: $name',row=>{
  if(row.valid)expect(()=>validateControlFacts(row.facts,row.window,row.nodes)).not.toThrow();
  else expect(()=>validateControlFacts(row.facts,row.window,row.nodes)).toThrow('Invalid typed control');
 });
 it('rejects an unpaired UTF16 scalar before wire transport',()=>{const f=projectControlFacts([mark()],window);f.controls[0].text='\ud800';expect(()=>validateControlFacts(f,window)).toThrow();});
 it('copies explicit false states and DOM text independently from the accessible label',()=>{
  const result=projectControlFacts([mark()],window);expect(result.controls[0]).toMatchObject({target_id:7,expanded:false,checked:false,enabled:true,text:'DOM text',text_status:'complete',value_status:'complete'});expect(JSON.stringify(result)).not.toContain('Accessible label');expect(JSON.stringify(result)).not.toContain('"value":"value"');
 });
 it('does not derive a boolean or text state for legacy marks',()=>{
  const result=projectControlFacts([mark({observable:undefined})],window);expect(result.controls).toEqual([]);
 });
 it('omits partial DOM text and preserves explicit empty-value status',()=>{
  const result=projectControlFacts([mark({observable:{value_status:'empty',text:'partial',text_complete:false}})],window);expect(result.controls[0]).toMatchObject({value_status:'empty',text_status:'partial'});expect(result.controls[0]).not.toHaveProperty('text');
 });
 it.each(['password','known-value','context-only'])('withholds new text/status from a protected mark: %s',mode=>{
  const raw=mark({inputType:mode==='password'?'password':'text',name:mode==='known-value'?'API key':'public',value:'synthetic-private',contextRedacted:mode==='context-only',observable:{enabled:false,value_status:'empty',text:'synthetic-private',text_complete:true}});
  const marks=sanitizeAgentMarks([raw],mode==='known-value'?['synthetic-private']:[]);const result=projectControlFacts(marks,window);
  expect(result.controls[0]).toMatchObject({value_status:'protected',text_status:'protected',enabled:false});expect(result.controls[0]).not.toHaveProperty('text');expect(JSON.stringify(result)).not.toContain('synthetic-private');
 });
 it('rejects forged window identities before treating them as a regex',()=>{
  expect(()=>projectControlFacts([mark()],{...window,document_id:'(a+)+'})).toThrow();
 });
 it('does not accept an unknown field added after construction',()=>{
  const result=projectControlFacts([mark()],window) as ControlFacts & {execute?:boolean};result.execute=true;expect(()=>validateControlFacts(result,window)).toThrow();
 });
});
