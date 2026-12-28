import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import { AuthService } from './core/auth-service';
import { ResortsService } from './core/resorts-service';
import { MainNav } from './main-nav';

@Component({ selector: 'app-stub-page', template: '' })
class StubPage {}

describe('MainNav', () => {
  const BEACH = { id: 'beach', name: 'Beach Resort' };
  const CITY = { id: 'city', name: 'City Resort' };

  function setup() {
    const user = signal<User | null>({ uid: 'tester' } as User);
    const load = vi.fn<ResortsService['load']>().mockResolvedValue([BEACH, CITY]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: StubPage }]),
        { provide: AuthService, useValue: { user } },
        { provide: ResortsService, useValue: { load } },
      ],
    });
    const fixture = TestBed.createComponent(MainNav);
    const el = fixture.nativeElement as HTMLElement;
    const items = () =>
      [...el.querySelectorAll('nav > ul > li')].map((li) =>
        li.querySelector('.nav-item, a')?.textContent?.trim() ?? li.textContent!.trim(),
      );
    const marked = () =>
      [...el.querySelectorAll('.current > .nav-item, .nav-item.current')].map((item) =>
        item.textContent!.replace(/[▾▴]/, '').trim(),
      );
    const goTo = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    };
    return { fixture, el, user, load, items, marked, goTo };
  }

  it('gives testers their flights, the resorts and Admin, and marks where they are', async () => {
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

  it('stays in place when a tester signs in again through their own magic link', async () => {
    const { fixture, el, user, load } = setup();
    await fixture.whenStable();
    const nav = el.querySelector('nav');
    load.mockReturnValue(new Promise(() => {})); // Would hide the menu if it had to be asked again
    user.set({ uid: 'tester' } as User);
    await fixture.whenStable();
    expect(el.querySelector('nav')).toBe(nav);
  });

  it('comes back on the next page if the list could not be loaded', async () => {
    const { fixture, load, items, goTo } = setup();
    load.mockResolvedValueOnce([]);
    await fixture.whenStable();
    expect(items()).toEqual([]);
    await goTo('/trips');
    expect(items()).toHaveLength(3);
  });

  it('is not there for resort staff, guests and visitors', async () => {
    const { fixture, el, user, load } = setup();
    for (const resorts of [[BEACH], []]) {
      load.mockResolvedValueOnce(resorts);
      user.set({ uid: `with-${resorts.length}` } as User);
      await fixture.whenStable();
      expect(el.querySelector('nav')).toBeNull();
    }
    load.mockClear();
    user.set(null);
    await fixture.whenStable();
    expect(el.querySelector('nav')).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
