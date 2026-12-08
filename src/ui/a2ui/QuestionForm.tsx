import React, { useId, useState } from 'react';
import { formatFormAnswer, validFieldValue, type FieldValue, type FormValues, type QuestionField } from '../../agents/question_form.js';
import { useTranslation } from '../i18n.js';

export function QuestionForm({fields, accepted, submit}: {fields:QuestionField[]; accepted?:FormValues; submit(values:FormValues):void}) {
  const {t} = useTranslation();
  const group = useId();
  const [edits,setEdits] = useState<FormValues>({});
  const [attempted,setAttempted] = useState(false);
  const values:FormValues = {...Object.fromEntries(fields.filter(f => f.kind === 'checkbox').map(f => [f.id,false])),
    ...accepted,...edits};
  for (const id of Object.keys(values)) if (values[id] === '') delete values[id];
  function edit(id:string,value:FieldValue) {
    setEdits(current => ({...current,[id]:value}));
  }
  return <form className="chat-question-form chat-review-form" noValidate onSubmit={event => {
    event.preventDefault();
    setAttempted(true);
    if (formatFormAnswer(fields,values)) submit(values);
    else {
      const missing = fields.find(f => (f.required || Object.hasOwn(values,f.id)) && !validFieldValue(f,values[f.id]));
      event.currentTarget.querySelector<HTMLInputElement>('[name="'+group+missing?.id+'"]')?.focus();
    }
  }}>
    {fields.map(field => {
      const value = values[field.id];
      const name = group+field.id;
      const invalid = attempted && (field.required || value !== undefined) && !validFieldValue(field,value);
      const attrs = {name,'aria-invalid':invalid || undefined,'aria-describedby':invalid ? name+'error' : undefined};
      return <fieldset key={field.id}><legend>{field.label}{field.required && ' *'}</legend>
        {'options' in field ? field.options.map((label,i) => {
          const id = 'option_'+i;
          const multiple = field.kind === 'multiple';
          const selected = Array.isArray(value) ? value : [];
          return <label className="chat-choice" key={id}><input {...attrs} type={multiple ? 'checkbox' : 'radio'}
            checked={multiple ? selected.includes(id) : value === id} onChange={e => edit(field.id,
              multiple ? (e.target.checked ? [...selected,id] : selected.filter(v => v !== id)) : id)}/>{label}</label>;
        }) : field.kind === 'checkbox' ? <input {...attrs} type="checkbox" aria-label={field.label}
          checked={value === true} onChange={e => edit(field.id,e.target.checked)}/> :
          'min' in field ? <>
            {field.kind === 'range' && <input type="range" aria-label={field.label} min={field.min} max={field.max}
              step="any" value={typeof value === 'number' ? value : field.min}
              onChange={e => edit(field.id,e.target.valueAsNumber)}/>}
            <input {...attrs} className="form-input" type="number" aria-label={field.label} step="any"
              required={field.required} min={field.min} max={field.max} value={typeof value === 'number' ? value : ''}
              onChange={e => edit(field.id,e.target.value === '' ? '' : e.target.valueAsNumber)}/>
            <small>{field.min} – {field.max}</small>
          </> : <input {...attrs} className="form-input" aria-label={field.label} required={field.required} type={field.kind} maxLength={240}
            value={String(value ?? '')} onChange={e => edit(field.id,e.target.value)}/>}
        {invalid && <small role="alert" id={name+'error'}>{t('chat.form.invalid')}</small>}
      </fieldset>;
    })}
    <button className="btn btn-primary" type="submit">{t('chat.form.submit')}</button>
  </form>;
}
