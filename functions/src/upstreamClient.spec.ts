import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import type { FlightInfoPayload } from '../../shared/flight-info.schema';
import { postFlightInfoUpstream, shouldUseDryRun, simulateDryRunUpstream } from './upstreamClient';

interface CapturedRequest {
  method: string | undefined;
  headers: IncomingMessage['headers'];
  rawBody: string;
}

async function withTestHttpServer(
  handler: (req: IncomingMessage, res: ServerResponse, rawBody: string) => void,
  run: (endpointUrl: string, captured: CapturedRequest[]) => Promise<void>,
): Promise<void> {
  const captured: CapturedRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      captured.push({
        method: req.method,
        headers: req.headers,
        rawBody,
      });
      handler(req, res, rawBody);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const { port } = server.address() as AddressInfo;
  const endpointUrl = `http://127.0.0.1:${port}/flightInfo`;

  try {
    await run(endpointUrl, captured);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

describe('functions/src/upstreamClient (real node:http contract)', () => {
  const basePayload: FlightInfoPayload = {
    airline: 'American Airlines',
    arrivalDate: '2027-01-03',
    arrivalTime: '14:35',
    flightNumber: 'AA100',
    numOfGuests: 3,
  };

  it('sends exact POST headers, trims token/candidate, serializes numOfGuests as JSON number, omits blank comments, and strips extra properties', async () => {
    await withTestHttpServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('true');
      },
      async (endpointUrl, captured) => {
        const dirtyPayload = {
          ...basePayload,
          comments: '   ',
          legID: '904218',
          resID: 551056,
        } as unknown as FlightInfoPayload;

        const result = await postFlightInfoUpstream(dirtyPayload, {
          token: '  secret-challenge-token\r\n ',
          candidate: '  test candidate\n',
          endpointUrl,
        });

        assert.deepEqual(result, {
          outcome: 'submitted',
          httpStatus: 200,
          lastError: null,
        });

        assert.equal(captured.length, 1);
        const req = captured[0];
        assert.equal(req.method, 'POST');
        assert.equal(req.headers['content-type'], 'application/json');
        assert.equal(req.headers['token'], 'secret-challenge-token');
        assert.equal(req.headers['candidate'], 'test candidate');

        const parsed = JSON.parse(req.rawBody) as Record<string, unknown>;
        assert.deepEqual(Object.keys(parsed).sort(), [
          'airline',
          'arrivalDate',
          'arrivalTime',
          'flightNumber',
          'numOfGuests',
        ]);
        assert.equal(typeof parsed['numOfGuests'], 'number');
        assert.equal(parsed['numOfGuests'], 3);
        assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'comments'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'legID'), false);
        assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'resID'), false);
      },
    );
  });

  it('includes trimmed comments when non-empty in the 6-field JSON payload', async () => {
    await withTestHttpServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('true');
      },
      async (endpointUrl, captured) => {
        const result = await postFlightInfoUpstream(
          {
            ...basePayload,
            comments: '  Two checked suitcases and one stroller  ',
          },
          {
            token: 'token-abc',
            candidate: 'test candidate',
            endpointUrl,
          },
        );

        assert.equal(result.outcome, 'submitted');
        const parsed = JSON.parse(captured[0].rawBody) as Record<string, unknown>;
        assert.equal(Object.keys(parsed).length, 6);
        assert.equal(parsed['comments'], 'Two checked suitcases and one stroller');
      },
    );
  });

  it('treats any other success reply than HTTP 200 with JSON true as not confirmed', async () => {
    const replies: Array<[number, string]> = [
      ...['false', '{}', '"true"', 'null', 'OK-NOT-JSON', ''].map((body): [number, string] => [
        200,
        body,
      ]),
      [201, 'true'],
      [202, ''],
      [204, ''],
    ];

    for (const [status, body] of replies) {
      await withTestHttpServer(
        (_req, res) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(body);
        },
        async (endpointUrl) => {
          const result = await postFlightInfoUpstream(basePayload, {
            token: 'token-abc',
            candidate: 'test candidate',
            endpointUrl,
          });
          assert.equal(
            result.outcome,
            'uncertain_timeout',
            `Expected HTTP ${status} with body ${JSON.stringify(body)} to return uncertain_timeout`,
          );
          assert.equal(result.httpStatus, status);
        },
      );
    }
  });

  it('sends nothing while the address of the service is not set', async () => {
    let sent = 0;
    const result = await postFlightInfoUpstream(basePayload, {
      token: 'token-abc',
      candidate: 'test candidate',
      endpointUrl: ' ',
      fetchImpl: async () => {
        sent += 1;
        return new Response('true');
      },
    });
    assert.deepEqual(result, {
      outcome: 'upstream_auth_error',
      httpStatus: null,
      lastError: 'Upstream address is not configured',
    });
    assert.equal(sent, 0);
  });

  it('maps HTTP 401 and empty token to upstream_auth_error and 4xx (400/422/429) to upstream_error', async () => {
    const emptyTokenResult = await postFlightInfoUpstream(basePayload, {
      token: '   \n ',
      candidate: 'test candidate',
      endpointUrl: 'http://127.0.0.1:9/unused',
    });
    assert.equal(emptyTokenResult.outcome, 'upstream_auth_error');

    await withTestHttpServer(
      (_req, res) => {
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        res.end('Unauthorized');
      },
      async (endpointUrl) => {
        const result = await postFlightInfoUpstream(basePayload, {
          token: 'wrong-token',
          candidate: 'test candidate',
          endpointUrl,
        });
        assert.deepEqual(result, {
          outcome: 'upstream_auth_error',
          httpStatus: 401,
          lastError: 'Upstream authentication failed (401)',
        });
      },
    );

    for (const status of [400, 403, 404, 422, 429]) {
      await withTestHttpServer(
        (_req, res) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end('false');
        },
        async (endpointUrl) => {
          const result = await postFlightInfoUpstream(basePayload, {
            token: 'token-abc',
            candidate: 'test candidate',
            endpointUrl,
          });
          assert.equal(result.outcome, 'upstream_error');
          assert.equal(result.httpStatus, status);
        },
      );
    }
  });

  it('refuses to follow HTTP 3xx redirects (301/302/303/307/308), preventing GET downgrade false-200s and token leakage', async () => {
    for (const redirectStatus of [301, 302, 303, 307, 308]) {
      let redirectTargetHits = 0;
      await withTestHttpServer(
        (req, res) => {
          if (req.url === '/trap-target') {
            redirectTargetHits += 1;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('true');
            return;
          }
          const host = req.headers.host ?? '127.0.0.1';
          res.writeHead(redirectStatus, {
            Location: `http://${host}/trap-target`,
          });
          res.end();
        },
        async (endpointUrl, captured) => {
          const result = await postFlightInfoUpstream(basePayload, {
            token: 'super-secret-token',
            candidate: 'test candidate',
            endpointUrl,
          });

          assert.equal(
            result.outcome,
            'upstream_error',
            `Expected HTTP ${redirectStatus} redirect to return upstream_error`,
          );
          assert.equal(result.httpStatus, redirectStatus);
          assert.equal(redirectTargetHits, 0, 'Must NEVER follow redirect Location header');
          assert.equal(captured.length, 1);
        },
      );
    }
  });

  it('rejects invalid HTTP header characters pre-send as config errors rather than uncertain_timeout', async () => {
    await withTestHttpServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('true');
      },
      async (endpointUrl, captured) => {
        // Curly apostrophe (U+2019 > 255) in candidate header
        const badCandidate = await postFlightInfoUpstream(basePayload, {
          token: 'valid-token',
          candidate: 'Sean O\u2019Connor',
          endpointUrl,
        });
        assert.equal(badCandidate.outcome, 'upstream_error');
        assert.equal(badCandidate.httpStatus, null);

        // Interior newline in token header
        const badToken = await postFlightInfoUpstream(basePayload, {
          token: 'line1\nline2',
          candidate: 'test candidate',
          endpointUrl,
        });
        assert.equal(badToken.outcome, 'upstream_auth_error');
        assert.equal(badToken.httpStatus, null);

        assert.equal(
          captured.length,
          0,
          'Invalid header config errors must fail before transmitting any HTTP request',
        );
      },
    );
  });

  it('maps HTTP 5xx, mid-flight socket drop, and AbortController timeout to uncertain_timeout, and pre-send ECONNREFUSED to upstream_error', async () => {
    // 1. HTTP 500
    await withTestHttpServer(
      (_req, res) => {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal Server Error');
      },
      async (endpointUrl) => {
        const result = await postFlightInfoUpstream(basePayload, {
          token: 'token-abc',
          candidate: 'test candidate',
          endpointUrl,
        });
        assert.equal(result.outcome, 'uncertain_timeout');
        assert.equal(result.httpStatus, 500);
      },
    );

    // 2. Mid-flight TCP socket reset after receiving POST body
    await withTestHttpServer(
      (req) => {
        req.socket.destroy();
      },
      async (endpointUrl) => {
        const result = await postFlightInfoUpstream(basePayload, {
          token: 'token-abc',
          candidate: 'test candidate',
          endpointUrl,
        });
        assert.equal(result.outcome, 'uncertain_timeout');
      },
    );

    // 3. AbortController timeout firing at timeoutMs
    await withTestHttpServer(
      (_req, res) => {
        const timer = setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('true');
        }, 1000);
        res.on('close', () => clearTimeout(timer));
      },
      async (endpointUrl) => {
        const result = await postFlightInfoUpstream(basePayload, {
          token: 'token-abc',
          candidate: 'test candidate',
          endpointUrl,
          timeoutMs: 80,
        });
        assert.equal(result.outcome, 'uncertain_timeout');
        assert.equal(result.httpStatus, null);
        assert.match(result.lastError ?? '', /timed out after 80ms/);
      },
    );

    // 4. Pre-send ECONNREFUSED on a closed ephemeral port
    let closedEndpointUrl = '';
    await withTestHttpServer(
      (_req, res) => res.end('true'),
      async (endpointUrl) => {
        closedEndpointUrl = endpointUrl;
      },
    );
    const refusedResult = await postFlightInfoUpstream(basePayload, {
      token: 'token-abc',
      candidate: 'test candidate',
      endpointUrl: closedEndpointUrl,
    });
    assert.equal(refusedResult.outcome, 'upstream_error');
    assert.match(refusedResult.lastError ?? '', /ECONNREFUSED/);
    assert.equal(refusedResult.connectionRefused, true);
  });

  describe('shouldUseDryRun & ZZ* dry-run simulator', () => {
    it('Protects live endpoint by defaulting emulator & integration tests to dry-run', () => {
      // Production: always live
      assert.equal(shouldUseDryRun({}, 'REAL_SECRET'), false);
      assert.equal(shouldUseDryRun({ FUNCTIONS_EMULATOR: 'false' }, 'DRY_RUN'), false);

      // Emulator default: ALWAYS dry-run even if developer put a real secret in .secret.local
      assert.equal(shouldUseDryRun({ FUNCTIONS_EMULATOR: 'true' }, 'REAL_SECRET'), true);
      assert.equal(shouldUseDryRun({ FUNCTIONS_EMULATOR: 'true' }, 'DRY_RUN'), true);

      // Integration tests: ALWAYS dry-run even if ALLOW_EMULATOR_LIVE_POST=true is set
      assert.equal(
        shouldUseDryRun(
          {
            FUNCTIONS_EMULATOR: 'true',
            ALLOW_EMULATOR_LIVE_POST: 'true',
            INTEGRATION_TEST: 'true',
          },
          'REAL_SECRET',
        ),
        true,
      );

      // Explicit emulator live opt-in with real token outside integration tests
      assert.equal(
        shouldUseDryRun(
          {
            FUNCTIONS_EMULATOR: 'true',
            ALLOW_EMULATOR_LIVE_POST: 'true',
          },
          'REAL_SECRET',
        ),
        false,
      );

      // Still dry-run if token itself is DRY_RUN
      assert.equal(
        shouldUseDryRun(
          {
            FUNCTIONS_EMULATOR: 'true',
            ALLOW_EMULATOR_LIVE_POST: 'true',
          },
          'DRY_RUN',
        ),
        true,
      );
    });

    it('simulates every documented ZZ* flight code deterministically', async () => {
      const delays: number[] = [];
      const recordDelay = async (ms: number): Promise<void> => {
        delays.push(ms);
      };

      assert.equal(
        (await simulateDryRunUpstream('zz 9999', 1, recordDelay)).outcome,
        'uncertain_timeout',
      );
      assert.equal(
        (await simulateDryRunUpstream('ZZ500', 1, recordDelay)).outcome,
        'uncertain_timeout',
      );
      assert.equal(
        (await simulateDryRunUpstream('ZZ401', 1, recordDelay)).outcome,
        'upstream_auth_error',
      );
      assert.equal(
        (await simulateDryRunUpstream('ZZ422', 1, recordDelay)).outcome,
        'upstream_error',
      );
      assert.equal((await simulateDryRunUpstream('ZZ409', 1, recordDelay)).outcome, 'submitted');
      assert.equal((await simulateDryRunUpstream('DL1482', 1, recordDelay)).outcome, 'submitted');

      assert.deepEqual(delays, [500, 100, 3000]);

      // Only goes through when it is sent again
      assert.equal((await simulateDryRunUpstream('ZZ503', 1)).outcome, 'uncertain_timeout');
      assert.equal((await simulateDryRunUpstream('ZZ503', 2)).outcome, 'submitted');
    });
  });
});
