/** No vowels, so no words come up, and nothing that is easily misread, such as 0 and O or 1 and L. */
const CHARACTERS = 'BCDFGHJKMNPQRSTVWXYZ23456789';

/** A random number for a guest's confirmed flight, such as "FLT-7K3M-9QXC". */
export function createFlightConfirmationNumber(): string {
  const values = [...crypto.getRandomValues(new Uint32Array(8))];
  const code = values.map((value) => CHARACTERS[value % CHARACTERS.length]).join('');
  return `FLT-${code.slice(0, 4)}-${code.slice(4)}`;
}
