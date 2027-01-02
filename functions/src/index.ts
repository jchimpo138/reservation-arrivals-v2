import './globalOptions'; // First, because each function reads the options when it is defined
import { getApps, initializeApp } from 'firebase-admin/app';

if (getApps().length === 0) {
  initializeApp();
}

export { cancelMagicLinks } from './cancelMagicLinks';
export { createMagicLink } from './createMagicLink';
export { ensureReviewerTrips } from './ensureReviewerTrips';
export { getActivity } from './getActivity';
export { getReservations } from './getReservations';
export { getResortArrivals } from './getResortArrivals';
export { getResorts } from './getResorts';
export { redeemMagicLink } from './redeemMagicLink';
export { refreshDemoGuests } from './refreshDemoGuests';
export { setAccountDisabled } from './setAccountDisabled';
export { setPickupDeclined } from './setPickupDeclined';
export { submitFlightInfo } from './submitFlightInfo';
