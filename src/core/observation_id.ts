import { randomUUID } from 'node:crypto';

/** Public DOM references also appear in sanitized evidence, sometimes with a numeric index.
 * Keep their random digits from resembling a phone number or a personal identifier. */
export function createObservationId(): string {
  let id = randomUUID();
  for (let attempt = 0; attempt < 64; attempt++) {
    if (!/\d(?:-?\d){6}/.test(id) && !/\d{3}$/.test(id)) return id;
    id = randomUUID();
  }
  // The normal privacy checks still apply to every observation.
  return id;
}
