import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  function setup(signInImpl: () => Promise<unknown>, queryParams = {}) {
    const signInWithGoogle = vi.fn(signInImpl);
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { signInWithGoogle },
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginPage);
    return { fixture, signInWithGoogle, navigateSpy };
  }

  it('navigates to /trips after Google sign-in succeeds', async () => {
    const { fixture, signInWithGoogle, navigateSpy } = setup(() =>
      Promise.resolve({ uid: 'u-1' })
    );
    await fixture.whenStable();

    const btn = (fixture.nativeElement as HTMLElement).querySelector(
      'button'
    ) as HTMLButtonElement;
    btn.click();
    await fixture.whenStable();

    expect(signInWithGoogle).toHaveBeenCalledOnce();
    expect(navigateSpy).toHaveBeenCalledWith(['/trips']);
  });

  it('speaks to resort staff and returns them to the resort page', async () => {
    const { fixture, navigateSpy } = setup(() => Promise.resolve({ uid: 'u-1' }), {
      for: 'resort',
    });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h2')?.textContent).toContain("your resort's arrivals");

    (el.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(navigateSpy).toHaveBeenCalledWith(['/resort']);
  });

  it('displays cancellation message when Google popup is closed by user', async () => {
    const { fixture, navigateSpy } = setup(() =>
      Promise.reject({ code: 'auth/popup-closed-by-user' })
    );
    await fixture.whenStable();

    ((fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Sign-in was cancelled.');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('displays generic sign-in error and re-enables button on failure', async () => {
    const { fixture } = setup(() => Promise.reject(new Error('network')));
    await fixture.whenStable();

    const btn = (fixture.nativeElement as HTMLElement).querySelector(
      'button'
    ) as HTMLButtonElement;
    btn.click();
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Unable to complete Google sign-in right now.'
    );
    expect(btn.disabled).toBe(false);
  });
});
