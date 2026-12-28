import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import type { User } from 'firebase/auth';
import { AuthService } from '../../core/auth-service';
import { MagicLinkService } from '../../core/magic-link-service';
import { MagicLinkPage } from './magic-link-page';

describe('MagicLinkPage', () => {
  const validCode = 'A'.repeat(43);

  function setup(options: {
    code: string;
    currentUser: User | null;
    redeemMock?: ReturnType<typeof vi.fn>;
  }) {
    const userSignal = signal<User | null>(options.currentUser);
    const redeemMagicLink = options.redeemMock ?? vi.fn();
    const signInWithMagicCustomToken = vi.fn().mockResolvedValue({ uid: 'target-uid' });

    TestBed.configureTestingModule({
      imports: [MagicLinkPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap(options.code ? { code: options.code } : {}),
            },
          },
        },
        {
          provide: AuthService,
          useValue: {
            user: userSignal.asReadonly(),
            waitUntilReady: vi.fn().mockResolvedValue(options.currentUser),
            signInWithMagicCustomToken,
          },
        },
        {
          provide: MagicLinkService,
          useValue: {
            redeemMagicLink,
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(MagicLinkPage);
    return { fixture, redeemMagicLink, signInWithMagicCustomToken, navigateSpy };
  }

  it('signs in and opens the trip that the link was made for, without a click', async () => {
    const redeemMock = vi.fn().mockResolvedValue({
      status: 'redeemed',
      customToken: 'tok-123',
      legID: '904218',
    });
    const { fixture, redeemMagicLink, signInWithMagicCustomToken, navigateSpy } = setup({
      code: validCode,
      currentUser: null,
      redeemMock,
    });

    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Opening your trip…');
    expect(el.querySelector('button')).toBeNull();

    expect(redeemMagicLink).toHaveBeenCalledExactlyOnceWith(validCode, false);
    expect(signInWithMagicCustomToken).toHaveBeenCalledWith('tok-123');
    expect(navigateSpy).toHaveBeenCalledWith(['/trips', '904218'], { replaceUrl: true });
  });

  it('prompts before switching a different signed-in account and lets user cancel or confirm switch', async () => {
    const redeemMock = vi
      .fn()
      .mockResolvedValueOnce({ status: 'requires_switch_confirmation' })
      .mockResolvedValueOnce({
        status: 'redeemed',
        customToken: 'tok-switched',
        legID: '904218',
      });

    const { fixture, redeemMagicLink, signInWithMagicCustomToken, navigateSpy } = setup({
      code: validCode,
      currentUser: { uid: 'other-uid', email: 'notrips@example.com' } as User,
      redeemMock,
    });

    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(signInWithMagicCustomToken).not.toHaveBeenCalled();
    expect(el.textContent).toContain(
      'You are currently signed in with a different account. Switch accounts to view this trip?'
    );

    const buttons = Array.from(el.querySelectorAll('button'));
    const switchBtn = buttons.find((b) => b.textContent?.includes('Switch Account'));
    expect(switchBtn).toBeTruthy();

    switchBtn?.click();
    await fixture.whenStable();

    expect(redeemMagicLink).toHaveBeenNthCalledWith(1, validCode, false);
    expect(redeemMagicLink).toHaveBeenNthCalledWith(2, validCode, true);
    expect(signInWithMagicCustomToken).toHaveBeenCalledWith('tok-switched');
    expect(navigateSpy).toHaveBeenCalledWith(['/trips', '904218'], { replaceUrl: true });
  });

  it('shows unavailable notice when the server says the link has expired', async () => {
    const { fixture, signInWithMagicCustomToken } = setup({
      code: validCode,
      currentUser: null,
      redeemMock: vi.fn().mockResolvedValue({ status: 'invalid_or_expired' }),
    });

    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain("This link has expired or isn't valid.");
    expect(signInWithMagicCustomToken).not.toHaveBeenCalled();
  });

  it('shows unavailable notice with Google sign-in button for malformed codes', async () => {
    const { fixture, redeemMagicLink } = setup({
      code: 'short-invalid',
      currentUser: null,
    });

    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(redeemMagicLink).not.toHaveBeenCalled();
    expect(el.textContent).toContain("This link has expired or isn't valid.");
    expect(el.querySelector('a')?.textContent?.trim()).toBe('Sign in with Google');
  });

  it('retains customToken and retries only sign-in when redeemMagicLink succeeds but signInWithCustomToken fails', async () => {
    const redeemMock = vi.fn().mockResolvedValue({
      status: 'redeemed',
      customToken: 'tok-retained',
      legID: '904218',
    });

    const { fixture, redeemMagicLink, signInWithMagicCustomToken, navigateSpy } = setup({
      code: validCode,
      currentUser: null,
      redeemMock,
    });
    signInWithMagicCustomToken
      .mockRejectedValueOnce(new Error('transient auth network error'))
      .mockResolvedValueOnce({ uid: 'target-uid' });

    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    await vi.waitFor(() =>
      expect(el.textContent).toContain(
        'Your reservation link was verified, but sign-in could not complete.'
      )
    );
    expect(redeemMagicLink).toHaveBeenCalledTimes(1);

    // Clicking Try Again retries ONLY signInWithMagicCustomToken with retained token
    const retryBtn = el.querySelector('button') as HTMLButtonElement;
    expect(retryBtn.textContent?.trim()).toBe('Try Again');
    retryBtn.click();
    await fixture.whenStable();

    expect(redeemMagicLink).toHaveBeenCalledTimes(1);
    expect(signInWithMagicCustomToken).toHaveBeenCalledTimes(2);
    expect(signInWithMagicCustomToken).toHaveBeenNthCalledWith(2, 'tok-retained');
    expect(navigateSpy).toHaveBeenCalledWith(['/trips', '904218'], { replaceUrl: true });
  });

  it('retries only trip navigation when sign-in succeeds but router.navigate fails', async () => {
    const redeemMock = vi.fn().mockResolvedValue({
      status: 'redeemed',
      customToken: 'tok-signed-in',
      legID: '904218',
    });

    const { fixture, redeemMagicLink, signInWithMagicCustomToken, navigateSpy } = setup({
      code: validCode,
      currentUser: null,
      redeemMock,
    });
    navigateSpy
      .mockRejectedValueOnce(new Error('chunk load error'))
      .mockResolvedValueOnce(true);

    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    await vi.waitFor(() =>
      expect(el.textContent).toContain('You are signed in, but we could not open your trip page.')
    );
    expect(redeemMagicLink).toHaveBeenCalledTimes(1);
    expect(signInWithMagicCustomToken).toHaveBeenCalledTimes(1);

    (el.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();

    expect(redeemMagicLink).toHaveBeenCalledTimes(1);
    expect(signInWithMagicCustomToken).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledTimes(2);
  });
});
