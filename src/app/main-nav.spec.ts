import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import type { GetResortsResponse } from '../../shared/flight-info.schema';
import { AuthService } from './core/auth-service';
import { ResortsService } from './core/resorts-service';
import { WakeUpService } from './core/wake-up-service';
import { MainNav } from './main-nav';

@Component({ selector: 'app-stub-page', template: '' })
class StubPage {}

describe('MainNav', () => {
  const BEACH = { id: 'beach', name: 'Beach Resort' };
  const CITY = { id: 'city', name: 'City Resort' };
  const ADMIN: GetResortsResponse = { role: 'admin', resorts: [BEACH, CITY] };
  const STAFF: GetResortsResponse = { role: 'resort', resorts: [BEACH] };
  const GUEST: GetResortsResponse = { role: 'guest', resorts: [] };

  function setup() {
    const user = signal<User | null>({ uid: 'tester' } as User);
    const load = vi.fn<ResortsService['load']>().mockResolvedValue(ADMIN);
    const wakeFor = vi.fn<WakeUpService['wakeFor']>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: StubPage }]),
        { provide: AuthService, useValue: { user } },
        { provide: ResortsService, useValue: { load } },
        { provide: WakeUpService, useValue: { wakeFor } },
      ],
    });
    const fixture = TestBed.createComponent(MainNav);
    const el = fixture.nativeElement as HTMLElement;
    const items = () =>
      [...el.querySelectorAll('nav > ul > li')].map(
        (li) => li.querySelector('.nav-item, a')?.textContent?.trim() ?? li.textContent!.trim(),
      );
    const marked = () =>
      [...el.querySelectorAll('.current > .nav-item, .nav-item.current')].map((item) =>
        item.textContent!.replace(/[▾▴]/, '').trim(),
      );
    const goTo = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    };
    return { fixture, el, user, load, wakeFor, items, marked, goTo };
  }

  it('gives admins their flights, the resorts and Admin, and marks where they are', async () => {
    const { fixture, el, items, marked, goTo } = setup();
    await fixture.whenStable();
    expect(items()).toEqual(['My Flights', 'Resort Arrivals ▾', 'Admin']);
    expect(marked()).toEqual([]);

    await goTo('/trips/904218');
    expect(marked()).toEqual(['My Flights']);
    expect(el.querySelector('[aria-current]')?.textContent).toBe('My Flights');
    await goTo('/resorts/city');
    expect(marked()).toEqual(['Resort Arrivals']);
    await goTo('/admin');
    expect(marked()).toEqual(['Admin']);
  });

  it('stays in place when an admin signs in again through their own magic link', async () => {
    const { fixture, el, user, load } = setup();
    await fixture.whenStable();
    const nav = el.querySelector('nav');
    load.mockReturnValue(new Promise(() => {})); // Would hide the menu if it had to be asked again
    user.set({ uid: 'tester' } as User);
    await fixture.whenStable();
    expect(el.querySelector('nav')).toBe(nav);
  });

  it('comes back on the next page if the access could not be loaded', async () => {
    const { fixture, load, items, goTo } = setup();
    load.mockResolvedValueOnce(null);
    await fixture.whenStable();
    expect(items()).toEqual([]);
    await goTo('/trips');
    expect(items()).toHaveLength(3);
  });

  it('gives guests only their flights, and resort staff only their resort', async () => {
    const { fixture, el, user, load, items } = setup();
    await fixture.whenStable();
    expect(items()).toHaveLength(3);
    // Each signs in right after an admin or the other, whose menu must not stay behind
    for (const [access, label, address] of [
      [GUEST, 'My Flights', '/trips'],
      [STAFF, 'Resort Arrivals', '/resorts/beach'],
      [GUEST, 'My Flights', '/trips'],
    ] as const) {
      let answer!: (access: GetResortsResponse) => void;
      load.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      user.set({ uid: `${access.role}-${label}-${Math.random()}` } as User);
      TestBed.tick();
      expect(el.querySelector('nav')).toBeNull();
      answer(access);
      await fixture.whenStable();
      expect(items()).toEqual([label]);
      const links = [...el.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
      expect(links).toEqual([address]);
    }
  });

  it('wakes what the account can use, on every page and once it is known', async () => {
    const { fixture, load, wakeFor, goTo } = setup();
    load.mockResolvedValue(null);
    await goTo('/trips');
    expect(wakeFor).not.toHaveBeenCalled();
    load.mockResolvedValue(STAFF);
    await goTo('/resorts/beach');
    expect(wakeFor).toHaveBeenLastCalledWith('resort');
    wakeFor.mockClear();
    await goTo('/trips');
    expect(wakeFor).toHaveBeenCalledWith('resort');
    await fixture.whenStable();
  });

  it('is not there for visitors who are signed out', async () => {
    const { fixture, el, user, load } = setup();
    await fixture.whenStable();
    load.mockClear();
    user.set(null);
    await fixture.whenStable();
    expect(el.querySelector('nav')).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
