import type { ActivatedRouteSnapshot, ViewTransitionInfo } from '@angular/router';

function pagePath(root: ActivatedRouteSnapshot): string {
  return (root.firstChild?.url ?? []).join('/');
}

/** Fades only between two different pages, and never for visitors who prefer reduced motion. */
export function skipNeedlessTransition({ transition, from, to }: ViewTransitionInfo): void {
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || pagePath(from) === pagePath(to)) {
    transition.skipTransition();
  }
}
