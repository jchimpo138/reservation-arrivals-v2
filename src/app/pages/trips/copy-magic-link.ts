import { Component, inject, input, signal } from '@angular/core';
import { copyToClipboard } from '../../core/clipboard';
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

  protected readonly state = signal<CopyState>({ status: 'idle' });

  protected async copyLink(): Promise<void> {
    this.state.set({ status: 'generating' });
    try {
      const { url } = await this.magicLinkService.createMagicLink(this.legID());
      this.state.set({ status: 'ready', url, copied: await copyToClipboard(url) });
    } catch {
      this.state.set({ status: 'error' });
    }
  }
}
