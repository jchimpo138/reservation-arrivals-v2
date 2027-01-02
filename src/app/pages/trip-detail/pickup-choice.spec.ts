import { TestBed } from '@angular/core/testing';
import { buildSeedTrips } from '../../../../shared/trip-fixtures';
import { PickupService, type PickupChoiceResult } from '../../core/pickup-service';
import { PickupChoice } from './pickup-choice';

describe('PickupChoice', () => {
  const [trip] = buildSeedTrips('2026-12-27');

  async function setup() {
    let answer: (result: PickupChoiceResult) => void = () => undefined;
    const setDeclined = vi.fn(
      () => new Promise<PickupChoiceResult>((resolve) => (answer = resolve)),
    );
    TestBed.configureTestingModule({
      providers: [{ provide: PickupService, useValue: { setDeclined } }],
    });
    const fixture = TestBed.createComponent(PickupChoice);
    fixture.componentRef.setInput('trip', trip);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector('button') as HTMLButtonElement;
    return {
      setDeclined,
      el,
      button,
      showTrip: async (pickupDeclined: boolean) => {
        fixture.componentRef.setInput('trip', { ...trip, pickupDeclined });
        await fixture.whenStable();
      },
      reply: async (result: PickupChoiceResult) => {
        answer(result);
        await new Promise((resolve) => setTimeout(resolve)); // Lets the component handle it
        await fixture.whenStable();
      },
      click: async () => {
        button.click();
        await fixture.whenStable();
      },
    };
  }

  it('saves the choice once, and offers the way back on the same button', async () => {
    const { setDeclined, el, button, showTrip, reply, click } = await setup();
    expect(button.textContent).toContain("I don't need a pickup");

    // The second click of a double-click that closed the review above it
    button.dispatchEvent(new MouseEvent('click', { detail: 2 }));
    expect(setDeclined).not.toHaveBeenCalled();

    await click();
    expect(button.textContent).toContain('Saving…');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await click(); // Ignored while saving
    expect(setDeclined.mock.calls).toEqual([[trip.legID, true]]);

    await showTrip(true);
    await reply('saved');
    expect(el.querySelector('button')).toBe(button);
    expect(button.textContent).toContain('I need a pickup after all');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('no flight details');

    await click();
    expect(setDeclined).toHaveBeenLastCalledWith(trip.legID, false);
  });

  it('says why a choice was not saved, until it turns out that it was', async () => {
    const { el, showTrip, reply, click } = await setup();
    const alert = () => el.querySelector('[role="alert"]')?.textContent;

    await click();
    await reply('already_in_progress');
    expect(alert()).toContain('being sent right now');

    await click();
    expect(alert()).toBeUndefined();
    await reply('failed');
    expect(alert()).toContain("couldn't save your choice");

    await showTrip(true); // The reply was lost, but the choice did arrive
    expect(alert()).toBeUndefined();
  });
});
