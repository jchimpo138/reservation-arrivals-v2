import { DOCUMENT, inject } from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  type ViewTransitionInfo,
} from '@angular/router';
import { first } from 'rxjs';

function pagePath(root: ActivatedRouteSnapshot): string {
  return (root.firstChild?.url ?? []).join('/');
}

/**
 * Fades only between two different pages, and never for visitors who prefer reduced motion.
 *
 * The browser fades pictures of what has a `view-transition-name`, and a picture ignores clicks.
 * So only the old page gets a name. The new one is live from the start, below the fading picture.
 */
export function fadeOutOldPage({ transition, from, to }: ViewTransitionInfo): void {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || pagePath(from) === pagePath(to)) {
    transition.skipTransition();
    return;
  }

  const main = inject(DOCUMENT).querySelector('main');
  main?.style.setProperty('view-transition-name', 'old-page');
  // Comes after the picture of the old page is taken, and before the new page is drawn
  inject(Router)
    .events.pipe(first((event) => event instanceof NavigationEnd))
    .subscribe(() => main?.style.removeProperty('view-transition-name'));
}
