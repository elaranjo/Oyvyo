import { describe, expect, it } from 'vitest';
import { allowsChatEnvelope, chatCatalogId, composeQuestionSurface, readSurfaceAnswer } from '../agents/chat_surface';

const question = 'Morning or evening? I will check the schedule.';
const nodes = [{id:'root', component:'Button', child:'label'}, {id:'label', component:'Text',text:'evening'}];
const surfaceId = 'fixture-surface';
describe('A2UI chat catalog and event authority', () => {
  it('binds the button to the quoted choice and the originating surface', async () => {
    const surface = await composeQuestionSurface(surfaceId, question, {components:nodes});
    expect(surface?.messages.every(message => allowsChatEnvelope(surfaceId,message))).toBe(true);
    const action = {name:'answer',surfaceId,sourceComponentId:'root',timestamp:new Date().toISOString(),context:{}};
    expect(await readSurfaceAnswer(surface,{version:'1.0',action})).toBe('evening');
    for (const patch of [{surfaceId:'retired'}, {name:'approve'}, {sourceComponentId:'label'}, {context:{execute:true}}]) {
      expect(await readSurfaceAnswer(surface,{version:'1.0',action:{...action,...patch}})).toBeUndefined();
    }
    expect(await readSurfaceAnswer(surface,{version:'0.9',action})).toBeUndefined();
  });
  it('retains text-only delivery for an unsupported, malformed, invented or cyclic composition', async () => {
    for (const components of [null, [{id:'root',component:'Script',value:'x'}],
      [{id:'root',component:'Column',children:['root']}], [nodes[0],{...nodes[1],text:'invented'}],
      [{...nodes[0],action:{functionCall:{call:'exec'}}},nodes[1]]]) {
      expect(await composeQuestionSurface(surfaceId,question,{components})).toBeUndefined();
    }
    const create = {version:'1.0',createSurface:{surfaceId,catalogId:chatCatalogId}};
    expect(allowsChatEnvelope(surfaceId,create)).toBe(true);
    for (const message of [{...create,version:'0.9'}, {...create,x:true}, {version:'1.0',callRendererFunction:{}},
      {version:'1.0',updateComponents:{surfaceId,components:[{id:'root',component:'Text',text:{'@call':'openUrl'}}]}}]) {
      expect(allowsChatEnvelope(surfaceId,message)).toBe(false);
    }
  });
});

it('binds typed form responses to host field and option identities and the originating conversation',async () => {
  const surfaceId = 'ef3a1d19-4e2b-4c82-96a9-70a6d34a897c';
  const fields = [{kind:'multiple',label:'Dias',required:true,options:['terça','quinta']}];
  const surface = await composeQuestionSurface(surfaceId,'Dias: terça ou quinta?',{fields});
  expect(surface?.messages.every(m => allowsChatEnvelope(surfaceId,m))).toBe(true);
  const action = {name:'submitForm',surfaceId,sourceComponentId:'root',timestamp:new Date().toISOString(),context:{values:{field_0:['option_1']}}};
  expect(await readSurfaceAnswer(surface,{version:'1.0',action})).toBe('Dias = quinta');
  expect(await readSurfaceAnswer(surface,{version:'1.0',action:{...action,context:{values:{field_0:['option_9']}}}})).toBeUndefined();
  expect(await composeQuestionSurface(surfaceId,'Dias',{fields:[{kind:'script',label:'Dias',required:true}]})).toBeUndefined();
  const {validateChatPayload} = await import('../security/ipc_contracts.js');
  expect(validateChatPayload({text:'Enviar',interactionId:surfaceId,surfaceEvent:{version:'1.0',action}}).valid).toBe(true);
  expect(validateChatPayload({text:'Enviar',interactionId:surfaceId,surfaceEvent:{version:'1.0',action:{...action,surfaceId:'different'}}}).valid).toBe(false);
});

it('counts observed source identities once across arrival order with known or open coverage',async()=>{
  const {SourceProgress} = await import('../agents/chat_surface.js');
  const count = new SourceProgress();
  for (const [i,url] of ['c','a','a','b'].entries()) {
    expect(count.update(url,1,3)).toEqual({fresh:i!==2,progress:{read:[1,2,2,3][i],total:3}});
  }
  expect(count.update('a',2)).toEqual({fresh:true,progress:{read:1}});
  expect(count.update('d',2)).toEqual({fresh:true,progress:{read:2}});
});

it.each([1,2,5,120])('composes %i agent-named tabs with stable child identities',async count=>{
  const {composeChatSurface} = await import('../agents/chat_surface.js');
  const tabs = Array.from({length:count},(_,i)=>({title:'Notas '+(i%2),child:'section'+i}));
  const components = [{id:'root',component:'Tabs',tabs},...tabs.map(({child},i)=>({id:child,component:'Text',text:'Observação '+i}))];
  const surface = await composeChatSurface(surfaceId,'Caderno de campo',{components,fields:null},'reply');
  expect(surface?.messages.every(message=>allowsChatEnvelope(surfaceId,message))).toBe(true);
  expect(await composeChatSurface(surfaceId,'Caderno',{components:[{id:'root',component:'Tabs',tabs:[tabs[0],tabs[0]]},components[1]]},'reply')).toBeUndefined();
});
it('binds a form nested in a card and rejects an unknown standalone media reference',async()=>{
  const {composeChatSurface} = await import('../agents/chat_surface.js');
  const form = await composeChatSurface(surfaceId,'Nome',{fields:[{kind:'text',label:'Nome',required:true}],
    components:[{id:'root',component:'Card',child:'entry'},{id:'entry',component:'QuestionForm'}]},'reply');
  const action = {surfaceId,name:'submitForm',sourceComponentId:'entry',timestamp:new Date().toISOString(),context:{values:{field_0:'Lia'}}};
  expect(await readSurfaceAnswer(form,{version:'1.0',action})).toBe('Nome = Lia');
  expect(await readSurfaceAnswer(form,{version:'1.0',action:{...action,sourceComponentId:'root'}})).toBeUndefined();
  const design = {components:[{id:'root',component:'MediaReference',text:'f976d518-2f59-4162-8c0f-8bf7ec2ded59'}]};
  expect(await composeChatSurface(surfaceId,'Entrevista',design,'evidence',[])).toBeUndefined();
});

it('preserves a known media handle that resembles personal data only in a media reference',async()=>{
  const {sanitizeEvidencePresentation} = await import('../agents/chat_surface.js');
  const {AgentPrivateInputs} = await import('../security/agent_private_input.js');
  const privacy = new AgentPrivateInputs({profileId:'profile',tabId:'tab',url:'https://example.test'});
  const id = '37025042-2250-4d6f-b452-a57823ef28b9';
  const safe = privacy.sanitize(id);
  expect(safe).not.toBe(id);
  const sources = [{id:'source',url:'https://example.test',title:'Track',excerpt:'Audio',
    media:[{id,kind:'audio' as const,origin:'https://example.test',description:'Track'}]}];
  const components = ['MediaReference','Text','SourceReference'].map((component,i)=>({id:'node'+i,component,text:id}));
  expect(sanitizeEvidencePresentation({components},value=>privacy.sanitize(value),sources)).toEqual({
    components:[components[0],{...components[1],text:safe},{...components[2],text:safe}]});
});
