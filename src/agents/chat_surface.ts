import { bindQuestionFields, formatFormAnswer, formCompositionSchema, type FormValues, type QuestionField } from './question_form';
/** Local A2UI catalog. Every surface belongs to one assistant turn. */
export const chatCatalogId = 'urn:oyvyo:chat:1';
// Bound renderer work by payload size across all layouts, regardless of the number of tabs.
export const chatPresentationBytes = 64 * 1024;
function fitsPresentationBudget(value:unknown):boolean {
  try {return new TextEncoder().encode(JSON.stringify(value)).byteLength <= chatPresentationBytes;}
  catch {return false;}
}

export interface ChatSurface {
  id: string;
  fallback: string;
  form?: QuestionField[];
  formComponentId?: string;
  followup?: boolean;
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
const componentId = {type:'string',pattern:'^[A-Za-z][A-Za-z0-9_]{0,47}$'};
function nodeSchema(types:string[], properties:Record<string,unknown>) {
  return {type:'object',additionalProperties:false,required:['id','component',...Object.keys(properties)],
    properties:{id:componentId,component:{type:'string',enum:types},...properties}};
}
const tabSchema = {type:'object',additionalProperties:false,required:['title','child'],
  properties:{title:{type:'string',minLength:1,maxLength:180},child:componentId}};
export const questionCompositionSchema = {
  type:'object',additionalProperties:false,required:['components','fields'],
  properties:{fields:{anyOf:[formCompositionSchema,{type:'null'}]},components:{type:['array','null'],items:{anyOf:[
    nodeSchema(['Column','Row','List'],{children:{type:'array',items:componentId}}),
    nodeSchema(['Card','Button'],{child:componentId}),
    nodeSchema(['Text','MediaReference','SourceReference','ResultsText'],{text:{type:'string'}}),
    nodeSchema(['Tabs'],{tabs:{type:'array',minItems:1,items:tabSchema}}),
    nodeSchema(['QuestionForm','SourceList'],{}),
  ]}}},
};
export const chatCompositionInstructions = 'Optionally design the chat presentation using a tree with id root and each child used once. Choose Row, Column, List (children), Card or Button (child), Tabs (tabs with title and child), or Text (text). Use null for unused fields or components. Choose the layout, titles and number of sections to suit this user. Buttons send their visible Text label as a user reply. For requested public inputs use fields and optionally place a QuestionForm node. Include button labels, field labels, options and stated bounds in the public reply. For supplied evidence you may place a SourceList, SourceReference or MediaReference (text is the supplied id), or ResultsText (text is summary or differences).';
export const optionalPresentation = {anyOf:[questionCompositionSchema,{type:'null'}]};
export const conversationReplySchema = {type:'object',additionalProperties:false,required:['reply','presentation'],
  properties:{reply:{type:'string'},presentation:optionalPresentation}};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
const idPattern = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
function validTabs(value:unknown): value is {title:string;child:string}[] {
  return Array.isArray(value) && value.length > 0 &&
    value.every(tab => record(tab) && Object.keys(tab).length === 2 && typeof tab.title === 'string' &&
      tab.title.trim().length > 0 && tab.title.length <= 180 && typeof tab.child === 'string' && idPattern.test(tab.child)) &&
    new Set(value.map(tab => tab.child)).size === value.length;
}

/** Keep only host-issued references in their typed slots. Everything displayed as prose stays sanitized. */
export function sanitizeEvidencePresentation(raw:unknown, sanitize:(value:unknown)=>unknown, sources:ComparisonSource[]) {
  const clean = sanitize(raw);
  if (!record(clean) || !record(raw) || !Array.isArray(raw.components) || !Array.isArray(clean.components)) return clean;
  const sourceIds = new Set(sources.map(source => source.id));
  const mediaIds = new Set(sources.flatMap(source => (source.media ?? []).map(item => item.id)));
  for (const [index,node] of raw.components.entries()) {
    const target = clean.components[index];
    if (!record(node) || !record(target) || node.component !== target.component || typeof node.text !== 'string') continue;
    if ((node.component === 'SourceReference' && sourceIds.has(node.text)) ||
        (node.component === 'MediaReference' && mediaIds.has(node.text))) target.text = node.text;
  }
  return clean;
}

export async function composeChatSurface(id:string, fallback:string, design:unknown,
    mode:'question'|'reply'|'evidence', sources?:ComparisonSource[]):Promise<ChatSurface|undefined> {
  if (!record(design) || Object.keys(design).some(key => !['fields','components'].includes(key))) return;
  const form = design.fields == null ? undefined : bindQuestionFields(fallback,design.fields);
  if (design.fields != null && (!form || mode === 'evidence')) return;
  const input = design.components ?? (form ? [{id:'root',component:'QuestionForm'}] : undefined);
  if (!Array.isArray(input) || !input.length || !fitsPresentationBudget(design)) return;
  const nodes = new Map<string, Record<string, unknown>>();
  for (const node of input) {
    if (!record(node) || typeof node.id !== 'string' || !idPattern.test(node.id) || nodes.has(node.id)) return;
    nodes.set(node.id,node);
  }
  const visited = new Set<string>();
  const answers:Record<string,string> = Object.create(null);
  const components:Record<string,unknown>[] = [];
  let formComponentId:string|undefined;
  function visit(key:string,depth = 0):boolean {
    const node = nodes.get(key);
    if (!node || visited.has(key) || depth > 64) return false;
    visited.add(key);
    let wire = node;
    switch (node.component) {
      case 'Column': case 'Row': case 'List':
        if (!Array.isArray(node.children) || !node.children.every(child => typeof child === 'string' && visit(child,depth+1))) return false;
        break;
      case 'Card':
        if (typeof node.child !== 'string' || !visit(node.child,depth+1)) return false;
        break;
      case 'Tabs':
        if (!validTabs(node.tabs) || !node.tabs.every(tab => visit(tab.child,depth+1))) return false;
        break;
      case 'Text':
        if (typeof node.text !== 'string' || !node.text.trim()) return false;
        break;
      case 'Button': {
        if (mode === 'evidence' || Object.keys(node).length !== 3 || typeof node.child !== 'string' || !visit(node.child,depth+1)) return false;
        const label = nodes.get(node.child);
        if (label?.component !== 'Text' || typeof label.text !== 'string' || label.text.length > 180 || !fallback.includes(label.text)) return false;
        answers[key] = label.text;
        wire = {...node,action:{event:{name:'answer'}}};
        break;
      }
      case 'QuestionForm':
        if (!form || formComponentId || Object.keys(node).length !== 2) return false;
        formComponentId = key;
        wire = {...node,text:key};
        break;
      case 'SourceList':
        if (!sources?.length || Object.keys(node).length !== 2) return false;
        wire = {...node,text:key};
        break;
      case 'SourceReference':
        if (!sources?.some(source => source.id === node.text)) return false;
        break;
      case 'MediaReference':
        if (!sources?.some(source => source.media?.some(media => media.id === node.text))) return false;
        break;
      case 'ResultsText':
        if (!sources?.length) return false;
        break;
      default: return false;
    }
    components.push(wire);
    return true;
  }
  if (!visit('root') || visited.size !== nodes.size || (form && !formComponentId)) return;
  const interactive = Boolean(form || Object.keys(answers).length);
  if (mode === 'question' && !interactive) return;
  const messages = [{version:'1.0',createSurface:{surfaceId:id,catalogId:chatCatalogId}},
    {version:'1.0',updateComponents:{surfaceId:id,components}}];
  const {AgentToRendererMessageSchema} = await import('@a2ui/web_core/v1_0');
  if (!messages.every(message => allowsChatEnvelope(id,message) && AgentToRendererMessageSchema.safeParse(message).success)) return;
  return {id,fallback,messages,answers,form,formComponentId,sources,followup:mode === 'reply' && interactive};
}

export function composeQuestionSurface(id:string,question:string,design:unknown) {
  return composeChatSurface(id,question,design,'question');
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
  if (action.name === 'submitForm' && action.sourceComponentId === (surface.formComponentId ?? 'root') && surface.form && Object.keys(action.context).length === 1) {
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
  if (operation !== 'updateComponents' || !keys('components') || !Array.isArray(data.components) || !fitsPresentationBudget(data.components)) return false;
  return data.components.every(node => {
    if (!record(node) || typeof node.id !== 'string' || !idPattern.test(node.id)) return false;
    if (node.component === 'QuestionForm' || node.component === 'SourceList') return Object.keys(node).length === 3 && node.text === node.id;
    if (node.component === 'ReviewField') return Object.keys(node).length === 3 && node.text === node.id;
    if (node.component === 'SourceReference' || node.component === 'MediaReference') return Object.keys(node).length === 3 && typeof node.text === 'string' && /^[a-f0-9-]{36}$/.test(node.text);
    if (node.component === 'Text' && Object.keys(node).length === 3) return (typeof node.text === 'string' && node.text.length <= 2048) ||
      (record(node.text) && Object.keys(node.text).length === 1 && safePath(node.text['@path']));
    if (node.component === 'Tabs') return Object.keys(node).length === 3 && validTabs(node.tabs);
    if (node.component === 'ResultsText') return Object.keys(node).length === 3 && ['summary','differences'].includes(String(node.text));
    if (node.component === 'Card') return Object.keys(node).length === 3 && typeof node.child === 'string' && idPattern.test(node.child);
    if (['Column','Row','List'].includes(String(node.component)) && Object.keys(node).length === 3) return Array.isArray(node.children) &&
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
  const current = {...prior,...source, id:prior?.id ?? source.id};
  const sources = [current, ...previous.filter(item => item.id !== current.id)].sort((a,b) =>
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  if (sources.length > 12) return;
  surface.sources = sources;
  if (!previous.length) surface.messages.push({version:'1.0',updateComponents:{surfaceId:surface.id,
    components:[{id:'root',component:'Column',children:['coverage','criteria','items']},
      {id:'coverage',component:'ResultsText',text:'summary'},{id:'criteria',component:'ResultsText',text:'differences'},
      {id:'items',component:'SourceList',text:'items'}]}});
}

export function selectedComparisonSources(messages: {surface?:ChatSurface}[], selection: SourceSelection): ComparisonSource[] | undefined {
  const surface = messages.find(message => message.surface?.id === selection.surfaceId)?.surface;
  if (!surface?.sources || !selection.ids.length || selection.ids.length > 12 || new Set(selection.ids).size !== selection.ids.length) return;
  const selected = surface.sources.filter(source => selection.ids.includes(source.id));
  return selected.length === selection.ids.length ? selected : undefined;
}

export const comparisonFactsSchema = {type:'object',additionalProperties:false,required:['fields','facts','presentation'],properties:{
  presentation:optionalPresentation,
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
