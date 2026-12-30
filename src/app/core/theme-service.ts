import { computed, DestroyRef, DOCUMENT, effect, inject, Service, signal } from '@angular/core';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'theme';

/** Browsers that block site data throw on every use of localStorage. */
function readChoice(): Theme | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

function saveChoice(choice: Theme | null): void {
  try {
    if (choice) {
      localStorage.setItem(STORAGE_KEY, choice);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // The choice then lasts until the page is reloaded
  }
}

/** Follows the device's light or dark setting, until the visitor picks the other one. */
@Service()
export class ThemeService {
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly deviceTheme = signal<Theme>('light');
  private readonly choice = signal(readChoice());
  readonly theme = computed(() => this.choice() ?? this.deviceTheme());

  constructor() {
    const deviceDark = window.matchMedia?.('(prefers-color-scheme: dark)');
    const readDevice = () => this.deviceTheme.set(deviceDark?.matches ? 'dark' : 'light');
    readDevice();
    deviceDark?.addEventListener('change', readDevice);
    inject(DestroyRef).onDestroy(() => deviceDark?.removeEventListener('change', readDevice));

    // Without the attribute, styles.css follows the device by itself
    effect(() => {
      const choice = this.choice();
      if (choice) {
        this.root.dataset['theme'] = choice;
      } else {
        delete this.root.dataset['theme'];
      }
    });
  }

  toggle(): void {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    // Back to the device's own setting is no longer a choice, so the site follows the device again
    const choice = next === this.deviceTheme() ? null : next;
    this.choice.set(choice);
    saveChoice(choice);
  }
}
