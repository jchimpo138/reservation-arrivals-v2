import { Pipe, type PipeTransform } from '@angular/core';

/**
 * Shows a stored 24-hour `HH:mm` time the way the browser's own time picker does: "2:35 PM" for US
 * visitors, "14:35" for most others.
 */
@Pipe({ name: 'localTime' })
export class LocalTimePipe implements PipeTransform {
  transform(time: string, locale?: string): string {
    const date = new Date(`1970-01-01T${time}:00Z`);
    return Number.isNaN(date.getTime())
      ? time
      : date.toLocaleTimeString(locale, { timeStyle: 'short', timeZone: 'UTC' });
  }
}
