import { TestBed } from '@angular/core/testing';
import { TransferRoute } from './transfer-route';

describe('TransferRoute', () => {
  it('reads cleanly as "airport to resort" once while hiding decorative SVG elements', async () => {
    const fixture = TestBed.createComponent(TransferRoute);
    fixture.componentRef.setInput('airport', 'Cancún International (CUN)');
    fixture.componentRef.setInput('resortName', 'Wyndham Grand Cancún');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Cancún International (CUN) to Wyndham Grand Cancún',
    );
    expect(el.querySelectorAll('.endpoint-icon[aria-hidden="true"]')).toHaveLength(2);
    expect(el.querySelector('.route-connector svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
