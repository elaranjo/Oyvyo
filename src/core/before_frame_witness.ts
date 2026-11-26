/** Native transport provenance only; never an effect or authorization grant. */
export interface BeforeFrameWitness {
  schema_version: 1;
  task_id: string;
  profile_id: string;
  tab_id: string;
  objective_revision: number;
  action_id: string;
  generation: number;
  observation_fingerprint: string;
  image_sha256: string;
  capability_proof_id: string;
  policy_revision: string;
}
export function validateBeforeFrameWitness(value: unknown, expected: BeforeFrameWitness): BeforeFrameWitness {
  const invalid = (): never => { throw new Error('Invalid or foreign native before-frame witness'); };
  const fields = Object.keys(expected) as Array<keyof BeforeFrameWitness>;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 11 ||
      fields.length !== 11 || fields.some(field => !Object.hasOwn(value, field) || (value as BeforeFrameWitness)[field] !== expected[field])) return invalid();
  if (expected.schema_version !== 1 || !Number.isSafeInteger(expected.objective_revision) || expected.objective_revision < 1 ||
      !Number.isSafeInteger(expected.generation) || expected.generation < 1 ||
      ['task_id','profile_id','tab_id','action_id'].some(field => typeof expected[field as keyof BeforeFrameWitness] !== 'string' ||
        !(expected[field as keyof BeforeFrameWitness] as string).length || (expected[field as keyof BeforeFrameWitness] as string).length > 128) ||
      [expected.observation_fingerprint,expected.image_sha256,expected.capability_proof_id].some(hash => !/^[a-f\d]{64}$/.test(hash)) ||
      !expected.policy_revision || expected.policy_revision.length > 256) return invalid();
  return structuredClone(value as BeforeFrameWitness);
}
