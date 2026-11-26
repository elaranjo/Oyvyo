import { expect, it } from 'vitest';
import vm from 'node:vm';
import { AGENT_PRESENTATION_SOURCE } from '../ai/agent_presentation';
function fixture() {
 const document={};
 const node=(id:string,value='visible',priority='important')=>{
  let visibility=value,important=priority;
  return {id,ownerDocument:document,isConnected:true,remove(){this.isConnected=false;},style:{
   getPropertyValue:()=>visibility,getPropertyPriority:()=>important,
   setProperty:(_key:string,v:string,p:string)=>{visibility=v;important=p;},removeProperty:()=>{visibility='';important='';}
  }};
 };
 const context=vm.createContext({document});const api=vm.runInContext(AGENT_PRESENTATION_SOURCE,context);
 return {document,node,context,api};
}
it('hides/removes only registered nodes and preserves colliding page IDs',()=>{
 const {node,api}=fixture(),site=node('oyvyo-som-container'),own=node(site.id);
 api.register('markers',own);expect(api.beginCapture('cap',1)).toBe(1);
 expect(own.style.getPropertyValue()).toBe('hidden');expect(site.style.getPropertyValue()).toBe('visible');
 api.restoreCapture('cap');expect(own.style.getPropertyValue()).toBe('visible');expect(own.style.getPropertyPriority()).toBe('important');
 api.clear('markers');expect(own.isConnected).toBe(false);expect(site.isConnected).toBe(true);
});
it('restores overlapping capture visibility only after the final owner releases it',()=>{
 const {node,api}=fixture(),own=node('own','collapse','important');api.register('cursor',own);
 api.beginCapture('a',1);api.beginCapture('b',1);api.restoreCapture('a');expect(own.style.getPropertyValue()).toBe('hidden');
 api.restoreCapture('b');expect(own.style.getPropertyValue()).toBe('collapse');expect(api.restoreCapture('b')).toBe(false);
});
it('includes newly created presentation during an in-flight capture',()=>{
 const {node,api}=fixture();api.beginCapture('a',1);const ripple=node('ripple','','');api.register('ripple',ripple);
 expect(ripple.style.getPropertyValue()).toBe('hidden');api.restoreCapture('a');expect(ripple.style.getPropertyValue()).toBe('');
});
it('prunes removed nodes and bounds retained presentation and capture tokens',()=>{
 const {node,api}=fixture();const nodes=Array.from({length:70},(_,i)=>node(String(i)));for(const n of nodes)api.register('ripple',n);
 expect(nodes.filter(n=>n.isConnected)).toHaveLength(64);expect(api.beginCapture('a',1)).toBe(64);
 api.clear('ripple');api.restoreCapture('a');expect(api.get('ripple')).toBeNull();
 for(const token of ['a','b','c','d'])api.beginCapture(token,1);expect(()=>api.beginCapture('e',1)).toThrow();expect(()=>api.beginCapture('a',1)).toThrow();
});
it('rejects foreign documents and unsupported ownership kinds',()=>{
 const {node,api}=fixture();expect(()=>api.register('page',node('foreign'))).toThrow();expect(()=>api.register('cursor',{...node('foreign'),ownerDocument:{}})).toThrow();
});
it('keeps a page-world spoofed registry separate from the agent realm',()=>{
 const {node,document,api}=fixture(),site=node('oyvyo-virtual-cursor'),own=node('owned');
 vm.runInContext("globalThis[Symbol.for('oyvyo.agent.presentation.v1')]={beginCapture(){throw new Error('page spoof')}}",vm.createContext({document}));
 api.register('cursor',own);expect(api.beginCapture('a',1)).toBe(1);expect(site.style.getPropertyValue()).toBe('visible');
});

it('retires only older capture revisions and rejects a late hide after a return',()=>{
 const {node,api}=fixture(),own=node('own','collapse','important');api.register('cursor',own);
 api.beginCapture('old',1);expect(own.style.getPropertyValue()).toBe('hidden');
 expect(api.retireCapturesBefore(2)).toBe(1);expect(own.style.getPropertyValue()).toBe('collapse');
 expect(own.style.getPropertyPriority()).toBe('important');expect(api.restoreCapture('old')).toBe(false);
 expect(()=>api.beginCapture('late',1)).toThrow();expect(own.style.getPropertyValue()).toBe('collapse');
 api.beginCapture('current',2);expect(api.retireCapturesBefore(2)).toBe(0);expect(own.style.getPropertyValue()).toBe('hidden');
 expect(api.retireCapturesBefore(1)).toBe(0);expect(()=>api.beginCapture('older',1)).toThrow();
 expect(api.restoreCapture('current')).toBe(true);expect(own.style.getPropertyValue()).toBe('collapse');
});
it('preserves the current owner when old and current revisions overlap',()=>{
 const {node,api}=fixture(),own=node('own');api.register('markers',own);
 api.beginCapture('old',1);api.beginCapture('current',2);expect(api.retireCapturesBefore(2)).toBe(1);
 expect(own.style.getPropertyValue()).toBe('hidden');api.restoreCapture('current');expect(own.style.getPropertyValue()).toBe('visible');
});
it.each([undefined,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])('rejects invalid revision %s without retiring a current capture',revision=>{
 const {node,api}=fixture(),own=node('own');api.register('cursor',own);api.beginCapture('current',1);
 expect(()=>api.retireCapturesBefore(revision)).toThrow();expect(()=>api.beginCapture('invalid',revision)).toThrow();
 expect(own.style.getPropertyValue()).toBe('hidden');expect(api.restoreCapture('current')).toBe(true);
});
