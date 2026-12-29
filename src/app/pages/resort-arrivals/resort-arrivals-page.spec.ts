import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { User } from 'firebase/auth';
import { addDaysToIsoDate, type ResortArrivals } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { MagicLinkService } from '../../core/magic-link-service';
import {
  ResortArrivalsService,
  type ResortArrivalsResult,
} from '../../core/resort-arrivals-service';
import { REFRESH_INTERVAL_MS, ResortArrivalsPage } from './resort-arrivals-page';

describe('ResortArrivalsPage', () => {
  /** At the resort. The page must not use the date of whoever is looking. */
  const today = '2027-03-01';

  function pickup(confirmationNumber: string, daysAhead: number, numOfGuests: number) {
    const arrivalDate = addDaysToIsoDate(today, daysAhead);
    return {
      confirmationNumber,
      name: `Guest of ${confirmationNumber}`,
      checkInDate: arrivalDate,
      hasUnconfirmedDetails: false,
      flight: {
        airline: 'Alaska Airlines',
        flightNumber: 'AS204',
        arrivalDate,
        arrivalTime: '15:20',
        numOfGuests,
      },
    };
  }

  function ready(overrides: Partial<ResortArrivals> = {}): ResortArrivalsResult {
    return {
      kind: 'ready',
      arrivals: {
        resortName: 'Test Resort',
        arrivalAirport: 'Test Airport (TST)',
        today,
        pickups: [],
        awaitingDetails: [],
        noPickup: [],
        ...overrides,
      },
    };
  }

  function waiting(confirmationNumber: string, legID: string) {
    return {
      confirmationNumber,
      name: `Guest of ${confirmationNumber}`,
      checkInDate: today,
      checkOutDate: addDaysToIsoDate(today, 4),
      numInParty: 2,
      hasUnconfirmedDetails: false,
      legID,
    };
  }

  function setup(...results: Array<ResortArrivalsResult | Promise<ResortArrivalsResult>>) {
    const user = signal<User | null>({ uid: 'staff-1' } as User);
    const load = vi.fn<ResortArrivalsService['load']>();
    for (const result of results) {
      load.mockResolvedValueOnce(result as ResortArrivalsResult);
    }
    const createMagicLink = vi.fn<MagicLinkService['createMagicLink']>();
    TestBed.configureTestingModule({
      providers: [
        { provide: MagicLinkService, useValue: { createMagicLink } },
        { provide: ResortArrivalsService, useValue: { load } },
        { provide: AuthService, useValue: { user } },
      ],
    });
    const fixture = TestBed.createComponent(ResortArrivalsPage);
    fixture.componentRef.setInput('resortId', 'test-resort');
    const el = fixture.nativeElement as HTMLElement;
    const text = () => el.textContent!.replace(/\s+/g, ' ');
    const click = async (label: string) => {
      const button = [...el.querySelectorAll('button')].find((b) => b.textContent!.includes(label));
      button!.click();
      await fixture.whenStable();
    };
    return { fixture, load, user, text, click, el, createMagicLink };
  }

  afterEach(() => vi.useRealTimers());

  it('groups pickups by day with totals and lists guests without flight details', async () => {
    const changed = { ...pickup('C-3', 1, 1), hasUnconfirmedDetails: true };
    const { fixture, load, text, el } = setup(
      ready({
        pickups: [
          pickup('C-0', -1, 2),
          pickup('C-1', 0, 2),
          pickup('C-2', 0, 3),
          changed,
          pickup('C-4', 5, 2),
        ],
        awaitingDetails: [{ ...waiting('C-5', '904218'), name: 'Ana Test' }],
      }),
    );
    await fixture.whenStable();

    expect(load).toHaveBeenCalledWith('test-resort');
    expect(document.title).toMatch(/^Test Resort \| /);
    const days = [...el.querySelectorAll('h4')].map((h) =>
      h.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(days).toHaveLength(4);
    expect(days[0]).toBe('Yesterday, Sunday, February 28 · 1 pickup, 2 guests');
    expect(days[1]).toBe('Today, Monday, March 1 · 2 pickups, 5 guests');
    expect(days[2]).toBe('Tomorrow, Tuesday, March 2 · 1 pickup, 1 guest');
    expect(days[3]).not.toMatch(/Yesterday|Today|Tomorrow/);

    const cards = [...el.querySelectorAll('.arrival')].map((c) => c.textContent!);
    expect(cards[1]).not.toContain('not confirmed');
    expect(cards[3]).toContain('New details not confirmed');
    expect(cards[1]).toContain('Guest of C-1');
    expect(cards[5]).toContain('C-5');
    expect(cards[5]).toContain('Ana Test');
    expect(text()).toContain('Waiting for Flight Details (1)');
    expect(text()).not.toContain('No Pickup Needed');
  });

  it('lists guests who need no pickup below the others', async () => {
    const { fixture, text, el } = setup(
      ready({
        pickups: [pickup('C-1', 0, 2)],
        noPickup: [{ confirmationNumber: 'C-6', name: 'Ben Test', checkInDate: '2027-03-09' }],
      }),
    );
    await fixture.whenStable();
    expect(text()).toContain('No Pickup Needed (1)');
    const cards = [...el.querySelectorAll('.arrival')].map((c) => c.textContent);
    expect(cards).toHaveLength(2);
    for (const part of ['Mar 9', 'Ben Test', 'C-6']) {
      expect(cards[1]).toContain(part);
    }
  });

  it('creates a link for every guest without flight details, and nobody else', async () => {
    // Doesn't exist in the test browser
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    const { fixture, el, text, click, createMagicLink } = setup(
      ready({
        pickups: [pickup('C-1', 0, 2)],
        awaitingDetails: [waiting('C-2', '904218'), waiting('C-3', '904295')],
        noPickup: [{ confirmationNumber: 'C-4', name: 'Ben Test', checkInDate: '2027-03-09' }],
      }),
      ready(),
    );
    await fixture.whenStable();
    const cards = [...el.querySelectorAll('.arrival')].map((card) => card.textContent);
    expect(cards.map((card) => card?.includes('Create Link'))).toEqual([
      false,
      true,
      true,
      false,
    ]);

    const url = 'https://site.example/magic-link?code=abc';
    createMagicLink.mockResolvedValue({ code: 'abc', url });
    await click('Create Link');
    expect(createMagicLink).toHaveBeenCalledExactlyOnceWith('904218');
    expect(el.querySelector('dialog')!.open).toBe(true);
    expect(text()).toContain('Magic Link for Guest of C-2');
    expect(text()).toContain("This demo doesn't send emails");
    expect(el.querySelector<HTMLInputElement>('#magic-link-url')!.value).toBe(url);

    // The guest of one resort has no place on the page of the next
    fixture.componentRef.setInput('resortId', 'other-resort');
    await fixture.whenStable();
    expect(el.querySelector('dialog')).toBeNull();
  });

  it('tells accounts without a resort that they have no access', async () => {
    const { fixture, text } = setup({ kind: 'denied' });
    await fixture.whenStable();
    expect(text()).toContain('No resort access');
  });

  it('offers another try after a failed first load', async () => {
    const { fixture, text, click } = setup({ kind: 'error' }, ready());
    await fixture.whenStable();
    expect(text()).toContain('Unable to load arrivals');
    await click('Try Again');
    expect(text()).toContain('Test Resort');
  });

  it('refreshes by itself and keeps the list, with a warning, when a refresh fails', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { fixture, load, text } = setup(
      ready({ pickups: [pickup('C-1', 0, 2)] }),
      { kind: 'error' },
      ready({ pickups: [pickup('C-9', 0, 2)] }),
    );
    await fixture.whenStable();

    vi.advanceTimersByTime(REFRESH_INTERVAL_MS);
    await fixture.whenStable();
    expect(text()).toContain('C-1');
    expect(text()).toContain("Couldn't refresh the list");

    vi.advanceTimersByTime(REFRESH_INTERVAL_MS);
    await fixture.whenStable();
    expect(load).toHaveBeenCalledTimes(3);
    expect(text()).toContain('C-9');
    expect(text()).not.toContain("Couldn't refresh the list");
  });

  it('clears the list when access is taken away', async () => {
    const { fixture, text, click } = setup(ready({ pickups: [pickup('C-1', 0, 2)] }), {
      kind: 'denied',
    });
    await fixture.whenStable();
    await click('Refresh');
    expect(text()).toContain('No resort access');
    expect(text()).not.toContain('C-1');
  });

  it('drops the list when moving to another resort, even if that one fails to load', async () => {
    const { fixture, load, text } = setup(ready({ pickups: [pickup('C-1', 0, 2)] }), {
      kind: 'error',
    });
    await fixture.whenStable();
    expect(text()).toContain('C-1');

    fixture.componentRef.setInput('resortId', 'other-resort');
    await fixture.whenStable();
    expect(load).toHaveBeenLastCalledWith('other-resort');
    expect(text()).toContain('Unable to load arrivals');
    expect(text()).not.toContain('C-1');
  });

  it("never shows one account's arrivals to the next, even if a reply comes late", async () => {
    let reply!: (result: ResortArrivalsResult) => void;
    const slow = new Promise<ResortArrivalsResult>((resolve) => (reply = resolve));
    const { fixture, load, user, text } = setup();
    load.mockReset();
    load.mockReturnValueOnce(slow).mockResolvedValueOnce(ready({ resortName: 'Second Resort' }));
    TestBed.tick();
    expect(load).toHaveBeenCalledTimes(1);

    user.set({ uid: 'staff-2' } as User);
    await fixture.whenStable();
    expect(text()).toContain('Second Resort');

    reply(ready({ resortName: 'First Resort' }));
    await fixture.whenStable();
    expect(text()).toContain('Second Resort');
  });
});
