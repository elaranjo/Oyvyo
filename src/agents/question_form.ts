import { z } from 'zod';

const label = z.string().trim().min(1).max(120);
const common = {label, required:z.boolean()};
const choice = { ...common, options:z.array(label).min(2).max(16) };
const number = { ...common, min:z.number(), max:z.number() };
const definition = z.discriminatedUnion('kind', [
  z.strictObject({...common,kind:z.literal('text')}),
  z.strictObject({...common,kind:z.literal('checkbox')}),
  z.strictObject({...choice,kind:z.literal('single')}),
  z.strictObject({...choice,kind:z.literal('multiple')}),
  z.strictObject({...common,kind:z.literal('date')}),
  z.strictObject({...common,kind:z.literal('time')}),
  z.strictObject({...number,kind:z.literal('number')}),
  z.strictObject({...number,kind:z.literal('range')}),
]);
const fieldsSchema = z.array(definition).min(1).max(12);
// Field kinds are mutually exclusive. anyOf also works with strict-output providers.
const fieldsJson = z.toJSONSchema(fieldsSchema);
export const formCompositionSchema = {type:'array',minItems:1,maxItems:12,
  items:{anyOf:(fieldsJson.items as {oneOf:unknown[]}).oneOf}};
export type QuestionField = z.infer<typeof definition> & {id:string};
export type FieldValue = string | number | boolean | string[];
export type FormValues = Record<string,FieldValue>;

export function bindQuestionFields(question:string, design:unknown): QuestionField[] | undefined {
  const parsed = fieldsSchema.safeParse(design);
  if (!parsed.success) return;
  const fields = parsed.data;
  if (new Set(fields.map(field => field.label)).size !== fields.length) return;
  for (const field of fields) {
    if (!question.includes(field.label)) return;
    if ('options' in field && (new Set(field.options).size !== field.options.length ||
        field.options.some(option => !question.includes(option)))) return;
    if ('min' in field && (field.min > field.max || ![field.min,field.max].every(n => question.includes(String(n))))) return;
  }
  return fields.map((field,i) => ({...field,id:'field_'+i}));
}

export function validFieldValue(field:QuestionField, value:unknown): value is FieldValue {
  switch (field.kind) {
    case 'checkbox': return typeof value === 'boolean';
    case 'text': return typeof value === 'string' && !!value.trim() && value.length <= 240 && Array.from(value).every(character => character.charCodeAt(0) >= 32);
    case 'date': {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(value+'T00:00:00Z');
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
    }
    case 'time': return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
    case 'single': return field.options.some((_,i) => value === 'option_'+i);
    case 'multiple': return Array.isArray(value) && (!field.required || value.length > 0) &&
      value.length <= field.options.length && new Set(value).size === value.length &&
      value.every(id => field.options.some((_,i) => id === 'option_'+i));
    case 'number': case 'range': return typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max;
  }
}

export function formatFormAnswer(fields:QuestionField[], values:unknown): string | undefined {
  if (!values || typeof values !== 'object' || Array.isArray(values) ||
      Object.keys(values).some(id => !fields.some(field => field.id === id))) return;
  const lines:string[] = [];
  for (const field of fields) {
    if (!Object.hasOwn(values,field.id) && !field.required) continue;
    const value = (values as Record<string,unknown>)[field.id];
    if (!validFieldValue(field,value)) return;
    const display = 'options' in field ? [value].flat().map(id => field.options[Number(String(id).slice(7))]).join(', ') : String(value);
    lines.push(field.label + ' = ' + display);
  }
  return lines.length ? lines.join('\n') : undefined;
}

/** Only accept an interpretation backed by a passage of the current public reply. */
export function extractFormValues(fields:QuestionField[], message:string, response:unknown): FormValues {
  const result:FormValues = {};
  if (!Array.isArray(response) || response.length > fields.length) return result;
  for (const item of response) {
    if (!item || typeof item !== 'object' || typeof item.quote !== 'string' || !item.quote.trim() || !message.includes(item.quote)) continue;
    const field = fields.find(field => field.id === item.id);
    if (!field) continue;
    let value:unknown = item.value;
    if (field.kind === 'text' && (typeof value !== 'string' || !item.quote.includes(value))) continue;
    if ('options' in field) {
      const ids = (Array.isArray(value) ? value : [value]).map(option => 'option_'+field.options.indexOf(option));
      value = field.kind === 'multiple' ? ids : ids.length === 1 ? ids[0] : undefined;
    }
    if (validFieldValue(field,value)) result[field.id] = value;
  }
  return result;
}

export const formInterpretationSchema = {type:'object',additionalProperties:false,required:['entries','redirect'],properties:{
  redirect:{type:'boolean'},entries:{type:'array',maxItems:12,items:{type:'object',required:['id','quote','value'],additionalProperties:false,
    properties:{id:{type:'string'},quote:{type:'string'},value:{anyOf:[{type:'string'},{type:'number'},{type:'boolean'},{type:'array',items:{type:'string'}}]}}}}
}};
