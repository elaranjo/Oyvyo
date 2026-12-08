import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { A2uiSurface, createComponentImplementation, type ReactCatalogComponent } from '@a2ui/react';
import { ButtonApi, ColumnApi, TextApi, ListApi, CardApi, RowApi, TabsApi } from '@a2ui/web_core/catalogs/basic/v1';
import { Catalog, MessageProcessor, AgentToRendererMessageSchema, ActionMessageSchema,
  type SurfaceModel } from '@a2ui/web_core/v1_0';
import { allowsChatEnvelope, chatCatalogId, type ChatSurface, type ChatSurfaceAction, type ComparisonSource } from '../../agents/chat_surface.js';

import { useTranslation } from '../i18n.js';
import { EvidenceMedia } from './EvidenceMedia.js';
import { QuestionForm } from './QuestionForm.js';

const text = createComponentImplementation(TextApi, ({ props }) => <span>{props.text}</span>);
const column = createComponentImplementation(ColumnApi, ({ props, buildChild }) =>
  <div className="chat-surface-column">{Array.isArray(props.children) && props.children.map(child => {
    const id = typeof child === 'string' ? child : child.id;
    const path = typeof child === 'string' ? undefined : child.basePath;
    return <React.Fragment key={path ?? id}>{buildChild(id, path)}</React.Fragment>;
  })}</div>);
const ActiveContext = createContext(false);
const button = createComponentImplementation(ButtonApi, ({ props, buildChild, accessibilityRef }) =>
  <button type="button" className="btn btn-secondary" ref={accessibilityRef} disabled={!useContext(ActiveContext)} onClick={() => void props.action()}>
    {buildChild(props.child)}
  </button>);
const SourceContext = createContext<{surface:ChatSurface; selected:string[]; toggle(id:string):void;
  evidence:string; open:string; unknown:string; revise:string; masked:string} | undefined>(undefined);
function SourceItem({item}:{item:ComparisonSource}) {
  const scope = useContext(SourceContext);
  if (!scope) return null;
  return <article className="chat-comparison-source">
    <label><input type="checkbox" checked={scope.selected.includes(item.id)} onChange={() => scope.toggle(item.id)}/>{item.title}</label>
    {scope.surface.fields?.map(field => <div key={field}><strong>{field}</strong> {item.facts?.[field] ?? scope.unknown}</div>)}
    <details><summary>{scope.evidence}</summary><blockquote>{item.excerpt}</blockquote>
      <button type="button" className="btn btn-secondary" onClick={() => void window.electronBrowser?.createTab(item.url,{activation:'background'})}>{scope.open} · {new URL(item.url).hostname}</button>
    </details>
    {item.media?.map(ref => <EvidenceMedia key={ref.id} item={ref}/>)}
  </article>;
}
const sourceReference = createComponentImplementation({name:'SourceReference',schema:TextApi.schema}, ({props}) => {
  const item = useContext(SourceContext)?.surface.sources?.find(source => source.id === props.text);
  return item ? <SourceItem item={item}/> : null;
});
const sourceList = createComponentImplementation({name:'SourceList',schema:TextApi.schema}, () =>
  <ul className="chat-result-list">{useContext(SourceContext)?.surface.sources?.map(item =>
    <li key={item.id}><div className="chat-result-card"><SourceItem item={item}/></div></li>)}</ul>);
const mediaReference = createComponentImplementation({name:'MediaReference',schema:TextApi.schema}, ({props}) => {
  const item = useContext(SourceContext)?.surface.sources?.flatMap(source => source.media ?? []).find(ref => ref.id === props.text);
  return item ? <EvidenceMedia item={item}/> : null;
});
const reviewField = createComponentImplementation({name:'ReviewField',schema:TextApi.schema}, ({props,context}) => {
  const scope = useContext(SourceContext);
  const field = scope?.surface.review?.[props.text];
  const [value,setValue] = useState(field?.value ?? '');
  if (!scope || !field) return null;
  if (field.value === undefined) return <p>{field.label} · {scope.masked}</p>;
  return <form className="chat-review-form" onSubmit={event => { event.preventDefault();
    if (value.trim() && value !== field.value) void context.dispatchAction({event:{name:'revise',context:{value:value.trim()}}});
  }}>
    <label>{field.label}<input className="form-input" maxLength={240} value={value} onChange={event=>setValue(event.target.value)}/></label>
    <button type="submit" className="btn btn-secondary" disabled={!value.trim() || value === field.value}>{scope.revise}</button>
  </form>;
});
const questionForm = createComponentImplementation({name:'QuestionForm',schema:TextApi.schema}, ({context}) => {
  const scope = useContext(SourceContext);
  const active = useContext(ActiveContext);
  return scope?.surface.form ? <fieldset disabled={!active} style={{border:0,margin:0,padding:0}}><QuestionForm fields={scope.surface.form} accepted={scope.surface.formDraft} submit={values =>
    void context.dispatchAction({event:{name:'submitForm',context:{values}}})}/></fieldset> : null;
});
const row = createComponentImplementation(RowApi,({props,buildChild}) =>
  <div className="chat-result-row">{Array.isArray(props.children) && props.children.map(child =>
    typeof child === 'string' && <span key={child}>{buildChild(child)}</span>)}</div>);
const list = createComponentImplementation(ListApi,({props,buildChild}) =>
  <ul className="chat-result-list">{Array.isArray(props.children) && props.children.map(child =>
    typeof child === 'string' && <li key={child}>{buildChild(child)}</li>)}</ul>);
