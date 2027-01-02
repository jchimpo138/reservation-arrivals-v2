import { computed, inject, resource, untracked, type Signal } from '@angular/core';
import type { AdminResult } from '../../core/admin-service';
import { AuthService } from '../../core/auth-service';

interface LoadInfo {
  /** On the viewer's own clock, as 24-hour `HH:mm`. */
  readonly updatedAt: string;
  readonly refreshFailed: boolean;
}

export interface AdminList<Data> {
  readonly status: Signal<'loading' | 'ready' | 'denied' | 'error'>;
  /** `null` unless the status is `ready`. */
  readonly loaded: Signal<(Data & LoadInfo) | null>;
  readonly refreshing: Signal<boolean>;
  refresh(): void;
}

/**
 * Loads what an Admin page lists. Another account starts over with an empty list, and a failed
 * refresh keeps the one that is on the page. Only works where `inject()` does.
 */
export function createAdminList<Data>(load: () => Promise<AdminResult<Data>>): AdminList<Data> {
  const authService = inject(AuthService);
  const reply = resource<AdminResult<Data & LoadInfo>, string | undefined>({
    params: () => authService.user()?.uid,
    loader: async (): Promise<AdminResult<Data & LoadInfo>> => {
      const current = untracked(loaded);
      const result = await load();
      if (result.kind === 'ready') {
        const updatedAt = new Date().toTimeString().slice(0, 5);
        return { ...result, updatedAt, refreshFailed: false };
      }
      return result.kind === 'error' && current
        ? { ...current, kind: 'ready', refreshFailed: true }
        : result;
    },
  });
  const loaded: Signal<(Data & LoadInfo) | null> = computed(() => {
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
