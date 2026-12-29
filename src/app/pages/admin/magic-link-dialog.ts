import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  input,
  output,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import type { Reservation } from '../../../../shared/flight-info.schema';
import { copyToClipboard } from '../../core/clipboard';
import { MagicLinkService } from '../../core/magic-link-service';

/** Creates the magic link that a guest would be sent, and shows it to copy. Sends nothing. */
@Component({
  selector: 'app-magic-link-dialog',
  imports: [DatePipe],
  templateUrl: './magic-link-dialog.html',
  styleUrl: './magic-link-dialog.css',
})
export class MagicLinkDialog {
  private readonly magicLinkService = inject(MagicLinkService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly reservation = input.required<Reservation>();
  readonly closed = output();

  protected readonly link = resource({
    params: () => this.reservation().legID,
    loader: ({ params: legID }) => this.magicLinkService.createMagicLink(legID),
  });
  protected readonly copyResult = signal<'copied' | 'blocked' | null>(null);

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected async copy(url: string): Promise<void> {
    this.copyResult.set((await copyToClipboard(url)) ? 'copied' : 'blocked');
  }

  /** Closing it this way gives keyboard focus back to the button that opened it. */
  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
