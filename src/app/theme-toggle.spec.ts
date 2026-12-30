import { TestBed } from '@angular/core/testing';
import { ThemeToggle } from './theme-toggle';

describe('ThemeToggle', () => {
  const root = document.documentElement;
  let deviceDark: boolean;
  let deviceChanged: () => void;

  /** Starts the app again, as reloading the page does. */
  async function open() {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(ThemeToggle);
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
    return {
      label: () => button.getAttribute('aria-label'),
      press: async () => {
        button.click();
        await fixture.whenStable();
      },
      changeDevice: async (dark: boolean) => {
        deviceDark = dark;
        deviceChanged();
        await fixture.whenStable();
      },
    };
  }

  beforeEach(() => {
    localStorage.clear();
    deviceDark = false;
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return deviceDark;
      },
      addEventListener: (_: string, listener: () => void) => (deviceChanged = listener),
      removeEventListener: () => undefined,
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    delete root.dataset['theme'];
  });

  it('follows the device until the visitor picks a mode', async () => {
    const toggle = await open();
    expect(toggle.label()).toBe('Switch to dark mode');
    await toggle.changeDevice(true);
    expect(toggle.label()).toBe('Switch to light mode');
    expect(root.dataset['theme']).toBeUndefined();
  });

  it('switches to the other mode, and remembers it on the next visit', async () => {
    await (await open()).press();
    expect(root.dataset['theme']).toBe('dark');
    delete root.dataset['theme'];

    const nextVisit = await open();
    expect(root.dataset['theme']).toBe('dark');
    expect(nextVisit.label()).toBe('Switch to light mode');
  });

  it('keeps the picked mode when the device changes', async () => {
    deviceDark = true;
    const toggle = await open();
    await toggle.press();
    await toggle.changeDevice(false);
    await toggle.changeDevice(true);
    expect(root.dataset['theme']).toBe('light');
  });

  it("follows the device again once the visitor is back at the device's mode", async () => {
    const toggle = await open();
    await toggle.press();
    await toggle.press();
    expect(root.dataset['theme']).toBeUndefined();
    expect(localStorage.length).toBe(0);
    await toggle.changeDevice(true);
    expect(toggle.label()).toBe('Switch to light mode');
  });

  it('ignores a saved value that is not a mode', async () => {
    localStorage.setItem('theme', 'purple');
    expect((await open()).label()).toBe('Switch to dark mode');
    expect(root.dataset['theme']).toBeUndefined();
  });

  it('still switches when the browser blocks site data', async () => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.stubGlobal('localStorage', {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
      clear: () => undefined,
    });
    const toggle = await open();
    await toggle.press();
    expect(root.dataset['theme']).toBe('dark');
    await toggle.press();
    expect(root.dataset['theme']).toBeUndefined();
  });
});
