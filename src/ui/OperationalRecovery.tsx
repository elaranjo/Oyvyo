import type { RecoveryInputCatalog } from '../core/operational_recovery_inputs';
import React, { useEffect, useRef, useState } from 'react';
import type { OperationalRecoveryEntry } from '../core/operational_recovery';
import { clearRecoveryReentry, sameRecoveryDestination, type OperationalRecoveryDestination, type OperationalRecoveryListResponse, type OperationalRecoveryReentryInput } from '../tools/operational_recovery_catalog';
import { useTranslation } from './i18n';

type Snapshot = { profileKey: string | null; response?: Extract<OperationalRecoveryListResponse, { success: true }>; error: boolean };
type Editing = { profileKey: string; taskId: string; revision: number; hash: string; destination: OperationalRecoveryDestination; inputs?: RecoveryInputCatalog };
const privateFieldStyle = { width: '100%', WebkitTextSecurity: 'disc' };

/** Uncontrolled fields keep values out of React state and reset on every exit. */
const RecoveryInputForm: React.FC<{ count: number; templates?: {id:string;text:string;count:number}[]; destination: OperationalRecoveryDestination; confirm: (values: string[]) => void; cancel: () => void }> = ({ count, templates, destination, confirm, cancel }) => {
  const { t } = useTranslation(), form = useRef<HTMLFormElement>(null);
  const [invalid, setInvalid] = useState(false);
  let labelNumber=0;
  const labels = templates?.flatMap(field=>{const context=field.text.replace(/\[redacted\]/g,()=>`[${t('chat.recovery.inputLabel',{number:++labelNumber})}]`);return Array.from({length:field.count},(_,index)=>index===0?context:undefined);});
  useEffect(() => { const element = form.current; element?.querySelector('textarea')?.focus(); return () => { element?.reset(); }; }, []);
  return <form ref={form} data-recovery-input-form onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget).getAll('private-value').map(String);
    event.currentTarget.reset();
    try {
      if (values.length !== count || values.some(value => !value || new TextEncoder().encode(value).length > 4096)) { setInvalid(true); return; }
      confirm(values);
    } finally { values.fill(''); }
  }}>
    <p>{t('chat.recovery.inputHint')}</p>
    <p style={{ overflowWrap: 'anywhere' }}>{t('chat.recovery.inputDestination')} <strong>{destination.origin}</strong></p>
    {Array.from({ length: count }, (_, index) => <label key={index} style={{ display: 'block', marginBottom: 8 }}>
      {labels?.[index] ? <p style={{overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{labels[index]}</p> : null}
      {t('chat.recovery.inputLabel', { number: index + 1 })}
      <textarea name="private-value" required maxLength={4096} autoComplete="off" spellCheck={false} rows={2} style={privateFieldStyle} />
    </label>)}
    {invalid ? <p role="alert">{t('chat.recovery.inputLimit')}</p> : null}
    <button type="submit" className="btn">{t('chat.recovery.inputConfirm')}</button>
    <button type="button" className="btn" onClick={() => { form.current?.reset(); cancel(); }}>{t('chat.recovery.inputCancel')}</button>
  </form>;
};

/** Catalog metadata is advisory. Only a button press requests a new host lease. */
export const OperationalRecovery: React.FC<{ profileKey: string | null; busy: boolean }> = ({ profileKey, busy }) => {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<Snapshot>({ profileKey: null, error: false });
  const [pending, setPending] = useState<{ profileKey: string; taskId: string } | null>(null);
  const [notice, setNotice] = useState<{ profileKey: string; kind: 'started' | 'failed' | 'input' | 'discarded' | 'discardFailed' } | null>(null);
  const [confirming, setConfirming] = useState<{profileKey:string;taskId:string;revision:number;hash:string}|null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const inputRequest = useRef(0);
  const epoch = useRef(0), refresh = useRef<() => Promise<void>>(async () => {}), inFlight = useRef(false);
  useEffect(() => {
    const generation = ++epoch.current, api = window.electronBrowser;
    let request = 0, ready = true;
    const load = async () => {
      if (!ready || !profileKey || !api?.listOperationalRecoveryTasks) return;
      const current = ++request;
      try {
        const response = await api.listOperationalRecoveryTasks();
        if (epoch.current !== generation || current !== request) return;
        if (!response.success || `${response.profileId}:${response.partition}` !== profileKey || !Array.isArray(response.entries)) throw new Error();
        setSnapshot({ profileKey, response, error: false });
      } catch { if (epoch.current === generation && current === request) setSnapshot({ profileKey, error: true }); }
    };
    refresh.current = load; void load();
    const focus = () => { void load(); };
    const unsubscribe = api?.onRustSidecarStatus?.(status => {
      if (epoch.current !== generation) return;
      ready = status.state === 'ready';
      if (ready) { void load(); return; }
      // A catalog from the old process can still claim ownership after a
      // restart. Invalidate both it and any older in-flight response.
      request++;
      if (profileKey) setSnapshot({ profileKey, error: status.state === 'error' });
    });
    window.addEventListener('focus', focus);
    return () => { epoch.current = generation + 1; unsubscribe?.(); window.removeEventListener('focus', focus); };
  }, [profileKey]);
  useEffect(()=>{inputRequest.current++;setEditing(null);},[profileKey,busy,snapshot]);
  const wasBusy = useRef(busy);
  useEffect(() => { const completedRun = wasBusy.current && !busy; wasBusy.current = busy; if (completedRun) void refresh.current(); }, [busy]);

  const resume = async (entry: OperationalRecoveryEntry, input?: OperationalRecoveryReentryInput) => {
    if (!profileKey || busy || inFlight.current || entry.active_owner || entry.needs_user_input && !input) { clearRecoveryReentry(input); return; }
    const generation = epoch.current, owner = profileKey;
    inFlight.current = true;
    const operation = { profileKey: owner, taskId: entry.task_id };
    setPending(operation); setNotice(null); setEditing(null);
    try {
      const reference = { taskId: entry.task_id, revision: entry.revision, recordSha256: entry.record_sha256 };
      const request = input
        ? window.electronBrowser?.reenterOperationalRecoveryTask?.({ ...reference, values: [...input.values], ...(input.fields?{fields:input.fields.map(field=>({id:field.id,values:[...field.values]}))}:{}), destination: { ...input.destination } })
        : window.electronBrowser?.resumeOperationalRecoveryTask?.(reference);
      clearRecoveryReentry(input);
      const result = await request;
      if (epoch.current !== generation) return;
      setNotice({ profileKey: owner, kind: result?.success ? 'started' : result?.error === 'recovery_input_required' ? 'input' : 'failed' });
      await refresh.current();
    } catch { if (epoch.current === generation) setNotice({ profileKey: owner, kind: 'failed' }); }
    finally { clearRecoveryReentry(input); inFlight.current = false; setPending(previous => previous === operation ? null : previous); }
  };
  const discard = async (entry: OperationalRecoveryEntry) => {
    if (!profileKey || busy || inFlight.current || entry.active_owner || entry.disposition !== 'suspended') return;
    const generation=epoch.current, owner=profileKey, operation={profileKey:owner,taskId:entry.task_id};
    inFlight.current=true;setPending(operation);setNotice(null);
    try {
      const response=await window.electronBrowser?.discardOperationalRecoveryTask?.({taskId:entry.task_id,revision:entry.revision,recordSha256:entry.record_sha256});
      if(epoch.current!==generation)return;
      if(!response?.success||`${response.profileId}:${response.partition}`!==owner)throw new Error();
      setNotice({profileKey:owner,kind:'discarded'});setConfirming(null);await refresh.current();
    } catch {if(epoch.current===generation)setNotice({profileKey:owner,kind:'discardFailed'});}
    finally {inFlight.current=false;setPending(previous=>previous===operation?null:previous);}
  };
  const current = snapshot.profileKey === profileKey ? snapshot : undefined;
  const currentNotice = notice?.profileKey === profileKey ? notice : undefined;
  const pendingTask = pending?.profileKey === profileKey ? pending.taskId : undefined;
  if (!current || current.response?.availability === 'private_context') return null;
  const entries = current.response?.entries ?? [], destination = current.response?.destination;
  return <section aria-label={t('chat.recovery.title')} data-testid="operational-recovery" aria-busy={busy || pending !== null} style={{ marginBottom: 16 }}>
    <h3 style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 8px' }}>{t('chat.recovery.title')}</h3>
    {current.error ? <p role="alert">{t('chat.recovery.loadError')}</p> : null}
    {currentNotice ? <p role={currentNotice.kind === 'started' || currentNotice.kind === 'discarded' ? 'status' : 'alert'}>{t(`chat.recovery.${currentNotice.kind}`)}</p> : null}
    {!current.error && !entries.length && !currentNotice ? <p data-testid="saved-tasks-empty">{t('chat.recovery.empty')}</p> : null}
    {pending !== null && pendingTask === undefined ? <p role="status">{t('chat.recovery.wait')}</p> : null}
    {entries.length ? <p style={{ fontSize: 12, color: 'var(--muted)' }}>{t('chat.recovery.hint')}</p> : null}
    {entries.length > 0 && !destination ? <p role="status">{t('chat.recovery.noDestination')}</p> : null}
    {entries.map(entry => {
      const slots = entry.objective.match(/\[redacted\]/g)?.length ?? 0;
      let marker = 0;
      const displayedObjective = entry.needs_user_input ? entry.objective.replace(/\[redacted\]/g, () => `[${t('chat.recovery.inputLabel', { number: ++marker })}]`) : entry.objective;
      const fullFields = current.response?.fieldReentryAvailable === true && Boolean(window.electronBrowser?.getOperationalRecoveryInputs);
      const canReenter = (fullFields || current.response?.reentryAvailable === true && slots > 0 && slots <= 32) && destination?.origin.startsWith('http') && Boolean(window.electronBrowser?.reenterOperationalRecoveryTask);
      const templates = editing?.inputs?.fields.filter(field=>field.needs_user_input).map(field=>({id:field.id,text:field.text,count:field.text.match(/\[redacted\]/g)?.length??0}));
      const inputCount = templates?.reduce((sum,field)=>sum+field.count,0)??slots;
      const disabled = busy || pending !== null || entry.active_owner || !destination || (entry.needs_user_input ? !canReenter : !window.electronBrowser?.resumeOperationalRecoveryTask);
      const selectedForDiscard=confirming?.profileKey===profileKey&&confirming.taskId===entry.task_id&&confirming.revision===entry.revision&&confirming.hash===entry.record_sha256;
      const showForm = !disabled && entry.needs_user_input && editing?.profileKey === profileKey && editing.taskId === entry.task_id && editing.revision === entry.revision && editing.hash === entry.record_sha256 && destination && sameRecoveryDestination(editing.destination, destination);
      return <article key={entry.task_id} data-recovery-task={entry.task_id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 12, marginBottom: 8 }}>
        <p style={{ margin: '0 0 8px', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{displayedObjective}</p>
        {entry.active_owner ? <p role="status">{t('chat.recovery.owned')}</p> : entry.needs_user_input ? <p role="status">{t(canReenter ? 'chat.recovery.input' : 'chat.recovery.inputUnavailable')}</p> : null}
        {showForm ? <RecoveryInputForm key={`${profileKey}:${entry.record_sha256}:${destination.origin}`} count={inputCount} templates={templates} destination={destination}
          cancel={() => {inputRequest.current++;setEditing(null);}} confirm={values => { let offset=0; const fields=templates?.map(field=>({id:field.id,values:values.slice(offset,(offset+=field.count))})); void resume(entry, { values: fields?[]:[...values], ...(fields?{fields}:{}), destination: { ...destination } }); }} />
          : <button type="button" className="btn" data-recovery-resume={entry.task_id} disabled={disabled}
            style={{ opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }} onClick={async () => {
              if (entry.needs_user_input && profileKey && destination) {
                const generation=epoch.current, request=++inputRequest.current;setEditing(null);
                if(fullFields){
                  try{const response=await window.electronBrowser!.getOperationalRecoveryInputs!({taskId:entry.task_id,revision:entry.revision,recordSha256:entry.record_sha256});
                    if(epoch.current!==generation||inputRequest.current!==request)return;
                    if(!response.success||`${response.profileId}:${response.partition}`!==profileKey||!sameRecoveryDestination(response.destination,destination)||response.inputs.availability!=='available'||response.inputs.selection.task_id!==entry.task_id||response.inputs.selection.revision!==entry.revision||response.inputs.selection.record_sha256!==entry.record_sha256||!response.inputs.fields.some(field=>field.needs_user_input)||response.inputs.fields.some(field=>field.needs_user_input&&!field.text.includes('[redacted]')))throw new Error();
                    setEditing({profileKey,taskId:entry.task_id,revision:entry.revision,hash:entry.record_sha256,destination:{...destination},inputs:response.inputs});
                  }catch{if(epoch.current===generation&&inputRequest.current===request){setEditing(null);setNotice({profileKey,kind:'input'});}}
                }else setEditing({ profileKey, taskId: entry.task_id, revision: entry.revision, hash: entry.record_sha256, destination: { ...destination } });
              }
              else void resume(entry);
            }}>{t(pendingTask === entry.task_id ? 'chat.recovery.resuming' : entry.needs_user_input ? 'chat.recovery.inputOpen' : 'chat.recovery.resume')}</button>}
        {entry.disposition==='suspended'&&!entry.active_owner ? <div style={{marginTop:8}}>
          {selectedForDiscard ? <div role="group" aria-label={t('chat.recovery.discardConfirmLabel')}>
            <p role="alert">{t('chat.recovery.discardWarning')}</p>
            <button type="button" className="btn" data-recovery-discard-confirm={entry.task_id} disabled={busy||pending!==null} onClick={()=>void discard(entry)}>{t(pendingTask===entry.task_id?'chat.recovery.discarding':'chat.recovery.discardConfirm')}</button>
            <button type="button" className="btn" disabled={pending!==null} onClick={()=>setConfirming(null)}>{t('chat.recovery.discardCancel')}</button>
          </div> : <button type="button" className="btn" data-recovery-discard={entry.task_id} disabled={busy||pending!==null} onClick={()=>setConfirming({profileKey:profileKey!,taskId:entry.task_id,revision:entry.revision,hash:entry.record_sha256})}>{t('chat.recovery.discard')}</button>}
        </div>:null}
      </article>;
    })}
    <button type="button" className="btn" onClick={() => { void refresh.current(); }}>{t('chat.recovery.reload')}</button>
  </section>;
};
