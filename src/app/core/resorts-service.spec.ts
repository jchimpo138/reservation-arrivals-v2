import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import { terminate } from 'firebase/firestore';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import {
  createFirebaseClientServices,
  FIREBASE_SERVICES,
  type FirebaseClientServices,
} from './firebase-client';
import { ResortsService } from './resorts-service';

/** Uses the real Firebase client, with only the server's replies made up. */
describe('ResortsService', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let firebase: FirebaseClientServices;
  let service: ResortsService;

  const reply = (...ids: string[]) =>
    new Response(JSON.stringify({ result: { resorts: ids.map((id) => ({ id, name: id })) } }));

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    firebase = createFirebaseClientServices(emulatorEnv, 'resorts-unit-app');
    TestBed.configureTestingModule({
      providers: [{ provide: FIREBASE_SERVICES, useValue: firebase }],
    });
    service = TestBed.inject(ResortsService);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    await terminate(firebase.firestore);
    await deleteApp(firebase.app);
  });

  it('asks once per account', async () => {
    fetchMock.mockResolvedValueOnce(reply('one', 'two')).mockResolvedValueOnce(reply());
    const lists = await Promise.all([service.load('tester'), service.load('tester')]);
    expect(lists.map((list) => list.map(({ id }) => id))).toEqual([
      ['one', 'two'],
      ['one', 'two'],
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/getResorts$/);

    expect(await service.load('guest')).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows no resorts after a failure, and asks again next time', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(reply('one'));
    expect(await service.load('staff')).toEqual([]);
    expect(await service.load('staff')).toEqual([{ id: 'one', name: 'one' }]);
  });
});
