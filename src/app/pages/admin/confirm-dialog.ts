import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { LinkedTrip } from '../../core/magic-link-dialog';

export interface Confirmation {
  readonly heading: string;
  /** What is about to happen. */
  readonly question: string;
  /** The button that does it, and what it says meanwhile. */
  readonly confirm: string;
  readonly busy: string;
  /** The button that leaves everything as it is. */
  readonly keep: string;
  readonly done: string;
  readonly failed: string;
  readonly action: (legID: string) => Promise<void>;
}

/** Asks before doing something for a trip's guest, and says whether it worked. */
@Component({
  selector: 'app-confirm-dialog',
  imports: [DatePipe],
  templateUrl: './confirm-dialog.html',
  styleUrl: '../../core/magic-link-dialog.css',
})
export class ConfirmDialog {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');

  readonly trip = input.required<LinkedTrip>();
  readonly confirmation = input.required<Confirmation>();
  readonly closed = output();

  protected readonly state = signal<'asking' | 'busy' | 'failed' | 'done'>('asking');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected async confirm(): Promise<void> {
    if (this.state() === 'busy') {
      return;
    }
    this.state.set('busy');
    try {
      await this.confirmation().action(this.trip().legID);
    } catch {
      this.state.set('failed');
      return;
    }
    this.state.set('done');
    this.closeButton().nativeElement.focus(); // The button that had it goes away
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
