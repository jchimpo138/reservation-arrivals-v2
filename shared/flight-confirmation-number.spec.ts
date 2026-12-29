import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFlightConfirmationNumber } from './flight-confirmation-number';

describe('createFlightConfirmationNumber', () => {
  it('gives a different number each time, without characters that are easily misread', () => {
    const numbers = Array.from({ length: 1000 }, createFlightConfirmationNumber);
    assert.equal(new Set(numbers).size, numbers.length);
    for (const number of numbers) {
      assert.match(number, /^FLT-[B-DF-HJKMNP-TV-Z2-9]{4}-[B-DF-HJKMNP-TV-Z2-9]{4}$/);
    }
  });
});
