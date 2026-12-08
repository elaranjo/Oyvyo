import {it,expect} from 'vitest';
import {assistanceOffer} from '../core/assistance_choices';

it('projects paths only after eligible authentication and keeps required sources indispensable',()=>{
  const page = 'https://school.example/program', alternative = 'https://public.example/courses';
  const offer = (dependency:string|undefined,required:string[]) => assistanceOffer(dependency,page,['Turma A'],required,[alternative],true);
  expect(offer('authentication',[page])?.paths).toEqual(['reobserve']);
  expect(offer('authentication',[])).toEqual({source:'https://school.example',checked:['Turma A'],paths:['reobserve','public_sources','skip_source']});
  expect(offer(undefined,[])).toBeUndefined();
  expect(offer('human_decision',[])).toBeUndefined();
});
