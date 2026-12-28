import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LoginPage } from './login.page';

describe('LoginPage', () => {
  function setup(signInImpl: () => Promise<unknown>) {
    const signInWithGoogle = vi.fn(signInImpl);
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { signInWithGoogle },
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
