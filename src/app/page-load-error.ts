import { Component, effect, ElementRef, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationError, NavigationStart, Router } from '@angular/router';
import { filter, map } from 'rxjs';

/**
 * Says when a page can't be opened, usually because its code moved in a site update. Only a full
 * page load gets the new version. That clears unsent details, so it is left to the user.
 */
@Component({
  selector: 'app-page-load-error',
  styleUrl: './page-load-error.css',
  template: `
    @if (failedUrl(); as url) {
      <div #message class="banner banner-danger page-load-error" role="alert" tabindex="-1">
        <p>
          <strong>We couldn't open that page.</strong> The site may have been updated, or your
          connection may have dropped. Check your connection, then choose Reload Page. Anything you
          haven't sent yet will be cleared.
        </p>
        <a class="btn" [href]="url">Reload Page</a>
      </div>
    }
  `,
})
export class PageLoadError {
  private readonly message = viewChild<ElementRef<HTMLElement>>('message');
  protected readonly failedUrl = toSignal(
    inject(Router).events.pipe(
      filter((event) => event instanceof NavigationStart || event instanceof NavigationError),
      map((event) => (event instanceof NavigationError ? event.url : null)),
    ),
    { initialValue: null },
  );

  constructor() {
    // Also scrolls up to it, for someone who followed a link further down the page
    effect(() => this.message()?.nativeElement.focus());
  }
}
