import type {ReviewField} from './agent_permissions';

export interface SubmissionReview {destination?:string;fields:ReviewField[]}
export function submissionSummary(current:SubmissionReview, prior:SubmissionReview|undefined, locale:string) {
  const pt = locale === 'pt-BR';
  const hidden = pt ? 'Valor privado oculto' : 'Private value hidden';
  const lines:string[] = [];
  if (current.destination) lines.push((pt ? 'Destino · ' : 'Destination · ')+
    (prior?.destination && prior.destination !== current.destination ? prior.destination+' → ' : '')+current.destination);
  const previous = new Map(prior?.fields.map(f => [f.label,f]));
  for (const item of current.fields) {
    const before = previous.get(item.label);
    previous.delete(item.label);
    if (item.value === undefined || before && before.value === undefined) lines.push(item.label+' · '+hidden);
    else if (!prior) lines.push(item.label+' · '+item.value);
    else if (!before) lines.push((pt ? 'Adicionado · ' : 'Added · ')+item.label+' · '+item.value);
    else if (item.value !== before.value) lines.push(item.label+' · '+before.value+' → '+item.value);
  }
  for (const removed of previous.values()) lines.push((pt ? 'Removido · ' : 'Removed · ')+removed.label+' · '+(removed.value ?? hidden));
  return lines.join('\n');
}
