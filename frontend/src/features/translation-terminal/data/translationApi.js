// Translation Terminal rounds, played against the server (SRS T3.1, SRS 3.4).
//
// The game never holds the answers: it starts a round, says which prompt is on
// screen, and sends each answer to be checked. Show and check are safe to send
// again (the server answers a repeat with its first reply), so they are retried
// after a dropped connection. Starting is retried too: a round started twice is
// an empty round the export leaves out.

import { authFetch } from "../../../shared/api/authFetch";
import {
    CALL_TIMEOUT_MS, START_TIMEOUT_MS, createRetryingPost,
} from "../../../shared/api/retryingPost";

export {
    CALL_TIMEOUT_MS, RETRY_DELAYS_MS, RoundError, START_TIMEOUT_MS,
} from "../../../shared/api/retryingPost";

export const createTranslationApi = (options = {}) => {
    const post = createRetryingPost(options);
    const round = (attemptId) => `/api/translation/attempts/${encodeURIComponent(attemptId)}`;

    return {
        /** A new round: { attemptId, mode, testSet, timeLimitSeconds, prompts: [{ id, prompt, topic, difficulty, damage }] }. */
        startRound: (mode) => post("/api/translation/attempts", { mode }, START_TIMEOUT_MS),
        /** Says the prompt at this position is on screen now; the server times the answer from here. */
        showPrompt: (attemptId, position, itemId) =>
            post(`${round(attemptId)}/items/${position}`, { itemId }, CALL_TIMEOUT_MS),
        /** { isCorrect, timedOut, feedbackText, mismatchedTokens }. Feedback only in Practice. */
        checkAnswer: (attemptId, position, itemId, studentAnswer, timedOut) =>
            post(`${round(attemptId)}/items/${position}/check`, { itemId, studentAnswer, timedOut }, CALL_TIMEOUT_MS),
    };
};

export const translationApi = createTranslationApi();

/**
 * Staff only: the built-in banks with their answers and variants, which only
 * the server holds now, for the Content Manager's import.
 * { practice: [...], test: [...] }, each { id, topic, difficulty, damage, prompt, solution, acceptedVariants }.
 */
export async function fetchBuiltInBanks(fetchFn = authFetch) {
    const res = await fetchFn("/api/translation/built-in");
    if (!res.ok) throw new Error("Couldn't load the built-in prompts from the server.");
    return res.json();
}
