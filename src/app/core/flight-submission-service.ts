import { inject, Service } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import type {
  FlightInfoFieldErrors,
  FlightInfoPayload,
  SubmissionMode,
  SubmitFlightInfoOutcome,
  SubmitFlightInfoRequest,
  SubmitFlightInfoResponse,
} from '../../../shared/flight-info.schema';
import { FIREBASE_SERVICES } from './firebase-client';

export type FlightSubmissionCallResult =
  | {
      readonly kind: 'outcome';
      readonly outcome: SubmitFlightInfoOutcome;
      readonly mode?: SubmissionMode;
      readonly flightConfirmationNumber?: string;
      readonly retryAtMs?: number;
    }
  | {
      readonly kind: 'validation_error';
      readonly fieldErrors: FlightInfoFieldErrors;
      /** For when `fieldErrors` doesn't say which field is wrong. */
      readonly message: string;
    }
  | {
      readonly kind: 'unauthenticated';
      readonly message: string;
    }
  | {
      readonly kind: 'permission_denied';
      readonly message: string;
    }
  | {
      /** Nothing was sent. */
      readonly kind: 'offline';
    }
  | {
      /** No usable answer, so the details may have arrived all the same. */
      readonly kind: 'transport_error';
    };

function extractFieldErrors(details: unknown): FlightInfoFieldErrors {
  if (typeof details !== 'object' || details === null) {
    return {};
  }
  const rawFieldErrors = (details as { fieldErrors?: unknown }).fieldErrors;
  if (typeof rawFieldErrors !== 'object' || rawFieldErrors === null) {
    return {};
  }
  const result: FlightInfoFieldErrors = {};
  for (const [key, val] of Object.entries(rawFieldErrors as Record<string, unknown>)) {
    if (typeof val === 'string') {
      result[key as keyof FlightInfoFieldErrors] = val;
    }
  }
  return result;
}

@Service()
export class FlightSubmissionService {
  private readonly firebase = inject(FIREBASE_SERVICES);

  async submitFlightInfo(
    legID: string,
    flightDetails: FlightInfoPayload,
  ): Promise<FlightSubmissionCallResult> {
    if (!navigator.onLine) {
      return { kind: 'offline' };
    }

    const callable = httpsCallable<SubmitFlightInfoRequest, SubmitFlightInfoResponse>(
      this.firebase.functions,
      'submitFlightInfo',
    );

    try {
      const response = await callable({ legID, flightDetails });
      const { outcome, mode, flightConfirmationNumber, retryAtMs } = response.data;
      return { kind: 'outcome', outcome, mode, flightConfirmationNumber, retryAtMs };
    } catch (error: unknown) {
      const fnErr = error as { code?: unknown; details?: unknown };
      const code = typeof fnErr?.code === 'string' ? fnErr.code : '';

      if (code === 'functions/invalid-argument') {
        return {
          kind: 'validation_error',
          fieldErrors: extractFieldErrors(fnErr.details),
          message:
            "We couldn't accept these details, and nothing was sent to the resort. Please check each field and try again.",
        };
      }

      if (code === 'functions/unauthenticated') {
        return {
          kind: 'unauthenticated',
          message: 'Your session expired. Please sign in again to submit your flight details.',
        };
      }

      if (code === 'functions/permission-denied') {
        return {
          kind: 'permission_denied',
          message: 'This reservation is not eligible for flight updates.',
        };
      }

      return { kind: 'transport_error' };
    }
  }
}
