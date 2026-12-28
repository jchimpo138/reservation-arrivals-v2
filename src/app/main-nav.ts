import { Component, effect, inject, resource, untracked } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from './core/auth-service';
import { ResortsService } from './core/resorts-service';
import { ResortsMenu } from './resorts-menu';

/** The menu for testers, the only accounts that can open more than one resort. */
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

  private readonly list = resource({
    params: () => this.authService.user()?.uid,
    loader: ({ params: uid }) => this.resortsService.load(uid),
    defaultValue: [],
  });
  protected readonly resorts = this.list.value;

  constructor() {
    // If the list couldn't be loaded, this brings the menu back on the next page
    effect(() => {
      if (this.router.lastSuccessfulNavigation()) {
        untracked(() => this.list.reload());
      }
    });
  }
}
