import { Component, computed, inject } from '@angular/core';
import { ThemeService } from './core/theme-service';

@Component({
  selector: 'app-theme-toggle',
  styleUrl: './theme-toggle.css',
  templateUrl: './theme-toggle.html',
})
export class ThemeToggle {
  protected readonly themeService = inject(ThemeService);
  protected readonly dark = computed(() => this.themeService.theme() === 'dark');
  protected readonly label = computed(() =>
    this.dark() ? 'Switch to light mode' : 'Switch to dark mode',
  );
}
