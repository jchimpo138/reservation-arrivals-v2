import { Component, effect, inject, resource, untracked } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from './core/auth-service';
import { ResortsService } from './core/resorts-service';
import { WakeUpService } from './core/wake-up-service';
import { ResortsMenu } from './resorts-menu';

/** Offers each account only the pages it may open. Empty until the server has said which. */
@Component({
  selector: 'app-main-nav',
  imports: [ResortsMenu, RouterLink, RouterLinkActive],
  templateUrl: './main-nav.html',
  styleUrl: './main-nav.css',
})
export class MainNav {
  private readonly authService = inject(AuthService);
  private readonly resortsService = inject(ResortsService);
  private readonly router = inject(Router);
  private readonly wakeUpService = inject(WakeUpService);

  private readonly account = resource({
    params: () => this.authService.user()?.uid,
    loader: ({ params: uid }) => this.resortsService.load(uid),
  });
  protected readonly access = this.account.value;

  constructor() {
    // If the access couldn't be loaded, this brings the menu back on the next page
    effect(() => {
      if (this.router.lastSuccessfulNavigation()) {
        untracked(() => this.account.reload());
      }
    });
    // Checked again on every page, because functions that nobody uses go back to sleep
    effect(() => {
      const role = this.access()?.role;
      if (role && this.router.lastSuccessfulNavigation()) {
        this.wakeUpService.wakeFor(role);
      }
    });
  }
}
