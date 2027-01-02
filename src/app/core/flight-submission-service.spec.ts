import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import {
  createFirebaseClientServices,
  FIREBASE_SERVICES,
  type FirebaseClientServices,
} from './firebase-client';
import { FlightSubmissionService } from './flight-submission-service';

/** Uses the real Firebase client, with only the server's replies made up. */
describe('FlightSubmissionService', () => {
  const flightDetails = {
    airline: 'Delta Air Lines',
    flightNumber: 'DL1482',
    arrivalDate: '2027-01-03',
    arrivalTime: '14:35',
    numOfGuests: 2,
  };
  let firebase: FirebaseClientServices;
  let service: FlightSubmissionService;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    firebase = createFirebaseClientServices(emulatorEnv, 'flight-submission-unit-app');
    TestBed.configureTestingModule({
      providers: [{ provide: FIREBASE_SERVICES, useValue: firebase }],
    });
    service = TestBed.inject(FlightSubmissionService);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    await terminate(firebase.firestore);
    await deleteApp(firebase.app);
  });

  function reply(httpStatus: number, body: unknown): void {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: httpStatus }));
  }
  function replyWithError(httpStatus: number, status: string, details?: unknown): void {
    reply(httpStatus, { error: { status, message: 'Internal wording', details } });
  }
  const submit = () => service.submitFlightInfo('904218', flightDetails);

  it('sends the trip and its flight, and passes on the outcome', async () => {
    const result = {
      outcome: 'submitted',
      mode: 'dry_run',
      flightConfirmationNumber: 'FLT-7K3M-9QXC',
    };
    reply(200, { result });
    expect(await submit()).toEqual({ kind: 'outcome', ...result });

    const [url, request] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/submitFlightInfo$/);
    expect(JSON.parse(String(request?.body))).toEqual({ data: { legID: '904218', flightDetails } });
  });

  it('passes on when a trip that reached the limit can send again', async () => {
    const result = { outcome: 'too_many_sends', retryAtMs: Date.UTC(2026, 11, 30, 15, 40) };
    reply(200, { result });
    expect(await submit()).toEqual({ kind: 'outcome', ...result });
  });

  it('passes on which fields the server rejected', async () => {
    const fieldErrors = {
      arrivalDate: 'Arrival date must be on or before your resort check-out date.',
      numOfGuests: 'Your room sleeps up to 4 guests.',
    };
    replyWithError(400, 'INVALID_ARGUMENT', { fieldErrors });
    expect(await submit()).toMatchObject({ kind: 'validation_error', fieldErrors });
  });

  it.each([
    ['nothing more', undefined],
    ['details of another kind', 'Bad Request'],
    ['an empty list', { fieldErrors: null }],
    ['messages that are not text', { fieldErrors: { airline: { code: 7 } } }],
  ])(
    'explains a rejection that comes with %s, in the words meant for guests',
    async (_, details) => {
      replyWithError(400, 'INVALID_ARGUMENT', details);
      expect(await submit()).toEqual({
        kind: 'validation_error',
        fieldErrors: {},
        message: expect.stringContaining('nothing was sent to the resort'),
      });
    },
  );

  it.each([
    ['UNAUTHENTICATED', 401, 'unauthenticated', 'Please sign in again'],
    ['PERMISSION_DENIED', 403, 'permission_denied', 'not eligible for flight updates'],
  ])('tells a refusal apart: %s', async (status, httpStatus, kind, message) => {
    replyWithError(httpStatus, status);
    expect(await submit()).toEqual({ kind, message: expect.stringContaining(message) });
  });

  it('sends nothing while the device is offline, and says so', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await submit()).toEqual({ kind: 'offline' });
    expect(fetchMock).not.toHaveBeenCalled();
    onLine.mockRestore();
  });

  it('never claims to know the result when no usable reply came back', async () => {
    const unknown = { kind: 'transport_error' };

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await submit()).toEqual(unknown);
    replyWithError(504, 'DEADLINE_EXCEEDED');
    expect(await submit()).toEqual(unknown);
    replyWithError(500, 'INTERNAL');
    expect(await submit()).toEqual(unknown);
    fetchMock.mockResolvedValueOnce(new Response('<h1>Bad gateway</h1>', { status: 502 }));
    expect(await submit()).toEqual(unknown);
    fetchMock.mockResolvedValueOnce(new Response('', { status: 200 }));
    expect(await submit()).toEqual(unknown);
  });
});
