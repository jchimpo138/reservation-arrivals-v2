import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import type { User } from 'firebase/auth';
import { terminate } from 'firebase/firestore';
import type { AccountRole, GetResortsResponse } from '../../../shared/flight-info.schema';
import { environment as emulatorEnv } from '../../environments/environment.emulator';
import { AuthService } from './auth-service';
import {
  createFirebaseClientServices,
  FIREBASE_SERVICES,
  type FirebaseClientServices,
} from './firebase-client';
import { ResortsService } from './resorts-service';

/** Uses the real Firebase client, with only the server's replies made up. */
describe('ResortsService', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const user = signal<User | null>(null);
  let firebase: FirebaseClientServices;
  let service: ResortsService;

  const access = (role: AccountRole, ...ids: string[]): GetResortsResponse => ({
    role,
    resorts: ids.map((id) => ({ id, name: id })),
  });
  const reply = (...args: Parameters<typeof access>) =>
    new Response(JSON.stringify({ result: access(...args) }));

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    firebase = createFirebaseClientServices(emulatorEnv, 'resorts-unit-app');
    TestBed.configureTestingModule({
      providers: [
        { provide: FIREBASE_SERVICES, useValue: firebase },
        { provide: AuthService, useValue: { user } },
      ],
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
    fetchMock
      .mockResolvedValueOnce(reply('admin', 'one', 'two'))
      .mockResolvedValueOnce(reply('guest'));
    const admin = access('admin', 'one', 'two');
    expect(await Promise.all([service.load('admin'), service.load('admin')])).toEqual([
      admin,
      admin,
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/getResorts$/);

    expect(await service.load('guest')).toEqual(access('guest'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks again when the same person signs in another way, which can open other pages', async () => {
    fetchMock.mockResolvedValueOnce(reply('guest')).mockResolvedValueOnce(reply('admin', 'one'));
    user.set({ uid: 'admin' } as User); // Through a link that someone else made
    expect(await service.load('admin')).toEqual(access('guest'));
    user.set(null);
    user.set({ uid: 'admin' } as User); // With Google
    expect(await service.load('admin')).toEqual(access('admin', 'one'));
  });

  it('gives no access after a failure, and asks again next time', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(reply('resort', 'one'));
    expect(await service.load('staff')).toBeNull();
    expect(await service.load('staff')).toEqual(access('resort', 'one'));
  });

  it('knows the one page of resort staff, which nobody else has', async () => {
    fetchMock
      .mockResolvedValueOnce(reply('resort', 'one'))
      .mockResolvedValueOnce(reply('admin', 'one'))
      .mockResolvedValueOnce(reply('guest'))
      .mockRejectedValueOnce(new TypeError('offline'));
    expect(await service.findStaffPage('staff')).toEqual(['/resorts', 'one']);
    for (const uid of ['admin', 'guest', 'unknown']) {
      expect(await service.findStaffPage(uid)).toBeNull();
    }
  });
});
