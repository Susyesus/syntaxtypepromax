// Translation class challenges, played against the server (SRS T3.1, SRS 3.4).
//
// The page never holds the teacher's answers. Starting uses an attempt, or picks
// up the student's unfinished round at no extra one; the server times each
// question from when it's shown and checks each answer. All three calls are safe
// to repeat, so they are retried after a dropped connection.

import { CALL_TIMEOUT_MS, START_TIMEOUT_MS, createRetryingPost } from "../../../shared/api/retryingPost";

export { RoundError } from "../../../shared/api/retryingPost";

export const createChallengeRoundsApi = (options = {}) => {
    const post = createRetryingPost(options);
    const rounds = (challengeId) => `/api/class-challenges/${encodeURIComponent(challengeId)}/rounds`;
    const question = (challengeId, attemptId, position) =>
        `${rounds(challengeId)}/${encodeURIComponent(attemptId)}/items/${position}`;

    return {
        /**
         * { attemptId, resumed, questions: [{ position, prompt, topic, difficulty, timeLimitSeconds }],
         *   answered: [{ position, isCorrect, timedOut, points }], score, attemptsUsed, attemptsRemaining }.
         */
        startRound: (challengeId) => post(rounds(challengeId), {}, START_TIMEOUT_MS),
        /** { position, millisLeft }: the time left from when the question was first shown. */
        showQuestion: (challengeId, attemptId, position) =>
            post(question(challengeId, attemptId, position), {}, CALL_TIMEOUT_MS),
        /**
         * { isCorrect, timedOut, feedbackText, mismatchedTokens, points, finished, summary }; summary, once
         * finished, is { score, correctCount, totalCount, accuracy, durationSeconds, attemptsUsed, attemptsRemaining }.
         */
        checkAnswer: (challengeId, attemptId, position, studentAnswer, timedOut) =>
            post(`${question(challengeId, attemptId, position)}/check`, { studentAnswer, timedOut }, CALL_TIMEOUT_MS),
    };
};

export const challengeRoundsApi = createChallengeRoundsApi();
