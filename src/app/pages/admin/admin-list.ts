import { computed, inject, resource, untracked, type Signal } from '@angular/core';
import type { AdminListResult } from '../../core/admin-service';
import { AuthService } from '../../core/auth-service';

interface LoadedList<T> {
  readonly kind: 'ready';
  readonly items: readonly T[];
  /** On the viewer's own clock, as 24-hour `HH:mm`. */
  readonly updatedAt: string;
  readonly refreshFailed: boolean;
}

type Reply<T> = LoadedList<T> | { readonly kind: 'denied' | 'error' };

export interface AdminList<T> {
  readonly status: Signal<'loading' | 'ready' | 'denied' | 'error'>;
  /** `null` unless the status is `ready`. */
  readonly loaded: Signal<LoadedList<T> | null>;
  readonly refreshing: Signal<boolean>;
  refresh(): void;
}

/**
 * Loads what an Admin page lists. Another account starts over with an empty list, and a failed
 * refresh keeps the one that is on the page. Only works where `inject()` does.
 */
export function createAdminList<T>(load: () => Promise<AdminListResult<T>>): AdminList<T> {
  const authService = inject(AuthService);
  const reply = resource<Reply<T>, string | undefined>({
    params: () => authService.user()?.uid,
    loader: async (): Promise<Reply<T>> => {
      const current = untracked(loaded);
      const result = await load();
      if (result.kind === 'ready') {
        const updatedAt = new Date().toTimeString().slice(0, 5);
        return { ...result, updatedAt, refreshFailed: false };
      }
      return result.kind === 'error' && current ? { ...current, refreshFailed: true } : result;
    },
  });
  const loaded: Signal<LoadedList<T> | null> = computed(() => {
    const value = reply.value();
    return value?.kind === 'ready' ? value : null;
  });
  const status = computed(() => {
    const value = reply.value();
    if (value?.kind === 'ready') {
      return 'ready';
    }
    return !value || reply.isLoading() ? 'loading' : value.kind;
  });
  return { status, loaded, refreshing: reply.isLoading, refresh: () => reply.reload() };
}
