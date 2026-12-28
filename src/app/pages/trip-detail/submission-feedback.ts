import type {
  FlightInfoPayload,
  SubmitFlightInfoOutcome,
} from '../../../../shared/flight-info.schema';
import type { FlightSubmissionCallResult } from '../../core/flight-submission-service';

/** What the guest is told after submitting. */
export interface SubmissionFeedback {
  readonly tone: 'success' | 'warning' | 'danger' | 'info';
  readonly heading: string;
  readonly message: string;
  /** The details the resort received. Only set once it has confirmed them. */
  readonly receipt?: FlightInfoPayload;
  readonly isDryRun?: boolean;
}

const OUTCOME_FEEDBACK: Record<SubmitFlightInfoOutcome, SubmissionFeedback> = {
  submitted: {
    tone: 'success',
    heading: 'Flight details confirmed',
    message:
      'Your arrival flight information has been submitted so the resort can coordinate your airport pickup.',
  },
  upstream_auth_error: {
    tone: 'danger',
    heading: 'Submission could not be authenticated',
    message:
      'Server configuration error authenticating with the reservation service. Your draft is saved—please contact support.',
  },
  upstream_error: {
    tone: 'danger',
    heading: 'Submission failed',
    message:
      "We couldn't complete your submission. Your draft is saved—please review and try again.",
  },
  uncertain_timeout: {
    tone: 'warning',
    heading: 'Delivery uncertain',
    message:
      "We didn't receive confirmation within 30 seconds (or the upstream service had an interruption), so your flight details may or may not have been received. Your draft is saved—you may resubmit below if needed.",
  },
  already_in_progress: {
    tone: 'info',
    heading: 'Submission already in progress',
    message: 'A submission for this trip is already in progress—please wait.',
  },
  superseded: {
    tone: 'info',
    heading: 'Submission replaced',
    message: 'This attempt was replaced by a newer submission.',
  },
};

/** Replaces "already in progress" once that other submission is over. */
const EARLIER_SUBMISSION_ENDED: SubmissionFeedback = {
  tone: 'info',
  heading: 'Earlier submission ended',
  message:
    'Its result is shown in the reservation above. This attempt was not sent—please review the details below and submit again if needed.',
};

/**
 * `isRunning` is whether any submission for the trip is still being sent. The form shows rejected
 * fields itself, so a validation error only needs describing when it doesn't name one.
 */
export function describeSubmission(
  result: FlightSubmissionCallResult,
  payload: FlightInfoPayload,
  isRunning: boolean,
): SubmissionFeedback {
  switch (result.kind) {
    case 'validation_error':
      return { tone: 'danger', heading: 'Details not accepted', message: result.message };
    case 'unauthenticated':
      return { tone: 'danger', heading: 'Sign-in required', message: result.message };
    case 'permission_denied':
      return { tone: 'danger', heading: 'Reservation unavailable', message: result.message };
    case 'transport_error':
      return { tone: 'warning', heading: 'Connection interrupted', message: result.message };
    case 'outcome': {
      if (result.outcome === 'already_in_progress' && !isRunning) {
        return EARLIER_SUBMISSION_ENDED;
      }
      const feedback = OUTCOME_FEEDBACK[result.outcome];
      return result.outcome === 'submitted'
        ? { ...feedback, receipt: payload, isDryRun: result.mode === 'dry_run' }
        : feedback;
    }
  }
}
