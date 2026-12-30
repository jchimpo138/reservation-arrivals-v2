import { NgOptimizedImage } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { APP_TITLE } from '../../shared/flight-info.schema';
import { AuthService } from './core/auth-service';
import { MainNav } from './main-nav';
import { PageLoadError } from './page-load-error';
import { ThemeToggle } from './theme-toggle';

function routePath(url: string): string {
  return url.split('?')[0].split('#')[0];
}

function isPublicRoute(url: string): boolean {
  const path = routePath(url);
  return path === '/login' || path === '/magic-link';
}

@Component({
  imports: [MainNav, NgOptimizedImage, PageLoadError, RouterOutlet, RouterLink, ThemeToggle],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  protected readonly authService = inject(AuthService);
  protected readonly title = signal(APP_TITLE);
  protected readonly signingOut = signal(false);
  private readonly currentPath = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => routePath(this.router.url)),
      startWith(routePath(this.router.url)),
    ),
    { initialValue: routePath(this.router.url) },
  );
  protected readonly isLoginRoute = computed(() => this.currentPath() === '/login');
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');

  // Only redirect on an active signed-in -> signed-out transition (e.g. sign-out in another tab).
  // Never redirect cold-start signed-out visitors while lazy public routes (/magic-link) are loading;
  // initial protection of private routes is enforced by `authGuard`.
  private hadAuthenticatedUser = false;

  constructor() {
    effect(() => {
      if (!this.authService.authReady()) {
        return;
      }
      const user = this.authService.user();
      if (user !== null) {
        this.hadAuthenticatedUser = true;
        return;
      }
      if (this.hadAuthenticatedUser) {
        this.hadAuthenticatedUser = false;
        if (!isPublicRoute(this.router.url)) {
          void this.router.navigate(['/login'], { replaceUrl: true });
        }
      }
    });

    // Following a link removes it from the page, so keyboard focus moves on to the new page
    effect(() => {
      if (this.router.lastSuccessfulNavigation()?.previousNavigation) {
        this.main().nativeElement.focus();
      }
    });
  }

  protected async signOut(): Promise<void> {
    if (this.signingOut()) {
      return;
    }
    this.signingOut.set(true);
    try {
      await this.authService.signOut();
      this.hadAuthenticatedUser = false; // Goes to /login itself, below
      await this.router.navigate(['/login']);
    } finally {
      this.signingOut.set(false);
    }
  }
}
