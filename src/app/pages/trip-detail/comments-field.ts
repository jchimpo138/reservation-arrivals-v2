import { Component, computed, input } from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import { COMMENTS_MAX_LENGTH } from '../../../../shared/flight-info.schema';
import { COMMON_COMMENTS, hasComment, toggleComment } from './common-comments';

/** The comments box, with chips that add or remove common requests. */
@Component({
  selector: 'app-comments-field',
  imports: [FormField],
  templateUrl: './comments-field.html',
  styleUrl: './comments-field.css',
})
export class CommentsField {
  readonly comments = input.required<FieldTree<string>>();
  readonly error = input<string>();
  readonly errorRole = input.required<'alert' | null>();

  protected readonly maxLength = COMMENTS_MAX_LENGTH;
  protected readonly length = computed(() => this.comments()().value().length);
  protected readonly chips = computed(() => {
    const field = this.comments()();
    const text = field.value();
    return COMMON_COMMENTS.map((phrase) => {
      const included = hasComment(text, phrase);
      const fits = included || toggleComment(text, phrase).length <= COMMENTS_MAX_LENGTH;
      return { phrase, included, disabled: field.disabled() || !fits };
    });
  });

  protected toggle(phrase: string): void {
    this.comments()().value.update((text) => toggleComment(text, phrase));
  }
}
