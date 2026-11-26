import React, { useEffect, useRef, useState } from 'react';
import type { TerminalTaskResult, TerminalContinuationSummary, TerminalResultAcknowledgement } from '../tools/terminal_task_results';
import { useTranslation } from './i18n';

type Snapshot={profileKey:string|null;items:TerminalTaskResult[];continuations:TerminalContinuationSummary[];error:boolean;recovered:boolean};
/** Separate from the destroyed tab's conversation and execution state. */
export const TerminalResults:React.FC<{profileKey:string|null}>=({profileKey})=>{
  const {t,locale}=useTranslation();
  const [snapshot,setSnapshot]=useState<Snapshot>({profileKey:null,items:[],continuations:[],error:false,recovered:false});
  const [acknowledging,setAcknowledging]=useState<string|null>(null);
  const [continuationError,setContinuationError]=useState(false);
  const epoch=useRef(0),refresh=useRef<()=>Promise<void>>(async()=>{});
  useEffect(()=>{
    const generation=++epoch.current,api=window.electronBrowser;let request=0;
    setSnapshot({profileKey,items:[],continuations:[],error:false,recovered:false});setAcknowledging(null);setContinuationError(false);
    const load=async()=>{
      if(!profileKey||!api?.getTerminalTaskResults)return;
      const current=++request;
      try{
        const response=await api.getTerminalTaskResults();
        if(epoch.current!==generation||current!==request)return;
        if(!response.success||`${response.profileId}:${response.partition}`!==profileKey||!Array.isArray(response.items)||(response.continuations!==undefined&&!Array.isArray(response.continuations)))throw new Error();
        setSnapshot({profileKey,items:response.items,continuations:response.continuations??[],error:false,recovered:response.recoveredFromBackup===true});
      }catch{if(epoch.current===generation&&current===request)setSnapshot({profileKey,items:[],continuations:[],error:true,recovered:false});}
    };
    refresh.current=load;void load();
    const unsubscribe=api?.onTerminalTaskResultsChanged?.(()=>{void load();});
    const focus=()=>{void load();},visible=()=>{if(document.visibilityState==='visible')void load();};
    window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);
    return()=>{epoch.current=generation+1;unsubscribe?.();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);};
  },[profileKey]);
  const acknowledge=async(item:TerminalTaskResult)=>{
    const generation=epoch.current,owner=profileKey;setAcknowledging(item.id);
    try{
      const result=await window.electronBrowser?.acknowledgeTerminalTaskResult?.({id:item.id,evidenceSha256:item.evidenceSha256});
      if(epoch.current!==generation)return;
      if(!result?.success)throw new Error();
      await refresh.current();
    }catch{if(epoch.current===generation)setSnapshot(previous=>previous.profileKey===owner?{...previous,items:[],continuations:[],error:true}:previous);}
    finally{if(epoch.current===generation)setAcknowledging(null);}
  };
  const continueTask=async(item:TerminalResultAcknowledgement)=>{
    const generation=epoch.current;setAcknowledging(item.id);setContinuationError(false);
    try{
      const result=await window.electronBrowser?.continueTerminalTaskResult?.({id:item.id,evidenceSha256:item.evidenceSha256});
      if(epoch.current!==generation)return;
      if(!result?.success)throw new Error();
      await refresh.current();
    }catch{if(epoch.current===generation){setContinuationError(true);await refresh.current();}}
    finally{if(epoch.current===generation)setAcknowledging(null);}
  };
  // Old profile data is hidden synchronously, before effect cleanup or a new fetch.
  const current=snapshot.profileKey===profileKey?snapshot:undefined;
  if(!current||!current.items.length&&!current.continuations.length&&!current.error&&!current.recovered&&!continuationError)return null;
  return <section aria-label={t('chat.terminal.title')} style={{marginBottom:16}} data-testid="terminal-results">
    <h3 style={{fontSize:12,color:'var(--muted)',margin:'0 0 8px'}}>{t('chat.terminal.title')}</h3>
    {continuationError?<p role="alert">{t('chat.terminal.continueError')}</p>:null}
    {current.recovered?<p role="status">{t('chat.terminal.recovered')}</p>:null}
    {current.error?<div role="alert"><p>{t('chat.terminal.error')}</p><button type="button" className="btn" onClick={()=>void refresh.current()}>{t('chat.terminal.reload')}</button></div>:null}
    {current.items.map(item=><article key={item.id} data-terminal-result-id={item.id} style={{border:'1px solid var(--border)',borderRadius:8,padding:12,marginBottom:8}}>
      <strong>{t(item.goal==='complete'?'chat.terminal.complete':item.goal==='pending'?'chat.terminal.pending':'chat.terminal.uncertain')}</strong>
      <p style={{fontSize:12,lineHeight:1.5,color:'var(--muted)'}}>{t(!item.closed?'chat.terminal.notClosed':item.goal==='complete'?'chat.terminal.closedComplete':'chat.terminal.closedPending')}</p>
      {Number.isSafeInteger(item.updatedAtMs)&&Number.isFinite(new Date(item.updatedAtMs).getTime())?<p style={{fontSize:12,color:'var(--muted)'}}><time dateTime={new Date(item.updatedAtMs).toISOString()}>{new Date(item.updatedAtMs).toLocaleString(locale)}</time></p>:null}

      <button type="button" className="btn" disabled={acknowledging!==null} onClick={()=>void acknowledge(item)}>{t('chat.terminal.acknowledge')}</button>
    </article>)}
    {current.continuations.length?<h3 style={{fontSize:12,color:'var(--muted)',margin:'16px 0 8px'}}>{t('chat.terminal.continuations')}</h3>:null}
    {current.continuations.map(item=><article key={item.id} data-terminal-continuation-id={item.id} style={{border:'1px solid var(--border)',borderRadius:8,padding:12,marginBottom:8}}>
      <strong>{t(item.goal==='pending'?'chat.terminal.pending':'chat.terminal.uncertain')}</strong>
      {Number.isSafeInteger(item.capturedAtMs)&&Number.isFinite(new Date(item.capturedAtMs).getTime())?<p style={{fontSize:12,color:'var(--muted)'}}><time dateTime={new Date(item.capturedAtMs).toISOString()}>{new Date(item.capturedAtMs).toLocaleString(locale)}</time></p>:null}
      <p style={{fontSize:12,color:'var(--muted)'}}>{t('chat.terminal.continueHint')}</p>
      <button type="button" className="btn" data-terminal-continue="true" disabled={acknowledging!==null} onClick={()=>void continueTask(item)}>{t('chat.terminal.continue')}</button>
    </article>)}
  </section>;
};
