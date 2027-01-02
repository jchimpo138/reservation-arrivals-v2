import { Component, input } from '@angular/core';

/** Visual airport-to-resort pickup route shown on a confirmed flight summary. */
@Component({
  selector: 'app-transfer-route',
  templateUrl: './transfer-route.html',
  styleUrl: './transfer-route.css',
})
export class TransferRoute {
  readonly airport = input.required<string>();
  readonly resortName = input.required<string>();
}
