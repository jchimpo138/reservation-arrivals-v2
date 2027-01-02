import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { LinkedTrip } from '../../core/magic-link-dialog';
import { MagicLinkService } from '../../core/magic-link-service';

/** Asks before cancelling every magic link that was made for a trip, and says whether it worked. */
@Component({
  selector: 'app-cancel-links-dialog',
  imports: [DatePipe],
  templateUrl: './cancel-links-dialog.html',
  styleUrl: '../../core/magic-link-dialog.css',
})
export class CancelLinksDialog {
  private readonly magicLinkService = inject(MagicLinkService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');

  readonly trip = input.required<LinkedTrip>();
  readonly cancelled = output();
  readonly closed = output();

  protected readonly state = signal<'asking' | 'cancelling' | 'failed' | 'done'>('asking');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected async cancelLinks(): Promise<void> {
    if (this.state() === 'cancelling') {
      return;
    }
    this.state.set('cancelling');
    try {
      await this.magicLinkService.cancelMagicLinks(this.trip().legID);
    } catch {
      this.state.set('failed');
      return;
    }
    this.state.set('done');
    this.closeButton().nativeElement.focus(); // The button that had it goes away
    this.cancelled.emit();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
