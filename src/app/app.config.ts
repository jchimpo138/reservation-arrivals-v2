import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  withRouterConfig,
  withViewTransitions,
} from '@angular/router';
import { routes } from './app.routes';
import { fadeOutOldPage } from './core/page-transition';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // PageLoadError tells the user, so the page that started the navigation doesn't have to
      withRouterConfig({ resolveNavigationPromiseOnError: true }),
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated: fadeOutOldPage,
      }),
    ),
  ],
};
