import { expect, it } from 'vitest';
import { clearRecoveryReentry, parseRecoveryReentryInput, recoveryFieldValuesMatchCatalog } from '../tools/operational_recovery_catalog';
import type { RecoveryInputCatalog } from '../core/operational_recovery_inputs';
function fixture() {
 const input={values:[] as string[],fields:[{id:'strategy',values:['PRIVATE_UI_SECRET']}],destination:{profile_id:'profile',window_id:'window',tab_id:'tab',origin:'https://example.test'}};
 const catalog:RecoveryInputCatalog={schema_version:1,selection:{profile_id:'profile',task_id:'task',objective_revision:1,revision:2,record_sha256:'a'.repeat(64)},availability:'available',fields:[{id:'objective',text:'Public objective',needs_user_input:false},{id:'strategy',text:'Use [redacted]',needs_user_input:true}]};
 return{input,catalog};
}
it('copies complete-field transit values and clears nested arrays independently of its source',()=>{
 const f=fixture(),parsed=parseRecoveryReentryInput(f.input)!;expect(parsed).toEqual(f.input);expect(recoveryFieldValuesMatchCatalog(parsed.fields!,f.catalog)).toBe(true);
 clearRecoveryReentry(f.input);expect(f.input.fields[0].values).toEqual(['']);expect(parsed.fields![0].values).toEqual(['PRIVATE_UI_SECRET']);clearRecoveryReentry(parsed);expect(parsed.fields![0].values).toEqual(['']);
});
it.each(['mixed','no-fields','sparse-fields','sparse-values','empty','large','duplicate','extra-key','unknown-key','wrong-destination','distinct-limit','byte-limit'])('rejects %s complete-field input',mode=>{
 const f=fixture();const input:any=f.input;
 if(mode==='mixed')input.values=['AMBIGUOUS'];if(mode==='no-fields')input.fields=[];if(mode==='sparse-fields')delete input.fields[0];if(mode==='sparse-values')delete input.fields[0].values[0];
 if(mode==='empty')input.fields[0].values=[''];if(mode==='large')input.fields[0].values=['x'.repeat(4097)];if(mode==='duplicate')input.fields.push({...input.fields[0]});
 if(mode==='extra-key')input.fields[0].text='Changed public text';if(mode==='unknown-key')input.profile='other';if(mode==='wrong-destination')input.destination.origin='https://example.test/path';
 if(mode==='distinct-limit')input.fields[0].values=Array.from({length:33},(_,i)=>`value-${i}`);if(mode==='byte-limit')input.fields[0].values=Array.from({length:65},()=> 'x'.repeat(4096));
 expect(parseRecoveryReentryInput(input)).toBeNull();clearRecoveryReentry(input);expect(input.fields.every((field:any)=>!field||field.values.every((value:string)=>value===''))).toBe(true);
});
it.each(['id','order','missing','slots','legacy','public'])('rejects %s mismatch against current source',mode=>{
 const f=fixture();if(mode==='id')f.input.fields[0].id='objective';if(mode==='order'){f.catalog.fields.push({id:'next_requirement:missing_delivery',text:'Need [redacted]',needs_user_input:true});f.input.fields.unshift({id:'next_requirement:missing_delivery',values:['OTHER']});}
 if(mode==='missing')f.input.fields=[];if(mode==='slots')f.input.fields[0].values.push('EXTRA');if(mode==='legacy')f.catalog.availability='legacy_coverage_unavailable';if(mode==='public')f.catalog.fields[1].needs_user_input=false;
 expect(recoveryFieldValuesMatchCatalog(f.input.fields,f.catalog)).toBe(false);
});
