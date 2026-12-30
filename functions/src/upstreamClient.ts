import {
  isValidHttpHeaderValue,
  normalizeFlightNumber,
  type FlightInfoPayload,
} from '../../shared/flight-info.schema';

/** For one try. Replies have taken up to 10.6 seconds after a cold start. */
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;

export type UpstreamPostOutcome =
  | 'submitted'
  | 'upstream_auth_error'
  | 'upstream_error'
  | 'uncertain_timeout';

export interface UpstreamPostResult {
  readonly outcome: UpstreamPostOutcome;
  readonly httpStatus: number | null;
  readonly lastError: string | null;
  /** The service couldn't be reached, so nothing was sent. */
  readonly connectionRefused?: true;
}

export interface PostFlightInfoUpstreamOptions {
  readonly token: string;
  readonly candidate: string;
  readonly endpointUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

const PRE_SEND_REFUSAL_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ERR_INVALID_URL',
]);

/**
 * Safe-by-default emulator dry-run determination:
 * Local emulators and automated integration tests NEVER hit the live challenge endpoint
 * unless `ALLOW_EMULATOR_LIVE_POST=true` is explicitly set outside `INTEGRATION_TEST=true`
 * and a non-`DRY_RUN` token is configured. A live request also needs `FLIGHT_INFO_URL`.
 */
export function shouldUseDryRun(
  env: Record<string, string | undefined>,
  trimmedToken: string
): boolean {
  const isEmulator = env['FUNCTIONS_EMULATOR'] === 'true';
  const isIntegrationTest = env['INTEGRATION_TEST'] === 'true';
  const allowLiveInEmulator = env['ALLOW_EMULATOR_LIVE_POST'] === 'true';
  return isEmulator && (isIntegrationTest || !allowLiveInEmulator || trimmedToken === 'DRY_RUN');
}

/**
 * Deterministic `ZZ*` test flight number simulator active only during emulator `DRY_RUN` mode.
 * `attempt` is 2 when the same details are sent again after a first try without an answer.
 */
export async function simulateDryRunUpstream(
  flightNumber: string,
  attempt = 1,
  delayFn: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    })
): Promise<UpstreamPostResult> {
  const code = normalizeFlightNumber(flightNumber);

  switch (code) {
    case 'ZZ9999':
      await delayFn(500);
      return {
        outcome: 'uncertain_timeout',
        httpStatus: null,
        lastError: 'Simulated upstream timeout (ZZ9999)',
      };
    case 'ZZ500':
      await delayFn(100);
      return {
        outcome: 'uncertain_timeout',
        httpStatus: 500,
        lastError: 'Upstream server error (500)',
      };
    case 'ZZ503':
      return attempt === 1
        ? {
            outcome: 'uncertain_timeout',
            httpStatus: 503,
            lastError: 'Upstream server error (503)',
          }
        : { outcome: 'submitted', httpStatus: 200, lastError: null };
    case 'ZZ401':
      return {
        outcome: 'upstream_auth_error',
        httpStatus: 401,
        lastError: 'Upstream authentication failed (401)',
      };
    case 'ZZ422':
      return {
        outcome: 'upstream_error',
        httpStatus: 422,
        lastError: 'Upstream rejected submission (422)',
      };
    case 'ZZ409':
      await delayFn(3000);
      return {
        outcome: 'submitted',
        httpStatus: 200,
        lastError: null,
      };
    default:
      return {
        outcome: 'submitted',
        httpStatus: 200,
        lastError: null,
      };
  }
}

/**
 * Constructs a clean 5-or-6-field wire payload object, guaranteeing that extra properties
 * (`uid`, `resID`, `legID`) can never leak into the upstream JSON body, `numOfGuests` is a
 * strict JS number, and empty `comments` omit the property entirely.
 */
export function buildUpstreamWirePayload(payload: FlightInfoPayload): FlightInfoPayload {
  const numOfGuests = Number(payload.numOfGuests);
  if (!Number.isInteger(numOfGuests) || numOfGuests < 1) {
    throw new Error('Invalid numOfGuests passed to buildUpstreamWirePayload.');
  }

  const trimmedComments =
    typeof payload.comments === 'string' ? payload.comments.trim() : '';

  return {
    airline: payload.airline.trim(),
    arrivalDate: payload.arrivalDate.trim(),
    arrivalTime: payload.arrivalTime.trim(),
    flightNumber: normalizeFlightNumber(payload.flightNumber),
    numOfGuests,
    ...(trimmedComments.length > 0 ? { comments: trimmedComments } : {}),
  };
}

function extractNetworkErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const errRecord = error as {
    code?: unknown;
    cause?: { code?: unknown; errors?: Array<{ code?: unknown }> };
  };
  if (typeof errRecord.code === 'string' && errRecord.code.length > 0) {
    return errRecord.code;
  }
  const cause = errRecord.cause;
  if (typeof cause === 'object' && cause !== null) {
    if (typeof cause.code === 'string' && cause.code.length > 0) {
      return cause.code;
    }
    // Node `AggregateError` (e.g. IPv4 + IPv6 dual-stack ECONNREFUSED on localhost)
    if (Array.isArray(cause.errors) && cause.errors.length > 0) {
      const codes = cause.errors
        .map((inner) => (typeof inner?.code === 'string' ? inner.code : null))
        .filter((c): c is string => c !== null);
      if (codes.length > 0 && codes.every((c) => PRE_SEND_REFUSAL_ERROR_CODES.has(c))) {
        return codes[0];
      }
    }
  }
  return null;
}

/** The service confirms a submission with nothing but JSON `true`. */
function isConfirmation(responseText: string): boolean {
  try {
    return JSON.parse(responseText) === true;
  } catch {
    return false;
  }
}

function isAbortError(error: unknown, signalAborted: boolean): boolean {
  if (signalAborted) {
    return true;
  }
  if (typeof error === 'object' && error !== null) {
    const name = (error as { name?: unknown }).name;
    return name === 'AbortError' || name === 'TimeoutError';
  }
  return false;
}

/**
 * Posts the 5-or-6-field `FlightInfoPayload` to the challenge endpoint once, with an
 * `AbortController` timeout, and maps every HTTP/network outcome deterministically.
 */
export async function postFlightInfoUpstream(
  payload: FlightInfoPayload,
  options: PostFlightInfoUpstreamOptions
): Promise<UpstreamPostResult> {
  const trimmedToken = options.token.trim();
  const trimmedCandidate = options.candidate.trim();
  const endpointUrl = options.endpointUrl.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;

  if (endpointUrl.length === 0) {
    return {
      outcome: 'upstream_auth_error', // Also a problem that only support can solve
      httpStatus: null,
      lastError: 'Upstream address is not configured',
    };
  }

  if (trimmedToken.length === 0) {
    return {
      outcome: 'upstream_auth_error',
      httpStatus: null,
      lastError: 'Upstream authentication token is not configured',
    };
  }

  if (!isValidHttpHeaderValue(trimmedToken)) {
    return {
      outcome: 'upstream_auth_error',
      httpStatus: null,
      lastError: 'Upstream authentication token contains invalid HTTP header characters',
    };
  }

  if (!isValidHttpHeaderValue(trimmedCandidate)) {
    return {
      outcome: 'upstream_error',
      httpStatus: null,
      lastError: 'Candidate header configuration contains invalid HTTP header characters',
    };
  }

  const wirePayload = buildUpstreamWirePayload(payload);
  const serializedBody = JSON.stringify(wirePayload);

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(endpointUrl, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        token: trimmedToken,
        candidate: trimmedCandidate,
      },
      body: serializedBody,
      signal: controller.signal,
    });
  } catch (error: unknown) {
    clearTimeout(timeoutHandle);
    if (isAbortError(error, controller.signal.aborted)) {
      return {
        outcome: 'uncertain_timeout',
        httpStatus: null,
        lastError: `Upstream request timed out after ${timeoutMs}ms`,
      };
    }
    const errorCode = extractNetworkErrorCode(error);
    if (errorCode !== null && PRE_SEND_REFUSAL_ERROR_CODES.has(errorCode)) {
      return {
        outcome: 'upstream_error',
        httpStatus: null,
        lastError: `Upstream connection refused before send (${errorCode})`,
        connectionRefused: true,
      };
    }
    return {
      outcome: 'uncertain_timeout',
      httpStatus: null,
      lastError: 'Upstream connection interrupted before response completed',
    };
  }

  let rawResponseText: string;
  try {
    rawResponseText = await response.text();
  } catch (error: unknown) {
    clearTimeout(timeoutHandle);
    if (isAbortError(error, controller.signal.aborted)) {
      return {
        outcome: 'uncertain_timeout',
        httpStatus: response.status,
        lastError: `Upstream response body timed out after ${timeoutMs}ms`,
      };
    }
    return {
      outcome: 'uncertain_timeout',
      httpStatus: response.status,
      lastError: 'Upstream connection dropped while reading response',
    };
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (response.status === 401) {
    return {
      outcome: 'upstream_auth_error',
      httpStatus: 401,
      lastError: 'Upstream authentication failed (401)',
    };
  }

  if (response.status >= 500 && response.status <= 599) {
    return {
      outcome: 'uncertain_timeout',
      httpStatus: response.status,
      lastError: `Upstream server error (${response.status})`,
    };
  }

  if (response.status === 200 && isConfirmation(rawResponseText)) {
    return {
      outcome: 'submitted',
      httpStatus: 200,
      lastError: null,
    };
  }

  if (response.ok) {
    // Not turned away, so the details may have arrived. The guest must not be told that they didn't
    return {
      outcome: 'uncertain_timeout',
      httpStatus: response.status,
      lastError: `Upstream returned HTTP ${response.status} without confirmation (expected 200 with JSON true)`,
    };
  }

  return {
    outcome: 'upstream_error',
    httpStatus: response.status,
    lastError: `Upstream rejected submission (${response.status})`,
  };
}
