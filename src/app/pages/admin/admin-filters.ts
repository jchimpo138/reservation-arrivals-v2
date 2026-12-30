/** An empty string leaves that filter out. */
export interface AdminFilters<Kind extends string> {
  readonly search: string;
  readonly resortName: string;
  /** What the last drop-down list filters by. */
  readonly kind: Kind | '';
}

export const NO_FILTERS = { search: '', resortName: '', kind: '' } as const;

/** Ignores case and accents, so "joaquin" finds "Joaquín". */
function simplify(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Keeps what passes every filter. Each word of the search has to be in one of the `searchable` texts. */
export function applyFilters<T extends { readonly resortName: string }, Kind extends string>(
  items: readonly T[],
  { search, resortName, kind }: AdminFilters<Kind>,
  searchable: (item: T) => ReadonlyArray<string | number | undefined>,
  isKind: (item: T, kind: Kind) => boolean,
): T[] {
  const words = simplify(search).split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = simplify(searchable(item).join(' '));
    return (
      words.every((word) => text.includes(word)) &&
      (!resortName || item.resortName === resortName) &&
      (!kind || isKind(item, kind))
    );
  });
}
