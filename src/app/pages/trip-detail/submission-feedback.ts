import {
  MAX_SENDS_PER_HOUR,
  type SubmitFlightInfoOutcome,
} from '../../../../shared/flight-info.schema';
import type { FlightSubmissionCallResult } from '../../core/flight-submission-service';

/** What the form says while it holds something that the resort hasn't confirmed. */
export interface SubmissionFeedback {
  readonly tone: 'warning' | 'danger' | 'info';
  readonly heading: string;
  readonly message: string;
  /** The message tells the guest to choose "Send Again", so the button has to say that. */
  readonly offersSendAgain?: true;
}

const STILL_FILLED_IN =
  "Your details are still filled in below, and it's fine to send them more than once.";

const OUTCOME_FEEDBACK: Record<
  Exclude<SubmitFlightInfoOutcome, 'too_many_sends'>,
  SubmissionFeedback
> = {
  // Closes the form, unless the guest went on typing before the answer was known
  submitted: {
    tone: 'info',
    heading: 'Your earlier details are confirmed',
    message:
      "The resort now has the flight details you sent before. What you've changed since then hasn't been sent yet.",
  },
  submitted_not_recorded: {
    tone: 'warning',
    heading: 'Received, but not confirmed yet',
    message: `The resort received your flight details, but a problem on our side kept us from confirming them here. Please wait a minute, then choose Send Again. ${STILL_FILLED_IN}`,
    offersSendAgain: true,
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

const MINUTE_MS = 60_000;

function describeSendLimit(retryAtMs: number | undefined): SubmissionFeedback {
  // Rounded up, so that it is never too early at the time shown
  const wait =
    retryAtMs === undefined
      ? 'an hour'
      : `until ${new Date(Math.ceil(retryAtMs / MINUTE_MS) * MINUTE_MS).toLocaleTimeString(undefined, { timeStyle: 'short' })}`;
  return {
    tone: 'warning',
    heading: 'These details were not sent',
    message: `This trip has reached its limit of ${MAX_SENDS_PER_HOUR} submissions an hour, so nothing was sent this time. Please wait ${wait}, then choose Send Again. Your details are still filled in below.`,
    offersSendAgain: true,
  };
}

/**
 * `isRunning` is whether any submission for the trip is still being sent. The form shows rejected
 * fields itself, so a validation error only needs describing when it doesn't name one.
 */
export function describeSubmission(
  result: FlightSubmissionCallResult,
  isRunning: boolean,
): SubmissionFeedback {
  switch (result.kind) {
    case 'validation_error':
      return { tone: 'danger', heading: 'Details not accepted', message: result.message };
    case 'unauthenticated':
      return { tone: 'danger', heading: 'Sign-in required', message: result.message };
    case 'permission_denied':
      return { tone: 'danger', heading: 'Reservation unavailable', message: result.message };
    case 'offline':
      return {
        tone: 'warning',
        heading: "You're offline",
        message:
          'Nothing was sent to the resort. Please check your internet connection, then choose Send Again. Your details are still filled in below.',
        offersSendAgain: true,
      };
    case 'transport_error':
      return {
        tone: 'warning',
        heading: 'Connection interrupted',
        message: `We lost the connection before we got an answer. Please check your internet connection, then choose Send Again. ${STILL_FILLED_IN}`,
        offersSendAgain: true,
      };
    case 'outcome':
      if (result.outcome === 'too_many_sends') {
        return describeSendLimit(result.retryAtMs);
      }
      return result.outcome === 'already_in_progress' && !isRunning
        ? EARLIER_SUBMISSION_ENDED
        : OUTCOME_FEEDBACK[result.outcome];
  }
}
