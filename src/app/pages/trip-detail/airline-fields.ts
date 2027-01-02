import { Component, computed, ElementRef, input, signal, viewChild } from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import {
  normalizeFlightNumber,
  type FlightInfoFieldErrors,
} from '../../../../shared/flight-info.schema';
import { AIRLINES, applyAirlineCode, findAirlineCode, findOtherAirline } from './airline-codes';

function normalizeQuery(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

/** Airline and flight number. Choosing a listed airline fills in the start of the flight number. */
@Component({
  selector: 'app-airline-fields',
  imports: [FormField],
  host: {
    '(document:pointerdown)': 'closeIfOutside($event)',
  },
  templateUrl: './airline-fields.html',
  styleUrl: './airline-fields.css',
})
export class AirlineFields {
  readonly airline = input.required<FieldTree<string>>();
  readonly flightNumber = input.required<FieldTree<string>>();
  readonly errors = input.required<FlightInfoFieldErrors>();
  readonly errorRole = input.required<'alert' | null>();

  private readonly combobox = viewChild<ElementRef<HTMLElement>>('combobox');
  private readonly airlineInput = viewChild<ElementRef<HTMLInputElement>>('airlineInput');

  /** The code last filled in for the guest, so it can follow a change of airline. */
  private readonly suggestedCode = signal('');
  protected readonly open = signal(false);
  protected readonly activeIndex = signal(-1);

  protected readonly filteredAirlines = computed(() => {
    const query = normalizeQuery(this.airline()().value());
    if (!query) {
      return AIRLINES;
    }

    const startsWith: (typeof AIRLINES)[number][] = [];
    const contains: (typeof AIRLINES)[number][] = [];

    for (const option of AIRLINES) {
      const name = normalizeQuery(option.name);
      const code = option.code.toLowerCase();
      if (name.startsWith(query) || code === query) {
        startsWith.push(option);
      } else if (name.includes(query) || code.startsWith(query)) {
        contains.push(option);
      }
    }
    return [...startsWith, ...contains];
  });

  /**
   * The single unambiguous match for Tab completion (exact IATA code, unique starts-with match,
   * or sole remaining result). Returns `null` when multiple airlines match so custom airline
   * names aren't overwritten unexpectedly.
   */
  private readonly unambiguousMatch = computed(() => {
    const query = normalizeQuery(this.airline()().value());
    if (!query) {
      return null;
    }
    const options = this.filteredAirlines();
    if (options.length === 1) {
      return options[0];
    }
    const exactCodeMatches = options.filter((o) => o.code.toLowerCase() === query);
    if (exactCodeMatches.length === 1) {
      return exactCodeMatches[0];
    }
    const prefixMatches = options.filter((o) => normalizeQuery(o.name).startsWith(query));
    if (prefixMatches.length === 1) {
      return prefixMatches[0];
    }
    return null;
  });

  protected readonly dropdownOpen = computed(
    () => this.open() && !this.airline()().disabled() && this.filteredAirlines().length > 0,
  );

  protected readonly isAirlineValid = computed(
    () =>
      !this.errors().airline &&
      this.airline()().value().trim().length > 0 &&
      this.airline()().errors().length === 0,
  );

  protected readonly isFlightNumberValid = computed(
    () =>
      !this.errors().flightNumber &&
      this.flightNumber()().value().trim().length > 0 &&
      this.flightNumber()().errors().length === 0,
  );

  /** Codeshares make this normal, so it only asks the guest to check and never blocks them. */
  protected readonly otherAirlineNote = computed(() => {
    const airline = this.airline()().value();
    const typed = normalizeFlightNumber(this.flightNumber()().value());
    const other = findOtherAirline(airline, applyAirlineCode(typed, '', findAirlineCode(airline)));
    return (
      other &&
      `Note: ${other.code} is usually ${other.name}. That's fine for a codeshare, but please check that the airline and flight number match your ticket.`
    );
  });

  protected readonly flightNumberDescribedBy = computed(() =>
    [
      this.errors().flightNumber && 'err-flight-number',
      this.otherAirlineNote() && 'warn-flight-number',
      'hint-flight-number',
    ]
      .filter(Boolean)
      .join(' '),
  );

  protected readonly activeOptionId = computed(() => {
    const index = this.activeIndex();
    return this.dropdownOpen() && index >= 0 && index < this.filteredAirlines().length
      ? `airline-option-${index}`
      : null;
  });

  /** Stays closed while the field shows an error, because the list would cover the message. */
  protected onAirlineFocus(): void {
    const field = this.airline()();
    if (!field.touched() || field.valid()) {
      this.openList();
    }
  }

  protected openList(): void {
    this.open.set(true);
    this.activeIndex.set(-1);
  }

  protected onAirlineInput(): void {
    this.openList();
    this.completeFlightNumber();
  }

  protected toggleDropdown(event: MouseEvent): void {
    event.preventDefault();
    const next = !this.open();
    this.open.set(next);
    this.activeIndex.set(-1);
    if (next) {
      this.airlineInput()?.nativeElement.focus();
    }
  }

  protected selectAirline(name: string): void {
    this.airline()().value.set(name);
    this.completeFlightNumber();
    this.open.set(false);
    this.activeIndex.set(-1);
  }

  protected onAirlineKeydown(event: KeyboardEvent): void {
    const options = this.filteredAirlines();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.open()) {
        this.open.set(true);
        this.activeIndex.set(options.length > 0 ? 0 : -1);
      } else if (options.length > 0) {
        const next = (this.activeIndex() + 1) % options.length;
        this.activeIndex.set(next);
        this.scrollOptionIntoView(next);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (this.open() && options.length > 0) {
        const current = this.activeIndex();
        const prev = current <= 0 ? options.length - 1 : current - 1;
        this.activeIndex.set(prev);
        this.scrollOptionIntoView(prev);
      }
    } else if (event.key === 'Enter' && this.dropdownOpen() && this.activeIndex() >= 0) {
      event.preventDefault();
      const chosen = options[this.activeIndex()];
      if (chosen) {
        this.selectAirline(chosen.name);
      }
    } else if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      this.open.set(false);
      this.activeIndex.set(-1);
    } else if (event.key === 'Tab') {
      if (!event.shiftKey && this.dropdownOpen()) {
        const chosen =
          this.activeIndex() >= 0 ? options[this.activeIndex()] : this.unambiguousMatch();
        if (chosen) {
          this.selectAirline(chosen.name);
          return;
        }
      }
      this.open.set(false);
      this.activeIndex.set(-1);
    }
  }

  protected closeIfOutside(event: Event): void {
    if (!this.open()) {
      return;
    }
    const target = event.target as Node | null;
    if (target && !this.combobox()?.nativeElement.contains(target)) {
      this.open.set(false);
      this.activeIndex.set(-1);
    }
  }

  /** Tidies the flight number and adds the chosen airline's code if the guest hasn't typed one. */
  protected completeFlightNumber(): void {
    const flightNumber = this.flightNumber()().value;
    const typed = normalizeFlightNumber(flightNumber());
    const code = findAirlineCode(this.airline()().value());
    const completed = applyAirlineCode(typed, this.suggestedCode(), code);
    if (completed !== typed) {
      this.suggestedCode.set(code);
    }
    flightNumber.set(completed);
  }

  /** Tabbing in selects the whole value, so typing the number would replace the suggested code. */
  protected placeCaretAfterCode(input: HTMLInputElement): void {
    if (input.value !== '' && input.value === this.suggestedCode()) {
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  private scrollOptionIntoView(index: number): void {
    const el = this.combobox()?.nativeElement.querySelector<HTMLElement>(
      `#airline-option-${index}`,
    );
    el?.scrollIntoView?.({ block: 'nearest' });
  }
}
