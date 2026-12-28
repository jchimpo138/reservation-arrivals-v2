import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type {
  SetPickupDeclinedRequest,
  SetPickupDeclinedResponse,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export type PickupChoiceResult = SetPickupDeclinedResponse['outcome'] | 'failed';

@Service()
export class PickupService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  /** Saves whether the guest makes their own way to the resort. */
  async setDeclined(legID: string, pickupDeclined: boolean): Promise<PickupChoiceResult> {
    const callable = httpsCallable<SetPickupDeclinedRequest, SetPickupDeclinedResponse>(
      this.firebase.functions,
      'setPickupDeclined',
    );
    try {
      return (await callable({ legID, pickupDeclined })).data.outcome;
    } catch {
      return 'failed';
    }
  }
}
