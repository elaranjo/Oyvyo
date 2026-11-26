import { EventEmitter } from 'node:events';
import { afterEach,describe,expect,it,vi } from 'vitest';
import { WindowContextRegistry } from '../profiles/window_context_registry';
import { claimRecoveryDestination,type RecoveryDestinationLease } from '../main/operational_recovery_destination';
const leases:RecoveryDestinationLease[]=[];
afterEach(()=>{for(const lease of leases.splice(0))lease.release();vi.useRealTimers();});
let nextId=100;
function setup(){
 const id=++nextId,profile:any={id:'profile',partition:'persist:profile-profile',status:'active',name:'Profile',isDefault:true};
 const shell:any=Object.assign(new EventEmitter(),{id:id*2,isDestroyed:()=>false});
 const contents:any=Object.assign(new EventEmitter(),{id:id*2+1,isDestroyed:()=>false,isLoadingMainFrame:()=>false,getURL:()=>url});
 let url='https://example.test/public?private_query=not_returned',current=true,partition=true,interaction=0,active='tab';
 const owner:any=Object.assign(new EventEmitter(),{id,webContents:shell,isDestroyed:()=>false});
 const registry=new WindowContextRegistry();registry.bindWindow(owner,profile);registry.bindWebContents(contents,profile);registry.activateWindow(owner,profile);
 const tab:any={id:'tab',windowId:`window-${id}`,profileId:profile.id,partition:profile.partition,url,documentGeneration:1,view:{webContents:contents},closing:false};
 const tabs=new Map([['tab',tab]]);
 const deps={tabs:()=>tabs,activeTab:()=>active,owner:()=>owner,registry,partitionOwned:()=>partition,interactionSequence:()=>interaction};
 const claim=()=>{const lease=claimRecoveryDestination(profile,owner,()=>current,deps);leases.push(lease);return lease;};
 return{profile,contents,owner,registry,tab,tabs,deps,claim,setUrl:(v:string)=>url=v,setCurrent:(v:boolean)=>current=v,setPartition:(v:boolean)=>partition=v,setInteraction:(v:number)=>interaction=v,setActive:(v:string)=>active=v};
}
describe('physical operational recovery destination',()=>{
 it('reserves the real registry destination without returning query/path or granting native ownership',()=>{const f=setup(),lease=f.claim();expect(lease.current()).toBe(true);expect(lease.origin).toBe('https://example.test');expect(lease.target).toEqual({profile_id:'profile',window_id:`window-${f.owner.id}`,tab_id:'tab'});expect(()=>f.claim()).toThrow();lease.release();expect(lease.current()).toBe(false);expect(lease.signal.aborted).toBe(true);expect(f.claim().current()).toBe(true);});
 it.each(['active-tab','profile','partition','session','window-revision','tab-identity','contents','document','interaction','caller','origin','loading','closing'])('invalidates %s without moving or closing a view',async mutation=>{
  vi.useFakeTimers();const f=setup(),lease=f.claim();
  if(mutation==='active-tab')f.setActive('other');if(mutation==='profile')f.tab.profileId='other';if(mutation==='partition')f.tab.partition='private:other';if(mutation==='session')f.setPartition(false);
  if(mutation==='window-revision'){f.registry.beginWindowClose(f.owner);f.registry.cancelWindowClose(f.owner);}if(mutation==='tab-identity')f.tabs.set('tab',{...f.tab});if(mutation==='contents')f.tab.view={webContents:{...f.contents}};
  if(mutation==='document')f.tab.documentGeneration++;if(mutation==='interaction')f.setInteraction(1);if(mutation==='caller')f.setCurrent(false);if(mutation==='origin')f.setUrl('https://other.test/');if(mutation==='loading')f.contents.isLoadingMainFrame=()=>true;if(mutation==='closing')f.tab.closing=true;
  expect(lease.current()).toBe(false);await vi.advanceTimersByTimeAsync(30);expect(lease.signal.aborted).toBe(true);expect(f.contents.listenerCount('did-start-navigation')).toBe(0);
 });
 it.each(['navigation','close','destroyed','expiry'])('retires %s and all owned listeners',async mutation=>{vi.useFakeTimers();const f=setup(),lease=f.claim();if(mutation==='navigation')f.contents.emit('did-start-navigation',{},'https://example.test/new',false,true);if(mutation==='close')f.owner.emit('close',{});if(mutation==='destroyed')f.contents.emit('destroyed');if(mutation==='expiry')await vi.advanceTimersByTimeAsync(300025);expect(lease.signal.aborted).toBe(true);expect(f.contents.listenerCount('did-start-navigation')).toBe(0);expect(f.owner.listenerCount('close')).toBe(0);});
 it.each(['private','unknown-partition','auth','credentials','file','unregistered'])('refuses %s before claiming',mutation=>{const f=setup();if(mutation==='private')f.profile.partition='private:session';if(mutation==='unknown-partition')f.profile.partition='persist:other';if(mutation==='auth')f.setUrl('https://accounts.google.com/o/oauth2/auth');if(mutation==='credentials')f.setUrl('https://user:secret@example.test/');if(mutation==='file')f.setUrl('file:///private/path');if(mutation==='unregistered')f.registry.unbindWindow(f.owner);expect(()=>f.claim()).toThrow();});
 it('does not let a released callback retire a replacement lease',()=>{const f=setup(),first=f.claim();first.release();const second=f.claim();first.release();expect(second.current()).toBe(true);});
});
