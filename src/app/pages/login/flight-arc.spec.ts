import { TestBed } from '@angular/core/testing';
import { FlightArc } from './flight-arc';

describe('FlightArc', () => {
  it('renders a decorative flight-path SVG hidden from assistive technology', async () => {
    const fixture = TestBed.createComponent(FlightArc);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    const wrapper = el.querySelector('.flight-arc');
    expect(wrapper?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('svg .route-trail')).not.toBeNull();
    expect(el.querySelector('svg .plane-glider')).not.toBeNull();
  });
});
