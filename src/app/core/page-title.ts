import { APP_TITLE } from '../../../shared/flight-info.schema';

export function pageTitle(page: string): string {
  return `${page} | ${APP_TITLE}`;
}
