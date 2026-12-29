import { addDaysToIsoDate, type ResortPickup } from '../../../../shared/flight-info.schema';

export interface PickupDay {
  readonly date: string;
  /** "Yesterday, ", "Today, " or "Tomorrow, " in front of the date. Empty for any other day. */
  readonly label: string;
  readonly guests: number;
  readonly pickups: ResortPickup[];
}

/** Groups pickups by arrival day, keeping their order. */
export function groupByDay(pickups: readonly ResortPickup[], today: string): PickupDay[] {
  const labels: Record<string, string> = {
    [addDaysToIsoDate(today, -1)]: 'Yesterday, ',
    [today]: 'Today, ',
    [addDaysToIsoDate(today, 1)]: 'Tomorrow, ',
  };
  const byDate = new Map<string, ResortPickup[]>();
  for (const pickup of pickups) {
    const { arrivalDate } = pickup.flight;
    byDate.set(arrivalDate, [...(byDate.get(arrivalDate) ?? []), pickup]);
  }
  return [...byDate].map(([date, dayPickups]) => ({
    date,
    label: labels[date] ?? '',
    guests: dayPickups.reduce((sum, { flight }) => sum + flight.numOfGuests, 0),
    pickups: dayPickups,
  }));
}
