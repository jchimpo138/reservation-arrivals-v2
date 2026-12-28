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
  /** The message tells the guest to choose "Send Again", so the button has to say that. */
  readonly offersSendAgain?: true;
}

const STILL_FILLED_IN =
  "Your details are still filled in below, and it's fine to send them more than once.";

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
      "There's a problem on our side, so the resort hasn't received your flight details. Please contact support.",
  },
  upstream_error: {
    tone: 'danger',
    heading: 'Submission failed',
    message:
      "Your flight details didn't go through, so the resort doesn't have them yet. Please check them below, then choose Send Again.",
    offersSendAgain: true,
  },
  uncertain_timeout: {
    tone: 'warning',
    heading: 'Not confirmed yet',
    message: `We tried twice, but couldn't confirm that the resort received your flight details. Please wait a few minutes, then choose Send Again. ${STILL_FILLED_IN}`,
    offersSendAgain: true,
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
  heading: 'These details were not sent',
  message:
    'Another submission for this trip was still running. It has finished now, so please choose Send Again to send the details below.',
  offersSendAgain: true,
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
      return {
        tone: 'warning',
        heading: 'Connection interrupted',
        message: `We lost the connection before we got an answer. Please check your internet connection, then choose Send Again. ${STILL_FILLED_IN}`,
        offersSendAgain: true,
      };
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