const card = createComponentImplementation(CardApi,({props,buildChild}) => <div className="chat-result-card">{buildChild(props.child)}</div>);
const tabs = createComponentImplementation(TabsApi,({props,buildChild}) => {
  const scope = useContext(SourceContext);
  const legacy = scope?.surface.messages.some(message => {
    const update = message.updateComponents as {components?:{id:string}[]}|undefined;
    return update?.components?.some(node => node.id === 'summaryRow') &&
      props.tabs.map(tab => tab.child).join(',') === 'summaryRow,differences,sources' &&
      props.tabs.map(tab => tab.title).join(',') === 'summary,differences,sources';
  });
  const [requested,setActive] = useState<string>();
  const active = props.tabs.find(tab => tab.child === requested) ?? (legacy ? props.tabs[2] : props.tabs[0]);
  const group = React.useId();
  const {t} = useTranslation();
  if (!active) return null;
  return <><div role="tablist" className="chat-result-tabs">{props.tabs.map((tab,i) => {
    const selected = active.child === tab.child;
    return <button className="btn btn-secondary" role="tab" id={group+tab.child} aria-selected={selected}
      aria-controls={group+'-panel'} tabIndex={selected ? 0 : -1} key={tab.child} onClick={() => setActive(tab.child)}
      onKeyDown={e => {
        const count = props.tabs.length;
        const next = {ArrowRight:(i+1)%count,ArrowLeft:(i+count-1)%count,Home:0,End:count-1}[e.key];
        if (next === undefined) return;
        e.preventDefault();
        const child = props.tabs[next].child;
        setActive(child);
        document.getElementById(group+child)?.focus();
      }}>{legacy ? t(('chat.results.'+tab.title) as Parameters<typeof t>[0]) : tab.title}</button>;
  })}</div><div role="tabpanel" id={group+'-panel'} aria-labelledby={group+active.child}>
    {buildChild(active.child)}</div></>;
});
const resultsText = createComponentImplementation({name:'ResultsText',schema:TextApi.schema},({props}) => {
  const scope = useContext(SourceContext);
  const {t} = useTranslation();
  if (!scope) return null;
  const sources = scope.surface.sources ?? [];
  const count = scope.surface.progress ?? {read:sources.length};
  return props.text === 'summary' ? <div><strong>{t('chat.results.read')} · {count.read}{count.total ? ' / '+count.total : ''}</strong>
    <ul>{sources.map(source => <li key={source.id}>{source.title}</li>)}</ul></div> :
    <div>{scope.surface.fields?.length ? scope.surface.fields.map(field => <section key={field}><strong>{field}</strong>
      <dl>{sources.map(source => <React.Fragment key={source.id}><dt>{source.title}</dt><dd>{source.facts?.[field] ?? scope.unknown}</dd></React.Fragment>)}</dl></section>) : scope.unknown}</div>;
});
const catalog = new Catalog<ReactCatalogComponent>(chatCatalogId, '1.0', [text, column, button, sourceList, sourceReference, mediaReference, reviewField, questionForm, row, list, card, tabs, resultsText], []);

interface Props {
  presentation: ChatSurface;
  active: boolean;
  selected: string[];
  toggle(id:string):void;
  labels:{evidence:string;open:string;unknown:string;revise:string;masked:string};
  onAction(action: ChatSurfaceAction): void;
}

export default function ChatSurfaceView({ presentation, active, onAction, selected, toggle, labels }: Props) {
  const listener = useRef(onAction);
  const enabled = useRef(active);
  listener.current = onAction;
  enabled.current = active;
  const [model, setModel] = useState<SurfaceModel<ReactCatalogComponent>>();
  const [failed, setFailed] = useState(false);
  const session = useRef<{processor: MessageProcessor<ReactCatalogComponent>; applied: string[] } | null>(null);

  useEffect(() => {
    const processor = new MessageProcessor<ReactCatalogComponent>([catalog], action => {
      if (enabled.current && ActionMessageSchema.safeParse({ version:'1.0', action }).success) listener.current(action);
    });
    session.current = { processor, applied: [] };
    return () => { processor.dispose(); session.current = null; };
  }, [presentation.id]);

  useEffect(() => {
    const state = session.current;
    if (!state) return;
    try {
      const encoded = presentation.messages.map(message => JSON.stringify(message));
      if (state.applied.some((value, i) => encoded[i] !== value)) throw new Error('Replaced surface history');
      for (const message of presentation.messages.slice(state.applied.length)) {
        if (!allowsChatEnvelope(presentation.id, message)) throw new Error('Outside chat catalog');
        const parsed = AgentToRendererMessageSchema.parse(message);
        if (state.processor.processMessagesWithErrors(parsed).length) throw new Error('Rejected surface');
      }
      state.applied = encoded;
      setModel(state.processor.getSurfaces().get(presentation.id));
      setFailed(false);
    } catch { setFailed(true); setModel(undefined); }
  }, [presentation]);

  if (failed) return <p>{presentation.fallback}</p>;
  if (!model) return null;
  return <section data-chat-surface={presentation.id}>
    <SourceContext.Provider value={{surface:presentation,selected,toggle,...labels}}><ActiveContext.Provider value={active}><A2uiSurface surface={model}/></ActiveContext.Provider></SourceContext.Provider>
  </section>;
}
