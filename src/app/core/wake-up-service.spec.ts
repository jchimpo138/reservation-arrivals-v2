import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import {
  createFirebaseClientServices,
  FIREBASE_SERVICES,
  type FirebaseClientServices,
} from './firebase-client';
import { WakeUpService } from './wake-up-service';

/** Uses the real Firebase client, with only the server's replies made up. */
describe('WakeUpService', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let firebase: FirebaseClientServices;
  let service: WakeUpService;

  /** The functions that were called since the last look, once `count` of them were. */
  async function takeWoken(count: number): Promise<string[]> {
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(count));
    const names = fetchMock.mock.calls.map(([url]) => String(url).split('/').at(-1)!);
    fetchMock.mockClear();
    return names.sort();
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ result: null })));
    firebase = createFirebaseClientServices(emulatorEnv, 'wake-up-unit-app');
    TestBed.configureTestingModule({
      providers: [{ provide: FIREBASE_SERVICES, useValue: firebase }],
    });
    service = TestBed.inject(WakeUpService);
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    await terminate(firebase.firestore);
    await deleteApp(firebase.app);
  });

  it('sends nothing but the wake-up', async () => {
    service.wake('getResorts');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      data: { wakeUp: true },
    });
  });

  it('wakes only what each account can use', async () => {
    const guest = ['setPickupDeclined', 'submitFlightInfo'];
    const resort = ['createMagicLink', 'getResortArrivals'];
    service.wakeFor('guest');
    expect(await takeWoken(2)).toEqual(guest);
    service.wakeFor('resort');
    expect(await takeWoken(2)).toEqual(resort);

    vi.setSystemTime(Date.now() + 60 * 60_000);
    service.wakeFor('admin');
    const admin = ['cancelMagicLinks', 'getActivity', 'getReservations', 'setAccountDisabled'];
    expect(await takeWoken(8)).toEqual([...guest, ...resort, ...admin].sort());
  });

  it('wakes a function again only after five minutes', async () => {
    const startMs = Date.now(); // The clock moves on during each wait
    service.wake('submitFlightInfo');
    expect(await takeWoken(1)).toEqual(['submitFlightInfo']);

    vi.setSystemTime(startMs + 5 * 60_000 - 1);
    service.wakeFor('guest');
    expect(await takeWoken(1)).toEqual(['setPickupDeclined']);

    vi.setSystemTime(startMs + 5 * 60_000);
    service.wakeFor('guest');
    expect(await takeWoken(1)).toEqual(['submitFlightInfo']);
  });

  it('ignores a failure, as the real call starts the function too', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    service.wake('getResorts', 'ensureReviewerTrips');
    await takeWoken(2);
    await new Promise((resolve) => setTimeout(resolve, 20)); // An unhandled error would fail the test
  });
});
