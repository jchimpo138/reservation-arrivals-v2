import { Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import type { ResortLink } from '../../shared/flight-info.schema';

/** A drop-down list that opens each resort's arrivals. */
@Component({
  selector: 'app-resorts-menu',
  imports: [RouterLink, RouterLinkActive],
  host: {
    '(document:click)': 'closeFromOutside($event.target)',
    '(focusout)': 'closeFromOutside($event.relatedTarget)',
    '(keydown.escape)': 'closeAndFocusButton()',
  },
  templateUrl: './resorts-menu.html',
  styleUrl: './resorts-menu.css',
})
export class ResortsMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');

  readonly resorts = input.required<readonly ResortLink[]>();
  protected readonly open = signal(false);

  protected toggle(): void {
    this.open.update((open) => !open);
  }

  /** `target` is what was clicked or got the focus. It is null when nothing got the focus. */
  protected closeFromOutside(target: EventTarget | null): void {
    if (target instanceof Node && !this.host.nativeElement.contains(target)) {
      this.open.set(false);
    }
  }

  protected closeAndFocusButton(): void {
    if (this.open()) {
      this.open.set(false);
      this.button().nativeElement.focus();
    }
  }
}
