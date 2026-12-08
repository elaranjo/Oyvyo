import {it,expect} from 'vitest';
import {submissionSummary} from '../agents/submission_review';

it('shows baseline, destination, changed, added and removed fields by identity and masks private pairs',()=>{
  const first = {destination:'https://school.test',fields:[{label:'Turma',value:'Manhã'},{label:'ID'},{label:'Dias',value:'terça'}]};
  expect(submissionSummary(first,undefined,'pt-BR')).toContain('Turma · Manhã');
  const next = {destination:'https://other.test',fields:[{label:'ID',value:'never-visible'},{label:'Turma',value:'Noite'},{label:'Cidade',value:'Recife'}]};
  const summary = submissionSummary(next,first,'pt-BR');
  expect(summary).toContain('https://school.test → https://other.test');
  expect(summary).toContain('Turma · Manhã → Noite');
  expect(summary).toContain('Adicionado · Cidade · Recife');
  expect(summary).toContain('Removido · Dias · terça');
  expect(summary).not.toContain('never-visible');
  expect(submissionSummary({...first,fields:first.fields.slice().reverse()},first,'pt-BR')).not.toMatch(/Adicionado|Removido|→/);
});
