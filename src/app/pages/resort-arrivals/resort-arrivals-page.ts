import { Component, computed, DestroyRef, inject, linkedSignal, resource } from '@angular/core';
import { formatLocalIsoDate, type ResortArrivals } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { LocalTimePipe } from '../../core/local-time-pipe';
import { ResortArrivalsService } from '../../core/resort-arrivals-service';
import { ArrivalsBoard } from './arrivals-board';

export const REFRESH_INTERVAL_MS = 60_000;

interface ArrivalsList {
  readonly kind: 'ready';
  readonly arrivals: ResortArrivals;
  /** The day the list was loaded, as `YYYY-MM-DD`, and the time as 24-hour `HH:mm`. */
  readonly today: string;
  readonly updatedAt: string;
}

type Reply = ArrivalsList | { readonly kind: 'denied' | 'error' };

interface ListSource {
  readonly uid: string | undefined;
  readonly reply: Reply | undefined;
}

@Component({
  selector: 'app-resort-arrivals-page',
  imports: [ArrivalsBoard, LocalTimePipe],
  host: { '(document:visibilitychange)': 'refreshIfVisible()' },
  templateUrl: './resort-arrivals-page.html',
  styleUrl: './resort-arrivals-page.css',
})
export class ResortArrivalsPage {
  private readonly service = inject(ResortArrivalsService);
  private readonly authService = inject(AuthService);

  private readonly uid = computed(() => this.authService.user()?.uid);
  /** The newest reply. A change of account drops it, along with any request still under way. */
  private readonly reply = resource({
    params: () => this.uid(),
    loader: () => this.load(),
  });

  /** Outlives a failed refresh, but not a change of account or losing access. */
  protected readonly list = linkedSignal<ListSource, ArrivalsList | null>({
    source: () => ({ uid: this.uid(), reply: this.reply.value() }),
    computation: ({ uid, reply }, previous) => {
      if (reply?.kind === 'ready') {
        return reply;
      }
      const isFailedRefresh = reply?.kind === 'error' && previous?.source.uid === uid;
      return (isFailedRefresh && previous?.value) || null;
    },
  });

  protected readonly status = computed(() => {
    if (this.list()) {
      return 'ready';
    }
    const reply = this.reply.value();
    return !reply || this.reply.isLoading() ? 'loading' : reply.kind;
  });
  protected readonly refreshing = this.reply.isLoading;
  protected readonly refreshFailed = computed(() => this.reply.value()?.kind === 'error');

  constructor() {
    const timer = setInterval(() => this.refreshIfVisible(), REFRESH_INTERVAL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected refresh(): void {
    this.reply.reload();
  }

  protected refreshIfVisible(): void {
    if (document.visibilityState === 'visible' && this.status() === 'ready') {
      this.refresh();
    }
  }

  private async load(): Promise<Reply> {
    const today = formatLocalIsoDate();
    const result = await this.service.load(today);
    return result.kind === 'ready'
      ? { ...result, today, updatedAt: new Date().toTimeString().slice(0, 5) }
      : { kind: result.kind };
  }
}
