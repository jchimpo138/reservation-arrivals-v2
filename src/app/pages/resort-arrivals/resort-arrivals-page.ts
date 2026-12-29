import { NgOptimizedImage } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  resource,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import type { ResortArrivals } from '../../../../shared/flight-info.schema';
import { AuthService } from '../../core/auth-service';
import { LocalTimePipe } from '../../core/local-time-pipe';
import { MagicLinkDialog, type LinkedTrip } from '../../core/magic-link-dialog';
import { pageTitle } from '../../core/page-title';
import { getResortPhotoById, getResortPhotoByName } from '../../core/resort-photo';
import { ResortArrivalsService } from '../../core/resort-arrivals-service';
import { ArrivalsBoard } from './arrivals-board';

export const REFRESH_INTERVAL_MS = 60_000;

interface ArrivalsList {
  readonly kind: 'ready';
  readonly arrivals: ResortArrivals;
  /** When the list was loaded, on the viewer's own clock, as 24-hour `HH:mm`. */
  readonly updatedAt: string;
}

type Reply = ArrivalsList | { readonly kind: 'denied' | 'error' };

interface ListRequest {
  readonly resortId: string | undefined;
}

interface ListSource {
  readonly request: ListRequest | undefined;
  readonly reply: Reply | undefined;
}

@Component({
  selector: 'app-resort-arrivals-page',
  imports: [ArrivalsBoard, LocalTimePipe, MagicLinkDialog, NgOptimizedImage],
  host: { '(document:visibilitychange)': 'refreshIfVisible()' },
  templateUrl: './resort-arrivals-page.html',
  styleUrl: './resort-arrivals-page.css',
})
export class ResortArrivalsPage {
  private readonly service = inject(ResortArrivalsService);
  private readonly authService = inject(AuthService);

  /** From the page's address. Left out on the page that opens the account's own resort. */
  readonly resortId = input<string>();

  private readonly request = computed<ListRequest | undefined>(() =>
    this.authService.user() ? { resortId: this.resortId() } : undefined,
  );
  /** The newest reply. A change of account or resort drops it, and any request under way. */
  private readonly reply = resource({
    params: () => this.request(),
    loader: ({ params }) => this.load(params),
  });

  /** Outlives a failed refresh, but not a change of account or resort, or losing access. */
  protected readonly list = linkedSignal<ListSource, ArrivalsList | null>({
    source: () => ({ request: this.request(), reply: this.reply.value() }),
    computation: ({ request, reply }, previous) => {
      if (reply?.kind === 'ready') {
        return reply;
      }
      const isFailedRefresh = reply?.kind === 'error' && previous?.source.request === request;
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
  /** Whose magic link is being shown. Closes with a change of account or resort. */
  protected readonly linkFor = linkedSignal<ListRequest | undefined, LinkedTrip | null>({
    source: this.request,
    computation: () => null,
  });
  protected readonly photoUrl = computed(() => {
    const id = this.resortId();
    if (id) {
      return getResortPhotoById(id, 'thumb');
    }
    return getResortPhotoByName(this.list()?.arrivals.resortName, 'thumb');
  });

  constructor() {
    const timer = setInterval(() => this.refreshIfVisible(), REFRESH_INTERVAL_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    const title = inject(Title);
    effect(() => {
      const list = this.list();
      if (list) {
        title.setTitle(pageTitle(list.arrivals.resortName));
      }
    });
  }

  protected refresh(): void {
    this.reply.reload();
  }

  protected refreshIfVisible(): void {
    if (document.visibilityState === 'visible' && this.status() === 'ready') {
      this.refresh();
    }
  }

  private async load({ resortId }: ListRequest): Promise<Reply> {
    const result = await this.service.load(resortId);
    return result.kind === 'ready'
      ? { ...result, updatedAt: new Date().toTimeString().slice(0, 5) }
      : { kind: result.kind };
  }
}
