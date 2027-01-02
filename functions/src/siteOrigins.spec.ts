import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';

describe('calls from a web page', () => {
  it('are only allowed from our own site, by every function', async () => {
    process.env['GCLOUD_PROJECT'] = 'demo-unit-tests'; // The functions read it when they load
    const { refreshDemoGuests, ...callables } = await import('./index');
    assert.equal(Object.keys(callables).length, 11);

    for (const [name, handler] of Object.entries(callables)) {
      const server = createServer(handler as unknown as RequestListener).listen(0, '127.0.0.1');
      await new Promise((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      // What a browser asks before it sends the call itself
      const askFrom = async (origin: string) => {
        const reply = await fetch(`http://127.0.0.1:${port}`, {
          method: 'OPTIONS',
          headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
        });
        return reply.headers.get('access-control-allow-origin');
      };
      try {
        for (const own of [
          'https://demo-unit-tests.web.app',
          'https://demo-unit-tests.firebaseapp.com',
        ]) {
          assert.equal(await askFrom(own), own, name);
        }
        for (const other of [
          'https://example.com',
          'http://demo-unit-tests.web.app',
          'https://demo-unit-tests.web.app.example.com',
          'null',
        ]) {
          assert.equal(await askFrom(other), null, `${name} from ${other}`);
        }
      } finally {
        server.closeAllConnections();
        server.close();
      }
    }
  });
});
