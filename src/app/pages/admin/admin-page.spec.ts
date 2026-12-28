import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { User } from 'firebase/auth';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { RESORTS } from '../../../../shared/resorts';
import { AuthService } from '../../core/auth-service';
import { ReservationsService, type ReservationsResult } from '../../core/reservations-service';
import { AdminPage } from './admin-page';

describe('AdminPage', () => {
  const base: Reservation = {
    name: 'Ana Test',
    resID: 551056,
    legID: '904218',
    confirmationNumber: 'INTL-829-8841',
    resortName: RESORTS[0].name,
    checkInDate: '2027-01-10',
    checkOutDate: '2027-01-15',
    numOfGuests: 2,
    status: 'needs-info',
    hasUnconfirmedDetails: false,
    flight: null,
  };
  const reservations: Reservation[] = [
    base,
    {
      ...base,
      name: 'Ben Test',
      legID: '904295',
      resortName: RESORTS[1].name,
      status: 'confirmed',
      hasUnconfirmedDetails: true,
      flight: {
        flightNumber: 'TA204',
        arrivalDate: '2027-01-10',
        arrivalTime: '15:20',
      },
    },
    { ...base, name: 'Cai Test', legID: '905104', status: 'no-pickup' },
  ];
  const ready: ReservationsResult = { kind: 'ready', reservations };

  async function setup(...results: Array<ReservationsResult | Promise<ReservationsResult>>) {
    const user = signal<User | null>({ uid: 'tester-1' } as User);
    const load = vi.fn<ReservationsService['load']>();
    for (const result of results) {
      load.mockReturnValueOnce(Promise.resolve(result));
    }
    TestBed.configureTestingModule({
      providers: [
        { provide: ReservationsService, useValue: { load } },
        { provide: AuthService, useValue: { user } },
      ],
    });
    const fixture = TestBed.createComponent(AdminPage);
    const el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    const text = () => el.textContent!.replace(/\s+/g, ' ');
    const names = () => [...el.querySelectorAll('tbody th')].map((th) => th.textContent!.trim());
    const button = (label: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent!.includes(label))!;
    const click = async (label: string) => {
      button(label).click();
      await fixture.whenStable();
    };
    const choose = async (selector: string, value: string) => {
      const field = el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    return { fixture, el, user, load, text, names, button, click, choose };
  }

  it('lists what matters about each trip', async () => {
    const { el, text, names } = await setup(ready);
    expect(names()).toEqual(['Ana Test', 'Ben Test', 'Cai Test']);
    expect(text()).toContain('Showing 3 of 3 trips');

    const [ana, ben, cai] = [...el.querySelectorAll('tbody tr')].map((row) =>
      row.textContent!.replace(/\s+/g, ' '),
    );
    for (const part of ['551056', 'INTL-829-8841', '904218', RESORTS[0].name, 'Jan 10, 2027']) {
      expect(ana).toContain(part);
    }
    expect(ana).toContain('Needs Info');
    expect(ana).not.toContain('not confirmed');
    for (const part of ['Flight Confirmed', 'Change sent but not confirmed', 'TA204', 'Jan 10,']) {
      expect(ben).toContain(part);
    }
    expect(cai).toContain('No Pickup Needed');
  });

  it('narrows the list down while typing or choosing, and clears it all at once', async () => {
    const { el, text, names, button, click, choose } = await setup(ready);
    const clear = button('Clear Filters');
    expect(clear.getAttribute('aria-disabled')).toBe('true');

    await choose('#filter-search', '9042');
    expect(names()).toEqual(['Ana Test', 'Ben Test']);
    expect(text()).toContain('Showing 2 of 3 trips');
    await choose('#filter-resort', RESORTS[1].name);
    expect(names()).toEqual(['Ben Test']);
    await choose('#filter-status', 'no-pickup');
    expect(names()).toEqual([]);
    expect(el.querySelector('table')).toBeNull();
    expect(text()).toContain('No trips match these filters.');

    expect(clear.getAttribute('aria-disabled')).toBe('false');
    await click('Clear Filters');
    expect(names()).toHaveLength(3);
    for (const id of ['search', 'resort', 'status']) {
      expect(el.querySelector<HTMLInputElement>(`#filter-${id}`)!.value).toBe('');
    }
  });

  it('sorts by the column that is chosen, and the other way the second time', async () => {
    const { el, names, click } = await setup(ready);
    const sorted = () =>
      [...el.querySelectorAll('th[aria-sort]')].map(
        (th) => `${th.querySelector('button')!.firstChild!.textContent!.trim()} ${th.ariaSort}`,
      );
    expect(sorted()).toEqual(['Status ascending']);
    await click('Name');
    expect(sorted()).toEqual(['Name ascending']);
    await click('Name');
    expect(sorted()).toEqual(['Name descending']);
    expect(names()).toEqual(['Cai Test', 'Ben Test', 'Ana Test']);
    await click('Leg');
    expect(sorted()).toEqual(['Leg ascending']);
  });

  it('keeps the list, filters and order through a refresh, with a warning if it fails', async () => {
    const more: Reservation = { ...base, name: 'Dee Test', legID: '905200' };
    const { load, text, names, click, choose } = await setup(
      ready,
      { kind: 'error' },
      { kind: 'ready', reservations: [...reservations, more] },
    );
    await click('Name');
    await click('Name');
    await choose('#filter-status', 'needs-info');

    await click('Refresh');
    expect(names()).toEqual(['Ana Test']);
    expect(text()).toContain("Couldn't refresh the list");
    await click('Refresh');
    expect(load).toHaveBeenCalledTimes(3);
    expect(names()).toEqual(['Dee Test', 'Ana Test']);
    expect(text()).not.toContain("Couldn't refresh the list");
  });

  it('offers another try after a failed first load', async () => {
    const { text, names, click } = await setup({ kind: 'error' }, ready);
    expect(text()).toContain('Unable to load reservations');
    await click('Try Again');
    expect(names()).toHaveLength(3);
  });

  it('shows nothing to accounts without access, even after someone who had it', async () => {
    const { fixture, user, text, names } = await setup(ready, { kind: 'denied' });
    expect(names()).toHaveLength(3);
    user.set({ uid: 'guest-1' } as User);
    await fixture.whenStable();
    expect(names()).toEqual([]);
    expect(text()).toContain('No admin access');
  });

  it("never carries one account's list over to the next when that one fails to load", async () => {
    const { fixture, user, text, names } = await setup(ready, { kind: 'error' });
    user.set({ uid: 'tester-2' } as User);
    await fixture.whenStable();
    expect(names()).toEqual([]);
    expect(text()).toContain('Unable to load reservations');
  });
});
