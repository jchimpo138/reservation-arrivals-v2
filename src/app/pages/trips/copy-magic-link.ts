import { Component, inject, input, signal } from '@angular/core';
import { MAGIC_LINK_DAYS_AFTER_CHECK_IN } from '../../../../shared/flight-info.schema';
import { MagicLinkService } from '../../core/magic-link-service';

type CopyState =
  | { readonly status: 'idle' | 'generating' | 'error' }
  | { readonly status: 'ready'; readonly url: string; readonly copied: boolean };

/** Creates a sign-in link for one trip and copies it, or shows it to copy by hand. */
@Component({
  selector: 'app-copy-magic-link',
  templateUrl: './copy-magic-link.html',
  styleUrl: './copy-magic-link.css',
})
export class CopyMagicLink {
  private readonly magicLinkService = inject(MagicLinkService);

  readonly legID = input.required<string>();

  protected readonly daysAfterCheckIn = MAGIC_LINK_DAYS_AFTER_CHECK_IN;
  protected readonly state = signal<CopyState>({ status: 'idle' });

  protected async copyLink(): Promise<void> {
    this.state.set({ status: 'generating' });
    try {
      const { url } = await this.magicLinkService.createMagicLink(this.legID());
      this.state.set({ status: 'ready', url, copied: await this.copyToClipboard(url) });
    } catch {
      this.state.set({ status: 'error' });
    }
  }

  private async copyToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false; // Blocked by the browser, or not a secure page
    }
  }
}
