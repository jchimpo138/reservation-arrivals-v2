import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type ActivatedRouteSnapshot } from '@angular/router';
import { fadeOutOldPage } from './page-transition';

@Component({ template: '' })
class StubPage {}

describe('fadeOutOldPage', () => {
  let main: HTMLElement;

  beforeEach(() => {
    main = document.body.appendChild(document.createElement('main'));
  });

  afterEach(() => {
    main.remove();
    vi.unstubAllGlobals();
  });

  async function isSkipped(fromUrl: string, toUrl: string, reducedMotion = false) {
    vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'trips', component: StubPage },
          { path: 'trips/:legID', component: StubPage },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    const open = async (url: string): Promise<ActivatedRouteSnapshot> => {
      await router.navigateByUrl(url);
      return router.routerState.snapshot.root;
    };
    const from = await open(fromUrl);
    const to = await open(toUrl);
    const skipTransition = vi.fn();
    TestBed.runInInjectionContext(() =>
      fadeOutOldPage({
        transition: { skipTransition } as unknown as ViewTransition,
        from,
        to,
      }),
    );
    return skipTransition.mock.calls.length > 0;
  }

  it('plays between two pages', async () => {
    expect(await isSkipped('/trips', '/trips/904218')).toBe(false);
  });

  it('plays between two trips, which share a route', async () => {
    expect(await isSkipped('/trips/904218', '/trips/905104')).toBe(false);
  });

  it('turns only the old page into a picture, so the new one can be used at once', async () => {
    await isSkipped('/trips', '/trips/904218');
    expect(main.style.getPropertyValue('view-transition-name')).toBe('old-page');
    await TestBed.inject(Router).navigateByUrl('/trips');
    expect(main.style.getPropertyValue('view-transition-name')).toBe('');
  });

  it('is skipped when only the query changes', async () => {
    expect(await isSkipped('/trips', '/trips?sort=date')).toBe(true);
  });

  it('is skipped for visitors who prefer reduced motion', async () => {
    expect(await isSkipped('/trips', '/trips/904218', true)).toBe(true);
  });
});
