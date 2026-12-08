import { bindQuestionFields, formatFormAnswer, formCompositionSchema, type FormValues, type QuestionField } from './question_form';
/** Local A2UI catalog. Every surface belongs to one assistant turn. */
export const chatCatalogId = 'urn:oyvyo:chat:1';

export interface ChatSurface {
  id: string;
  fallback: string;
  form?: QuestionField[];
  formDraft?:FormValues;
  review?: Record<string,{label:string;value?:string}>;
  sources?: ComparisonSource[];
  progress?: {read:number;total?:number};
  fields?: string[];
  messages: Record<string, unknown>[];
  /** User-visible replies supplied by the host for the current interaction. */
  answers?: Record<string, string>;
}

export interface ChatSurfaceAction {
  name: string;
  surfaceId: string;
  sourceComponentId: string;
  timestamp: string;
  context: Record<string, unknown>;
}

/** The model composes this subset of the catalog. The host binds replies and mints IDs. */
export const questionCompositionSchema = {
  type: 'object', additionalProperties: false, oneOf:[{required:['components']},{required:['fields']}],
  properties: {fields:formCompositionSchema, components: { type:'array', maxItems:24, items:{ anyOf:[
    {type:'object', required:['id','component','children'], additionalProperties:false,
      properties:{id:{type:'string'},component:{const:'Column'},children:{type:'array',items:{type:'string'}}}},
    {type:'object', required:['id','component','text'], additionalProperties:false,
      properties:{id:{type:'string'},component:{const:'Text'},text:{type:'string'}}},
    {type:'object', required:['id','component','child'], additionalProperties:false,
      properties:{id:{type:'string'},component:{const:'Button'},child:{type:'string'}}},
  ]}}},
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
const idPattern = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;

/** Compile quoted public choices into the pinned wire protocol. No executable model properties pass through. */
export async function composeQuestionSurface(id: string, question: string, design: unknown): Promise<ChatSurface | undefined> {
  if (record(design) && Object.keys(design).length === 1 && 'fields' in design) {
    const form = bindQuestionFields(question,design.fields);
    if (!form) return;
    return {id, fallback:question, form, messages:[
      {version:'1.0',createSurface:{surfaceId:id,catalogId:chatCatalogId}},
      {version:'1.0',updateComponents:{surfaceId:id,components:[{id:'root',component:'QuestionForm',text:'root'}]}},
    ]};
  }
  if (!record(design) || Object.keys(design).length !== 1 || !Array.isArray(design.components) ||
      !design.components.length || design.components.length > 24) return;
  const nodes = new Map<string, Record<string, unknown>>();
  for (const node of design.components) {
    if (!record(node) || typeof node.id !== 'string' || !idPattern.test(node.id) || nodes.has(node.id) ||
        Object.keys(node).length !== 3) return;
    nodes.set(node.id, node);
  }
  const visited = new Set<string>();
  const answers: Record<string,string> = Object.create(null);
  const components: Record<string, unknown>[] = [];
  function visit(key: string): boolean {
    const node = nodes.get(key);
    if (!node || visited.has(key)) return false;
    visited.add(key);
    if (node.component === 'Column' && Array.isArray(node.children) && node.children.length &&
        node.children.every(child => typeof child === 'string' && visit(child))) {
      components.push({id:key, component:'Column', children:node.children});
    } else if (node.component === 'Text' && typeof node.text === 'string' && node.text.trim() &&
        node.text.length <= 600 && question.includes(node.text)) {
      components.push({id:key, component:'Text', text:node.text});
    } else if (node.component === 'Button' && typeof node.child === 'string' &&
        nodes.get(node.child)?.component === 'Text' && visit(node.child)) {
      const label = nodes.get(node.child)?.text;
      if (typeof label !== 'string' || label.length > 180) return false;
      answers[key] = label;
      components.push({id:key, component:'Button', child:node.child, action:{event:{name:'answer'}}});
    } else return false;
    return true;
  }
  if (!visit('root') || visited.size !== nodes.size || !Object.keys(answers).length) return;
  const messages = [{version:'1.0', createSurface:{surfaceId:id,catalogId:chatCatalogId}},
    {version:'1.0', updateComponents:{surfaceId:id, components}}];
  const { AgentToRendererMessageSchema } = await import('@a2ui/web_core/v1_0');
  if (!messages.every(message => allowsChatEnvelope(id,message) && AgentToRendererMessageSchema.safeParse(message).success)) return;
  return {id, fallback:question, messages, answers};
}

/** A live runtime offer can be presented synchronously, even with a model offline. */
export function hostChoiceSurface(id:string, question:string, labels:string[]):ChatSurface {
  const answers:Record<string,string> = {};
  const components:Record<string,unknown>[] = [{id:'root',component:'Column',children:labels.map((_,i) => 'choice_'+i)}];
  labels.forEach((text,i) => {
    const key = 'choice_'+i;
    answers[key] = text;
    components.push({id:key,component:'Button',child:'label_'+i,action:{event:{name:'answer'}}},
      {id:'label_'+i,component:'Text',text});
  });
  return {id,fallback:question,answers,messages:[{version:'1.0',createSurface:{surfaceId:id,catalogId:chatCatalogId}},
    {version:'1.0',updateComponents:{surfaceId:id,components}}]};
}

export async function readSurfaceAnswer(surface: ChatSurface | undefined, envelope: unknown): Promise<string | undefined> {
  if (!surface || !record(envelope) || !record(envelope.action) || envelope.action.surfaceId !== surface.id) return;
  const {ActionMessageSchema} = await import('@a2ui/web_core/v1_0');
  const result = ActionMessageSchema.safeParse(envelope);
  if (!result.success) return;
  const {action} = result.data;
  if (action.name === 'submitForm' && action.sourceComponentId === 'root' && surface.form && Object.keys(action.context).length === 1) {
    return formatFormAnswer(surface.form,action.context.values);
  }
  if (action.name === 'revise' && surface.review && Object.hasOwn(surface.review,action.sourceComponentId)) {
    const field = surface.review[action.sourceComponentId];
    const value = action.context.value;
    if (field.value === undefined || Object.keys(action.context).length !== 1 || typeof value !== 'string' || !value.trim() ||
        value.length > 240 || /[\x00-\x1f]/.test(value)) return;
    return field.label + ' = ' + value.trim();
  }
  if (action.name !== 'answer' || Object.keys(action.context).length || !surface.answers || !Object.hasOwn(surface.answers, action.sourceComponentId)) return;
  return surface.answers[action.sourceComponentId];
}

/** Filter wire capabilities before asking the official processor to resolve anything. */
export function allowsChatEnvelope(id: string, envelope: unknown): boolean {
  if (!record(envelope) || envelope.version !== '1.0' || Object.keys(envelope).length !== 2) return false;
  const operation = Object.keys(envelope).find(key => key !== 'version')!;
  const data = envelope[operation];
  if (!record(data) || data.surfaceId !== id) return false;
  const keys = (...allowed: string[]) => Object.keys(data).every(key => key === 'surfaceId' || allowed.includes(key));
  const safePath = (path: unknown) => typeof path === 'string' && /^\/(?:[a-zA-Z0-9_-]{1,64})?$/.test(path) &&
    !['/__proto__','/constructor','/prototype'].includes(path);
  if (operation === 'createSurface') return keys('catalogId') && data.catalogId === chatCatalogId;
  if (operation === 'deleteSurface') return keys();
  if (operation === 'updateDataModel') return keys('path','value') && safePath(data.path) && typeof data.value === 'string' && data.value.length <= 2048;
  if (operation !== 'updateComponents' || !keys('components') || !Array.isArray(data.components) || data.components.length > 96) return false;
  return data.components.every(node => {
    if (!record(node) || typeof node.id !== 'string' || !idPattern.test(node.id)) return false;
    if (node.component === 'QuestionForm') return Object.keys(node).length === 3 && node.id === 'root' && node.text === 'root';
    if (node.component === 'ReviewField') return Object.keys(node).length === 3 && node.text === node.id;
    if (node.component === 'SourceReference') return Object.keys(node).length === 3 && typeof node.text === 'string' && /^[a-f0-9-]{36}$/.test(node.text);
    if (node.component === 'Text' && Object.keys(node).length === 3) return (typeof node.text === 'string' && node.text.length <= 2048) ||
      (record(node.text) && Object.keys(node.text).length === 1 && safePath(node.text['@path']));
    if (node.component === 'Tabs') return Object.keys(node).length === 3 && Array.isArray(node.tabs) && node.tabs.length === 3 &&
      node.tabs.every(tab => record(tab) && Object.keys(tab).length === 2 && typeof tab.child === 'string' && idPattern.test(tab.child) &&
        ['summary','differences','sources'].includes(String(tab.title)));
    if (node.component === 'ResultsText') return Object.keys(node).length === 3 && ['summary','differences'].includes(String(node.text));
    if (node.component === 'Card') return Object.keys(node).length === 3 && typeof node.child === 'string' && idPattern.test(node.child);
    if (['Column','Row','List'].includes(String(node.component)) && Object.keys(node).length === 3) return Array.isArray(node.children) && node.children.length <= 96 &&
      node.children.every(child => typeof child === 'string' && idPattern.test(child));
    return node.component === 'Button' && Object.keys(node).length === 4 && typeof node.child === 'string' && idPattern.test(node.child) &&
      record(node.action) && Object.keys(node.action).length === 1 && record(node.action.event) &&
      Object.keys(node.action.event).length === 1 && node.action.event.name === 'answer';
  });
}

export interface MediaCrop {x:number;y:number;width:number;height:number}
export interface ObservedMedia {kind:'image'|'audio'|'video';url:string;description:string;crop?:MediaCrop}
export interface MediaEvidence {id:string;kind:ObservedMedia['kind'];origin:string;description:string;crop?:MediaCrop}
export interface ComparisonSource { media?:MediaEvidence[]; id:string; title:string; url:string; excerpt:string; facts?:Record<string,string> }
export interface SourceSelection { surfaceId:string; ids:string[] }

export function comparisonFallback(surface:ChatSurface):string {
  return (surface.sources ?? []).map(item => [item.title+' — '+item.excerpt,item.url,
    ...(item.media ?? []).map(ref => ref.description+' · '+ref.origin)].join('\n')).join('\n');
}

/** UUIDs are minted by the host. Ordering or titles carry no identity. */
export function addComparisonSource(surface: ChatSurface, source: ComparisonSource): void {
  const previous = surface.sources ?? [];
  const prior = previous.find(item => item.url === source.url);
  const current = {...source, id:prior?.id ?? source.id};
  const sources = [current, ...previous.filter(item => item.id !== current.id)].sort((a,b) =>
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  if (sources.length > 12) return;
  surface.sources = sources;
  surface.messages.push({version:'1.0',updateComponents:{surfaceId:surface.id,components:[
    ...(!previous.length ? [
      {id:'root',component:'Tabs',tabs:[{title:'summary',child:'summaryRow'},{title:'differences',child:'differences'},{title:'sources',child:'sources'}]},
      {id:'summaryRow',component:'Row',children:['summary']},
      {id:'summary',component:'ResultsText',text:'summary'}, {id:'differences',component:'ResultsText',text:'differences'},
    ] : []),
    {id:'sources',component:'List',children:sources.map(item => 'card_'+item.id.replaceAll('-',''))},
    ...(!prior ? [{id:'card_'+current.id.replaceAll('-',''),component:'Card',child:'item_'+current.id.replaceAll('-','')},
      {id:'item_'+current.id.replaceAll('-',''),component:'SourceReference',text:current.id}] : [])]}});
}

export function selectedComparisonSources(messages: {surface?:ChatSurface}[], selection: SourceSelection): ComparisonSource[] | undefined {
  const surface = messages.find(message => message.surface?.id === selection.surfaceId)?.surface;
  if (!surface?.sources || !selection.ids.length || selection.ids.length > 12 || new Set(selection.ids).size !== selection.ids.length) return;
  const selected = surface.sources.filter(source => selection.ids.includes(source.id));
  return selected.length === selection.ids.length ? selected : undefined;
}

export const comparisonFactsSchema = {type:'object',additionalProperties:false,required:['fields','facts'],properties:{
  fields:{type:'array',maxItems:6,items:{type:'string'}},
  facts:{type:'array',maxItems:72,items:{type:'object',additionalProperties:false,required:['source','field','quote'],
    properties:{source:{type:'string'},field:{type:'string'},quote:{type:'string'}}}},
}};

export function applyComparisonFacts(surface:ChatSurface, result:unknown): void {
  if (!surface.sources || !record(result) || !Array.isArray(result.fields) || !Array.isArray(result.facts) ||
      result.facts.length > 72 || result.fields.length > 6 ||
      !result.fields.every(key => typeof key === 'string' && key.trim() && key.length <= 70 && !['__proto__','prototype','constructor'].includes(key))) return;
  surface.fields = [...new Set(result.fields)];
  for (const source of surface.sources) {
    source.facts = Object.create(null) as Record<string,string>;
    for (const fact of result.facts) {
      if (record(fact) && fact.source === source.id && typeof fact.field === 'string' && surface.fields.includes(fact.field) &&
          typeof fact.quote === 'string' && fact.quote.trim() && fact.quote.length <= 180 && source.excerpt.includes(fact.quote)) {
        source.facts[fact.field] = fact.quote;
      }
    }
  }
}

/** One accumulator per investigation. A denominator belongs only to its revision. */
export class SourceProgress {
  private seen = new Set<string>();
  private revision?:number;
  update(url:string, revision?:number, total?:number) {
    if (revision !== this.revision) { this.seen.clear(); this.revision = revision; }
    const fresh = !this.seen.has(url);
    this.seen.add(url);
    const read = this.seen.size;
    return {fresh,progress:{read,...(Number.isSafeInteger(total) && total! >= read ? {total} : {})}};
  }
}
