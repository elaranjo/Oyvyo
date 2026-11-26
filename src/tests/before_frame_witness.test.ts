import {describe,it,expect} from 'vitest';
import {validateBeforeFrameWitness,type BeforeFrameWitness} from '../core/before_frame_witness';
const witness:BeforeFrameWitness={schema_version:1,task_id:'task',profile_id:'profile',tab_id:'tab',objective_revision:2,action_id:'action',generation:3,
  observation_fingerprint:'a'.repeat(64),image_sha256:'b'.repeat(64),capability_proof_id:'c'.repeat(64),policy_revision:'policy'};
describe('native before frame transport witness',()=>{
  it('copies the closed correlated metadata without granting effect or execution',()=>{
    const value=validateBeforeFrameWitness(witness,witness);expect(value).toEqual(witness);expect(value).not.toBe(witness);
    expect((value as any).effect).toBeUndefined();
  });
  it.each([{task_id:'foreign'},{profile_id:'foreign'},{tab_id:'foreign'},{objective_revision:1},{action_id:'foreign'},{generation:4},
    {observation_fingerprint:'d'.repeat(64)},{image_sha256:'d'.repeat(64)},{capability_proof_id:'d'.repeat(64)},{policy_revision:'revoked'},
    {schema_version:2},{permission:'allow'}])('rejects changed provenance or authority: %j',change=>{
    expect(()=>validateBeforeFrameWitness({...witness,...change},witness)).toThrow(/before-frame witness/);
  });
  it('rejects missing, invalid and partial metadata',()=>{
    expect(()=>validateBeforeFrameWitness(null,witness)).toThrow();
    const {image_sha256,...partial}=witness;expect(image_sha256).toHaveLength(64);
    expect(()=>validateBeforeFrameWitness(partial,witness)).toThrow();
    for(const change of [{generation:0},{generation:1.5},{observation_fingerprint:'bad'},{policy_revision:''}]) {
      const invalid={...witness,...change};expect(()=>validateBeforeFrameWitness(invalid,invalid)).toThrow();
    }
  });
});
