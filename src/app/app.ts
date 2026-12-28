import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { APP_TITLE } from '../../shared/flight-info.schema';

@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly title = signal(APP_TITLE);
}
