import { Pipe, type PipeTransform } from '@angular/core';

/** Shows a moment on the viewer's own clock: "Dec 29, 9:14 PM", or "Dec 29, 21:14" for most others. */
@Pipe({ name: 'localDateTime' })
export class LocalDateTimePipe implements PipeTransform {
  transform(atMs: number, locale?: string): string {
    const date = new Date(atMs);
    const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `${day}, ${date.toLocaleTimeString(locale, { timeStyle: 'short' })}`;
  }
}
