import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { User } from 'firebase/auth';
import type { ActivityEntry } from '../../../../shared/flight-info.schema';
import { RESORTS } from '../../../../shared/resorts';
import { AdminService, type ActivityLog, type AdminResult } from '../../core/admin-service';
import { AuthService } from '../../core/auth-service';
import { ActivityPage } from './activity-page';

describe('ActivityPage', () => {
  const trip = {
    name: 'Ana Test',
    legID: '904218',
    confirmationNumber: 'INTL-829-8841',
    resortName: RESORTS[0].name,
  };
  const other = { ...trip, name: 'Ben Test', legID: '904295', resortName: RESORTS[1].name };
  const at = (minute: number) => new Date(2026, 11, 29, 21, minute).getTime();
  const created = (minute: number) => ({
    atMs: at(minute),
    createdAtMs: at(minute),
    updatedAtMs: null,
  });
  const items: ActivityEntry[] = [
    {
      ...trip,
      id: '4',
      type: 'flight_changed',
      atMs: at(14),
      createdAtMs: new Date(2026, 11, 28, 9, 5).getTime(),
      updatedAtMs: at(14),
      flightNumber: 'DL1482',
      flightConfirmationNumber: 'FLT-7K3M-9QXC',
    },
    {
      ...trip,
      id: '3',
      type: 'flight_failed',
      ...created(12),
      flightNumber: 'DL1482',
      reason: 'Upstream rejected submission (422)',
    },
    { ...other, id: '2', type: 'link_opened', ...created(10) },
    { ...other, id: '1', type: 'link_created', ...created(5), createdBy: 'resort' },
  ];
  type Result = AdminResult<ActivityLog>;

  async function setup(...results: Result[]) {
    const load = vi.fn<AdminService['loadActivity']>();
    for (const result of results) {
      load.mockResolvedValueOnce(result);
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AdminService, useValue: { loadActivity: load } },
        { provide: AuthService, useValue: { user: signal({ uid: 'tester-1' } as User) } },
      ],
    });
    const fixture = TestBed.createComponent(ActivityPage);
    const el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    const text = (element: Element = el) => element.textContent!.replace(/\s+/g, ' ').trim();
    // The details are on a line of their own, below what happened
    const events = () =>
      [...el.querySelectorAll('.event')].map((e) => [...e.children].map(text).join(' '));
    const click = async (label: string) => {
      [...el.querySelectorAll('button')].find((b) => text(b) === label)!.click();
      await fixture.whenStable();
    };
    const choose = async (selector: string, value: string) => {
      const field = el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    return { el, text, events, click, choose };
  }

  it('says when what happened, to whom, and what is known about it', async () => {
    const { el, text, events } = await setup({ kind: 'ready', items });
    expect(events()).toEqual([
      'Flight Changed DL1482 · FLT-7K3M-9QXC',
      'Submission Failed DL1482 · Reservation service: rejected submission (422)',
      'Magic Link Opened',
      'Magic Link Created By resort staff',
    ]);
    const [first, second] = [...el.querySelectorAll('tbody tr')].map(text);
    for (const part of ['Ana Test', 'INTL-829-8841, leg 904218', RESORTS[0].name]) {
      expect(first).toContain(part);
    }
    // Created and updated, each in its own column
    expect(first).toMatch(/^Dec 28, .*Dec 29, /);
    expect(second).toMatch(/^Dec 29, .*None/);
    expect(text(el.querySelector('thead')!)).toMatch(/^Created\s?Updated/);
    expect(text()).toContain('of the last 30 days');
    expect(text()).toContain('Showing 4 of the latest 4 entries');
  });

  it('finds a flight, a guest, a resort or one kind of entry', async () => {
    const { text, events, click, choose } = await setup({ kind: 'ready', items });
    await choose('#filter-search', 'ana dl1482');
    expect(events()).toHaveLength(2);
    await choose('#filter-kind', 'flight_failed');
    expect(events()).toHaveLength(1);
    await choose('#filter-resort', RESORTS[1].name);
    expect(events()).toHaveLength(0);
    expect(text()).toContain('No entries match these filters.');
    await click('Clear Filters');
    expect(events()).toHaveLength(4);
    await choose('#filter-search', '7k3m');
    expect(events()).toEqual(['Flight Changed DL1482 · FLT-7K3M-9QXC']);
  });

  it('has a tab for each Admin page', async () => {
    const { el, text } = await setup({ kind: 'ready', items: [] });
    const tabs = [...el.querySelectorAll('nav a')].map((a) => [text(a), a.getAttribute('href')]);
    expect(tabs).toEqual([
      ['Reservations', '/admin'],
      ['Activity Log', '/admin/activity'],
    ]);
    expect(text()).toContain('Nothing has happened yet.');
  });

  it('keeps the list through a failed refresh, and then shows what is new', async () => {
    const { text, events, click } = await setup(
      { kind: 'ready', items: items.slice(1) },
      { kind: 'error' },
      { kind: 'ready', items },
    );
    await click('Refresh');
    expect(events()).toHaveLength(3);
    expect(text()).toContain("Couldn't refresh the list");
    await click('Refresh');
    expect(events()).toHaveLength(4);
  });

  it('shows nothing to accounts without access, not even the tabs', async () => {
    const { el, text } = await setup({ kind: 'denied' });
    expect(text()).toContain('No admin access');
    expect(el.querySelector('nav, table')).toBeNull();
  });
});
