import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { User } from 'firebase/auth';
import { NO_FILTERS } from '../../../../shared/admin-filters';
import type { Reservation, ReservationCursor } from '../../../../shared/flight-info.schema';
import { RESORTS } from '../../../../shared/resorts';
import { AdminService, type AdminResult, type ReservationsPage } from '../../core/admin-service';
import { AuthService } from '../../core/auth-service';
import { MagicLinkService } from '../../core/magic-link-service';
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
    canCreateMagicLink: true,
    hasMagicLink: false,
    account: 'active',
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
      canCreateMagicLink: false,
      flight: {
        flightNumber: 'TA204',
        arrivalDate: '2027-01-10',
        arrivalTime: '15:20',
        createdAtMs: new Date(2026, 11, 28, 9, 5).getTime(),
        updatedAtMs: new Date(2026, 11, 29, 21, 14).getTime(),
      },
    },
    { ...base, name: 'Cai Test', legID: '905104', status: 'no-pickup' },
  ];
  type Result = AdminResult<ReservationsPage>;
  const page = (
    items: readonly Reservation[],
    next: ReservationCursor | null = null,
    total = items.length,
  ): Result => ({ kind: 'ready', items, total, next });
  const ready = page(reservations);

  async function setup(...results: Array<Result | Promise<Result>>) {
    const user = signal<User | null>({ uid: 'tester-1' } as User);
    const load = vi.fn<AdminService['loadReservations']>();
    for (const result of results) {
      load.mockReturnValueOnce(Promise.resolve(result));
    }
    const setAccountDisabled = vi.fn<AdminService['setAccountDisabled']>();
    const createMagicLink = vi.fn<MagicLinkService['createMagicLink']>();
    const cancelMagicLinks = vi.fn<MagicLinkService['cancelMagicLinks']>();
    TestBed.configureTestingModule({
      providers: [
        { provide: MagicLinkService, useValue: { createMagicLink, cancelMagicLinks } },
        provideRouter([]),
        { provide: AdminService, useValue: { loadReservations: load, setAccountDisabled } },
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
    return {
      fixture,
      el,
      user,
      load,
      createMagicLink,
      cancelMagicLinks,
      setAccountDisabled,
      text,
      names,
      button,
      click,
      choose,
    };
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
    expect(ben).toContain('Created Dec 28, ');
    expect(ben).toContain('Updated Dec 29, ');
    expect(ana).not.toMatch(/Created|Updated/);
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
    await choose('#filter-kind', 'no-pickup');
    expect(names()).toEqual([]);
    expect(el.querySelector('table')).toBeNull();
    expect(text()).toContain('No trips match these filters.');

    expect(clear.getAttribute('aria-disabled')).toBe('false');
    await click('Clear Filters');
    expect(names()).toHaveLength(3);
    for (const id of ['search', 'resort', 'kind']) {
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
      page([...reservations, more]),
    );
    await click('Name');
    await click('Name');
    await choose('#filter-kind', 'needs-info');

    await click('Refresh');
    expect(names()).toEqual(['Ana Test']);
    expect(text()).toContain("Couldn't refresh the list");
    await click('Refresh');
    expect(load).toHaveBeenCalledTimes(3);
    expect(names()).toEqual(['Dee Test', 'Ana Test']);
    expect(text()).not.toContain("Couldn't refresh the list");
  });

  describe('with more trips than fit on a page', () => {
    const at = (legID: string): ReservationCursor => ({
      section: 0,
      last: { checkOutDate: '2027-01-15', legID },
    });
    const dee: Reservation = { ...base, name: 'Dee Test', legID: '905200' };
    const eli: Reservation = { ...base, name: 'Eli Test', legID: '905300' };
    const first = page(reservations, at('905104'), 5);

    it('loads the next page on request, until there are no more', async () => {
      const { load, text, names, button, click } = await setup(
        first,
        page([{ ...reservations[2], name: 'Cai New' }, dee], at('905200'), 5),
        page([eli], null, 5),
      );
      expect(text()).toContain('Showing 3 of 5 trips');
      await click('Name');
      await click('Load More');
      expect(load).toHaveBeenLastCalledWith({ filters: undefined, after: at('905104') });
      expect(names()).toEqual(['Ana Test', 'Ben Test', 'Cai New', 'Dee Test']);

      await click('Load More');
      expect(load).toHaveBeenLastCalledWith({ filters: undefined, after: at('905200') });
      expect(text()).toContain('Showing 5 of 5 trips');
      expect(button('All Loaded').getAttribute('aria-disabled')).toBe('true');
      await click('All Loaded');
      expect(load).toHaveBeenCalledTimes(3);
    });

    it('has the server look for what is not loaded, once per search and not per letter', async () => {
      const { fixture, el, load, text, names, click } = await setup(
        first,
        page([reservations[2]], at('905200'), 5),
        page([eli], null, 5),
      );
      const search = el.querySelector<HTMLInputElement>('#filter-search')!;
      for (const typed of ['9', '90', '905']) {
        search.value = typed;
        search.dispatchEvent(new Event('input'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(names()).toEqual(['Cai Test']); // At once, as this one is loaded already
      await fixture.whenStable();
      const filters = { ...NO_FILTERS, search: '905' };
      expect(load).toHaveBeenCalledTimes(2);
      expect(load).toHaveBeenLastCalledWith({ filters });
      await click('Load More');
      expect(load).toHaveBeenLastCalledWith({ filters, after: at('905200') });
      expect(names()).toEqual(['Eli Test', 'Cai Test']);
      expect(text()).toContain('Showing 2 of 5 trips');

      // What was found stays, and the whole list still goes on where it was
      await click('Clear Filters');
      expect(names()).toHaveLength(4);
      load.mockResolvedValueOnce(page([dee, eli], null, 5));
      await click('Load More');
      expect(load).toHaveBeenLastCalledWith({ filters: undefined, after: at('905104') });
      expect(names()).toHaveLength(5);
    });

    it('only says that nothing matches after looking everywhere', async () => {
      const { text, click, choose } = await setup(
        first,
        page([], at('905200'), 5),
        { kind: 'error' },
        page([], null, 5),
      );
      await choose('#filter-search', 'nobody');
      expect(text()).toContain('No trips match these filters so far.');
      await click('Load More');
      expect(text()).toContain("Couldn't load more trips");
      await click('Try Again');
      expect(text()).not.toContain("Couldn't load more trips");
      expect(text()).toContain('No trips match these filters. ');
    });

    it('starts over after a refresh, but not after one that fails', async () => {
      const { text, names, click } = await setup(
        first,
        page([dee], at('905200'), 5),
        { kind: 'error' },
        page([...reservations], at('905104'), 5),
      );
      await click('Load More');
      await click('Refresh');
      expect(text()).toContain("Couldn't refresh the list");
      expect(names()).toHaveLength(4);
      await click('Refresh');
      expect(names()).toHaveLength(3);
      expect(text()).toContain('Load More');
    });

    it('asks for nothing more if the first page is the whole list', async () => {
      const { load, text, choose } = await setup(ready);
      await choose('#filter-search', 'nobody');
      expect(text()).toContain('No trips match these filters.');
      expect(text()).not.toMatch(/Load More|All Loaded/);
      expect(load).toHaveBeenCalledOnce();
    });
  });

  describe('magic links', () => {
    const url = 'https://site.example/magic-link#abc';
    const writeText = vi.fn<(text: string) => Promise<void>>();

    beforeEach(() => {
      // Neither exists in the test browser
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      };
      vi.stubGlobal('navigator', { clipboard: { writeText: writeText.mockReset() } });
    });
    afterEach(() => vi.unstubAllGlobals());

    it('offers one only where the server says so', async () => {
      const past: Reservation = { ...base, name: 'Dee Test', legID: '905200', status: 'past' };
      const { el } = await setup(page([...reservations, { ...past, canCreateMagicLink: false }]));
      const cells = [...el.querySelectorAll('tbody tr td:last-child')].map((cell) =>
        (cell.querySelector('.create-link')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      );
      expect(cells).toEqual([
        'Create Link for Ana Test, leg 904218',
        '',
        'Create Link for Cai Test, leg 905104',
        '',
      ]);
    });

    it('shows the link to copy, and says that nothing is emailed', async () => {
      const { el, createMagicLink, click, text } = await setup(ready);
      createMagicLink.mockResolvedValue({ code: 'abc', url });
      expect(el.querySelector('dialog')).toBeNull();

      await click('Create Link');
      expect(createMagicLink).toHaveBeenCalledExactlyOnceWith('904218');
      expect(el.querySelector('dialog')!.open).toBe(true);
      expect(text()).toContain('Magic Link for Ana Test');
      expect(text()).toContain("This demo doesn't send emails");
      expect(el.querySelector<HTMLInputElement>('#magic-link-url')!.value).toBe(url);

      writeText.mockRejectedValueOnce(new Error('Blocked'));
      await click('Copy Link');
      expect(text()).toContain('Your browser blocked copying');
      await click('Copy Link');
      expect(writeText).toHaveBeenLastCalledWith(url);
      expect(text()).toContain('Link copied.');

      await click('Close');
      expect(el.querySelector('dialog')).toBeNull();
    });

    it('keeps its Close button, and so the keyboard focus on it, when the link arrives', async () => {
      const { fixture, el, createMagicLink } = await setup(ready);
      let arrive!: (link: { code: string; url: string }) => void;
      createMagicLink.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
      el.querySelector<HTMLElement>('.create-link')!.click();
      await vi.waitFor(() => expect(el.querySelector('dialog .btn-secondary')).not.toBeNull());
      const close = el.querySelector('dialog .btn-secondary');

      arrive({ code: 'abc', url });
      await fixture.whenStable();
      expect(el.querySelector('#magic-link-url')).not.toBeNull();
      expect(el.querySelector('dialog .btn-secondary')).toBe(close);
    });

    it('asks before cancelling the links of a trip, whether or not its flight is confirmed', async () => {
      const [ana, ben, cai] = reservations;
      const { fixture, el, cancelMagicLinks, click, text } = await setup(
        page([ana, { ...ben, hasMagicLink: true }, cai]),
      );
      document.body.append(fixture.nativeElement); // Only then can something in it have the focus
      const inDialog = async (label: string) => {
        [...el.querySelectorAll<HTMLElement>('dialog button')]
          .find((b) => b.textContent!.trim() === label)!
          .click();
        await fixture.whenStable();
      };

      await click('Cancel Links');
      expect(text()).toContain('Cancel Magic Links for Ben Test');
      await inDialog('Keep Links');
      expect(el.querySelector('dialog')).toBeNull();
      expect(cancelMagicLinks).not.toHaveBeenCalled();

      await click('Cancel Links');
      cancelMagicLinks.mockRejectedValueOnce(new Error('Offline'));
      await inDialog('Cancel Links');
      expect(text()).toContain("Couldn't cancel the links");
      expect(el.querySelector('.cancel-links')).not.toBeNull();

      cancelMagicLinks.mockResolvedValueOnce(undefined);
      await inDialog('Cancel Links');
      expect(cancelMagicLinks).toHaveBeenLastCalledWith('904295');
      expect(text()).toContain('The links are cancelled.');
      expect(text()).not.toContain("Couldn't cancel the links");
      expect(document.activeElement?.textContent?.trim()).toBe('Close');
      await inDialog('Close');
      expect(el.querySelector('.cancel-links')).toBeNull();
      expect(document.activeElement).toBe(el.querySelector('[role=region]'));
    });

    it('disables and enables the account behind all of its trips, except for an admin', async () => {
      const [ana, ben, cai] = reservations;
      const { fixture, el, setAccountDisabled, click, text } = await setup(
        page([{ ...ana, hasMagicLink: true }, ben, { ...cai, account: 'admin' }]),
      );
      const rows = () =>
        [...el.querySelectorAll('tbody tr')].map((row) =>
          [
            ...(row.textContent!.includes('Account Disabled') ? ['(disabled)'] : []),
            ...[...row.querySelectorAll('button')].map((b) => b.firstChild!.textContent!.trim()),
          ].join(', '),
        );
      const confirm = async () => {
        el.querySelector<HTMLElement>('dialog .btn-primary')!.click();
        await fixture.whenStable();
      };
      const before = [
        'Create Link, Cancel Links, Disable Account',
        'Disable Account',
        'Create Link', // An admin's, which the server wouldn't disable
      ];
      expect(rows()).toEqual(before);

      await click('Disable Account');
      expect(text()).toContain('Disable Account of Ana Test');
      await click('Go Back');
      expect(setAccountDisabled).not.toHaveBeenCalled();

      await click('Disable Account');
      setAccountDisabled.mockRejectedValueOnce(new Error('Offline'));
      await confirm();
      expect(text()).toContain("Couldn't disable the account");
      expect(rows()).toEqual(before);

      // Ben's trip belongs to the same account
      setAccountDisabled.mockResolvedValue(['904218', '904295', 'not-loaded']);
      await confirm();
      expect(setAccountDisabled).toHaveBeenLastCalledWith('904218', true);
      expect(text()).toContain('The account is disabled.');
      await click('Close');
      expect(rows()).toEqual([
        '(disabled), Cancel Links, Enable Account',
        '(disabled), Enable Account',
        'Create Link',
      ]);

      await click('Enable Account');
      expect(text()).toContain('Enable Account of Ana Test');
      await confirm();
      expect(setAccountDisabled).toHaveBeenLastCalledWith('904218', false);
      await click('Close');
      expect(rows()).toEqual(before);
    });

    it('offers to cancel a link that was just created', async () => {
      const { el, createMagicLink, click } = await setup(ready);
      createMagicLink.mockResolvedValue({ code: 'abc', url });
      expect(el.querySelector('.cancel-links')).toBeNull();
      await click('Create Link');
      await click('Close');
      expect(el.querySelector('.cancel-links')!.textContent).toContain('for Ana Test, leg 904218');
    });

    it('offers another try when the link could not be created', async () => {
      const { el, createMagicLink, click, text } = await setup(ready);
      createMagicLink.mockRejectedValueOnce(new Error('Offline'));
      createMagicLink.mockResolvedValueOnce({ code: 'abc', url });
      await click('Create Link');
      expect(text()).toContain("Couldn't create the link");
      await click('Try Again');
      expect(text()).not.toContain("Couldn't create the link");
      expect(el.querySelector<HTMLInputElement>('#magic-link-url')!.value).toBe(url);
    });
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
