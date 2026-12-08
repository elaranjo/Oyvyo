import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { A2uiSurface, createComponentImplementation, type ReactCatalogComponent } from '@a2ui/react';
import { ButtonApi, ColumnApi, TextApi } from '@a2ui/web_core/catalogs/basic/v1';
import { Catalog, MessageProcessor, AgentToRendererMessageSchema, ActionMessageSchema,
  type SurfaceModel } from '@a2ui/web_core/v1_0';
import { allowsChatEnvelope, chatCatalogId, type ChatSurface, type ChatSurfaceAction } from '../../agents/chat_surface.js';

const text = createComponentImplementation(TextApi, ({ props }) => <span>{props.text}</span>);
const column = createComponentImplementation(ColumnApi, ({ props, buildChild }) =>
  <div className="chat-surface-column">{Array.isArray(props.children) && props.children.map(child => {
    const id = typeof child === 'string' ? child : child.id;
    const path = typeof child === 'string' ? undefined : child.basePath;
    return <React.Fragment key={path ?? id}>{buildChild(id, path)}</React.Fragment>;
  })}</div>);
const button = createComponentImplementation(ButtonApi, ({ props, buildChild, accessibilityRef }) =>
  <button type="button" className="btn btn-secondary" ref={accessibilityRef} onClick={() => void props.action()}>
    {buildChild(props.child)}
  </button>);
const SourceContext = createContext<{surface:ChatSurface; selected:string[]; toggle(id:string):void;
  evidence:string; open:string; unknown:string; revise:string; masked:string} | undefined>(undefined);
const sourceReference = createComponentImplementation({name:'SourceReference',schema:TextApi.schema}, ({props}) => {
  const scope = useContext(SourceContext);
  const item = scope?.surface.sources?.find(source => source.id === props.text);
  if (!scope || !item) return null;
  return <article className="chat-comparison-source">
    <label><input type="checkbox" checked={scope.selected.includes(item.id)} onChange={() => scope.toggle(item.id)}/>{item.title}</label>
    {scope.surface.fields?.map(field => <div key={field}><strong>{field}</strong> {item.facts?.[field] ?? scope.unknown}</div>)}
    <details><summary>{scope.evidence}</summary><blockquote>{item.excerpt}</blockquote>
      <button type="button" className="btn btn-secondary" onClick={() => void window.electronBrowser?.createTab(item.url,{activation:'background'})}>{scope.open} · {new URL(item.url).hostname}</button>
    </details>
  </article>;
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
const catalog = new Catalog<ReactCatalogComponent>(chatCatalogId, '1.0', [text, column, button, sourceReference, reviewField], []);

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
    <SourceContext.Provider value={{surface:presentation,selected,toggle,...labels}}><fieldset disabled={!active && !presentation.sources?.length} style={{border:0, margin:0, padding:0}}><A2uiSurface surface={model}/></fieldset></SourceContext.Provider>
  </section>;
}
