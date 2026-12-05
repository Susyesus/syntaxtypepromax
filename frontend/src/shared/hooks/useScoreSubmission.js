import { useState } from 'react';
import { getAuthToken } from '../auth/AuthUtils';
import { OUTCOME, WAITING_FOR, scoreOutbox } from '../api/scoreOutbox';

// What the student sees about a score the server couldn't take yet. It isn't
// lost: scoreOutbox keeps it on this device and sends it later.
export const QUEUED_MESSAGE = {
  [WAITING_FOR.SERVER]: "Couldn't reach the server. Your score is kept on this device and will be sent automatically.",
  [WAITING_FOR.SIGN_IN]: 'Your sign-in has ended. Sign in again on this device and your score will be sent.',
};

export const RETRYING_MESSAGE = 'The server is waking up. Still saving your score…';

const savedMessage = (data) => {
  let message = data?.isNewBest ? 'New best score!' : 'Score submitted!';
  if (data?.rank) message += ` Rank #${data.rank}.`;
  if (data?.awardedBadges?.length > 0) {
    message += ` Badge${data.awardedBadges.length > 1 ? 's' : ''} unlocked: ${data.awardedBadges.join(', ')}!`;
  }
  return message;
};

// Saves a finished game's score through scoreOutbox, which retries and keeps
// unsent scores. Returns the server's result when it saved, false otherwise.
//
// submitSuccess: the server has it. submitQueued: it's kept on this device and
// will be sent later, so a game must not offer to submit it again (that would
// queue it twice). submitSeverity: the MUI Alert severity for submitMessage.
export const useScoreSubmission = () => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitQueued, setSubmitQueued] = useState(false);
  const [submitSeverity, setSubmitSeverity] = useState('success');
  const [snackbarOpen, setSnackbarOpen] = useState(false);

  const show = (message, severity, { success = false, queued = false } = {}) => {
    setSubmitMessage(message);
    setSubmitSeverity(severity);
    setSubmitSuccess(success);
    setSubmitQueued(queued);
    setSnackbarOpen(true);
  };

  const submitScore = async (category, payload) => {
    if (!getAuthToken()) {
      show('Please login to save your score', 'error');
      return false;
    }

    setIsSubmitting(true);
    setSubmitMessage('');
    setSubmitQueued(false);

    try {
      const outcome = await scoreOutbox.submit(category, payload, {
        onRetry: () => show(RETRYING_MESSAGE, 'info'),
      });
      if (outcome.status === OUTCOME.SAVED) {
        show(savedMessage(outcome.data), 'success', { success: true });
        return outcome.data || true;
      }
      if (outcome.status === OUTCOME.QUEUED) {
        show(QUEUED_MESSAGE[outcome.waitingFor] || QUEUED_MESSAGE[WAITING_FOR.SERVER], 'warning', { queued: true });
        return false;
      }
      if (outcome.status === OUTCOME.REJECTED) {
        show(`Score not saved: ${outcome.message}`, 'error');
        return false;
      }
      show('Failed to submit score', 'error');
      return false;
    } catch {
      show('Failed to submit score', 'error');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    submitScore, isSubmitting, submitMessage, submitSuccess, submitQueued, submitSeverity,
    snackbarOpen, setSnackbarOpen,
  };
};
