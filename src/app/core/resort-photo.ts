import { RESORTS } from '../../../shared/resorts';

export type ResortPhotoSize = 'hero' | 'card' | 'thumb';

const DEFAULT_ID = 'wyndham-grand-cancun';

const ID_BY_ID: ReadonlyMap<string, string> = new Map(
  RESORTS.map((resort) => [resort.id, resort.id]),
);

const ID_BY_NAME: ReadonlyMap<string, string> = new Map(
  RESORTS.map((resort) => [resort.name.toLowerCase(), resort.id]),
);

function buildPhotoPath(id: string, size: ResortPhotoSize): string {
  if (size === 'card') {
    return `/images/resorts/cards/${id}.webp`;
  }
  if (size === 'thumb') {
    return `/images/resorts/thumbs/${id}.webp`;
  }
  return `/images/resorts/${id}.webp`;
}

export function getResortPhotoById(
  resortId: string | undefined,
  size: ResortPhotoSize = 'hero',
): string {
  const resolved = (resortId && ID_BY_ID.get(resortId)) || DEFAULT_ID;
  return buildPhotoPath(resolved, size);
}

export function getResortPhotoByName(
  resortName: string | undefined,
  size: ResortPhotoSize = 'hero',
): string {
  const resolved = (resortName && ID_BY_NAME.get(resortName.toLowerCase())) || DEFAULT_ID;
  return buildPhotoPath(resolved, size);
}
