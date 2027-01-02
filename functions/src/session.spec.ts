import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { CallableRequest } from 'firebase-functions/v2/https';
import * as functions from './index';

describe('requireSession', () => {
  // Scheduled, and open to people who aren't signed in
  const { refreshDemoGuests, redeemMagicLink, ...signedInOnly } = functions;

  // A login token is checked against the project it is for. Every spec has a process of its own
  before(() => {
    process.env['GCLOUD_PROJECT'] = 'demo-unit-tests';
  });

  it('comes first in every function that needs a login, whatever else was sent', async () => {
    const auth = {
      uid: 'someone',
      rawToken: 'not-a-login-token',
      token: {
        email: 'someone@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      },
    };
    for (const [name, { run }] of Object.entries(signedInOnly)) {
      const call = (request: object) => run({ data: {}, ...request } as CallableRequest);
      await assert.rejects(() => call({}), { code: 'unauthenticated' }, name);
      // Firebase Auth gets to see the token, and refuses this one without being asked anything
      await assert.rejects(() => call({ auth }), { code: 'auth/argument-error' }, name);
    }
  });
});
