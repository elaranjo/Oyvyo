import { describe, expect, it } from 'vitest';
import { targetIsActionable } from '../ai/actionability';

function fixture() {
  const attributes: Record<string, string> = {};
  const rect = { x: 20, y: 20, width: 100, height: 30 };
  const style = { display: 'block', visibility: 'visible', opacity: '1' };
  let hit: unknown;
  const root = { nodeType: 9, elementFromPoint: () => hit };
  const view: any = { innerWidth: 800, innerHeight: 600, getComputedStyle: () => style };
  view.top = view;
  const element: any = { isConnected: true, innerText: '', value: 'public', tagName: 'INPUT', type: 'text', parentElement: null,
    ownerDocument: { defaultView: view }, matches: () => false, readOnly: false,
    hasAttribute: (name: string) => name in attributes, getAttribute: (name: string) => attributes[name] ?? null,
    getBoundingClientRect: () => rect, getRootNode: () => root, contains: (node: unknown) => node === element };
  hit = element;
  const target = { el: element, rect: { ...rect }, text: '', value: 'public' };
  return { element, target, attributes, rect, style, view, hit: (value:unknown)=>{hit=value;}, root, cover: () => { hit = { contains: () => true }; }, point: { x: 70, y: 35 } };
}

describe('current target actionability', () => {
  it('invalidates the selected anchor when its destination or accessible label changes', () => {
    const f = fixture();
    f.element.tagName = 'A';
    f.element.href = 'https://example.org/edition-a';
    const target = { ...f.target, href: f.element.href, label: null };
    expect(targetIsActionable(target, f.point, 'click')).toBe(true);
    f.element.href = 'https://example.org/edition-b';
    expect(targetIsActionable(target, f.point, 'click')).toBe(false);
    f.element.href = target.href;
    f.attributes['aria-label'] = 'Other edition';
    expect(targetIsActionable(target, f.point, 'click')).toBe(false);
  });

  it('accepts an unchanged reachable editable control', () => {
    const f = fixture();
    expect(targetIsActionable(f.target, f.point, 'text')).toBe(true);
  });
  it.each(['covered', 'detached', 'moved', 'value', 'inert', 'aria-disabled', 'hidden', 'transparent', 'offscreen'])('rejects %s without selecting another control', reason => {
    const f = fixture();
    if (reason === 'covered') f.cover();
    if (reason === 'detached') f.element.isConnected = false;
    if (reason === 'moved') f.rect.x += 10;
    if (reason === 'value') f.element.value = 'changed';
    if (reason === 'inert') f.attributes.inert = '';
    if (reason === 'aria-disabled') f.attributes['aria-disabled'] = 'true';
    if (reason === 'hidden') f.style.visibility = 'hidden';
    if (reason === 'transparent') f.style.opacity = '0';
    if (reason === 'offscreen') f.view.innerWidth = 50;
    expect(targetIsActionable(f.target, f.point, 'click')).toBe(false);
  });
  it('keeps readonly calendars clickable while rejecting text and select operations', () => {
    const f = fixture(); f.element.readOnly = true;
    expect(targetIsActionable(f.target, f.point, 'click')).toBe(true);
    expect(targetIsActionable(f.target, f.point, 'text')).toBe(false);
    expect(targetIsActionable(f.target, f.point, 'select')).toBe(false);
  });
  it('does not mistake role=textbox for an editable surface', () => {
    const f = fixture(); f.element.tagName = 'DIV'; f.attributes.role = 'textbox';
    expect(targetIsActionable(f.target, f.point, 'text')).toBe(false);
    f.element.isContentEditable = true;
    expect(targetIsActionable(f.target, f.point, 'text')).toBe(true);
  });
  it.each(['button','input','anchor','select','role','role-tokens','onclick','focusable','editable'] as const)('refuses independent nested %s rather than treating containment as authorization',kind=>{
    const f=fixture(),attrs:Record<string,string>={};
    const nativeTags:Record<string,string>={button:'BUTTON',input:'INPUT',anchor:'A',select:'SELECT'};
    const tag=nativeTags[kind]??'SPAN';
    if(kind==='anchor')attrs.href='#fixture';if(kind==='role')attrs.role='button';if(kind==='role-tokens')attrs.role='unknown button';
    if(kind==='onclick')attrs.onclick='fixture';if(kind==='focusable')attrs.tabindex='0';if(kind==='editable')attrs.contenteditable='';
    const child={tagName:tag,parentElement:f.element,getRootNode:()=>f.root,hasAttribute:(n:string)=>n in attrs,getAttribute:(n:string)=>attrs[n]??null};
    f.element.contains=()=>true;f.hit(child);expect(targetIsActionable(f.target,f.point,'click')).toBe(false);
  });
  it('permits decorative descendants that bubble to the original control',()=>{
    const f=fixture();f.hit({tagName:'SPAN',parentElement:f.element,getRootNode:()=>f.root,hasAttribute:()=>false,getAttribute:()=>null});
    expect(targetIsActionable(f.target,f.point,'click')).toBe(true);
  });
  it.each([false,true])('checks descendants inside open shadow roots (independent=%s)',independent=>{
    const f=fixture();const shadow={nodeType:11,host:f.element,elementFromPoint:()=>child};
    const child={tagName:independent?'BUTTON':'SPAN',parentElement:null,getRootNode:()=>shadow,hasAttribute:()=>false,getAttribute:()=>null};
    f.element.shadowRoot=shadow;expect(targetIsActionable(f.target,f.point,'click')).toBe(!independent);
  });
  it('does not treat the authorized inner control as a substitute while validating its containing shadow host',()=>{
    const f=fixture();const host:any={tagName:'DIV',ownerDocument:f.element.ownerDocument,parentElement:null,
      hasAttribute:()=>false,getAttribute:()=>null,getRootNode:()=>f.root};
    const shadow={nodeType:11,host,elementFromPoint:()=>f.element};host.shadowRoot=shadow;
    f.element.getRootNode=()=>shadow;f.hit(host);
    expect(targetIsActionable(f.target,f.point,'text')).toBe(true);
  });
});
