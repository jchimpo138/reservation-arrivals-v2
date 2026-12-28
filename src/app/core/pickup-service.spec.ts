import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import {
  createFirebaseClientServices,
  FIREBASE_SERVICES,
  type FirebaseClientServices,
} from './firebase-client';
import { PickupService } from './pickup-service';

/** Uses the real Firebase client, with only the server's replies made up. */
describe('PickupService', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let firebase: FirebaseClientServices;
  let service: PickupService;

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    firebase = createFirebaseClientServices(emulatorEnv, 'pickup-unit-app');
    TestBed.configureTestingModule({
      providers: [{ provide: FIREBASE_SERVICES, useValue: firebase }],
    });
    service = TestBed.inject(PickupService);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    await terminate(firebase.firestore);
    await deleteApp(firebase.app);
  });

  it('sends the trip and the choice, and passes on the outcome', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ result: { outcome: 'already_in_progress' } })),
    );
    expect(await service.setDeclined('904218', true)).toBe('already_in_progress');

    const [url, request] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/setPickupDeclined$/);
    expect(JSON.parse(String(request?.body))).toEqual({
      data: { legID: '904218', pickupDeclined: true },
    });
  });

  it('reports a refusal or a lost connection as failed', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), { status: 403 }),
    );
    expect(await service.setDeclined('904218', true)).toBe('failed');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await service.setDeclined('904218', false)).toBe('failed');
  });
});
