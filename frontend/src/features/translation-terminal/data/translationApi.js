// Translation Terminal rounds, played against the server (SRS T3.1, SRS 3.4).
//
// The game never holds the answers: it starts a round, says which prompt is on
// screen, and sends each answer to be checked. Show and check are safe to send
// again (the server answers a repeat with its first reply), so they are retried
// after a dropped connection. Starting is retried too: a round started twice is
// an empty round the export leaves out.

import { authFetch } from "../../../shared/api/authFetch";

// Render's free tier can take most of a minute to wake, and the first call of a
// session is usually the start.
export const START_TIMEOUT_MS = 60000;
export const CALL_TIMEOUT_MS = 15000;
export const RETRY_DELAYS_MS = [1000, 3000];

const RETRYABLE_STATUS = (status) => status === 408 || status === 425 || status === 429 || status >= 500;

export class RoundError extends Error {
    constructor(message, { status = null, retryable = false } = {}) {
        super(message);
        this.name = "RoundError";
        this.status = status;
        this.retryable = retryable;
    }
}

const NETWORK_MESSAGE = "Couldn't reach the server. Check your connection and try again.";

const serverMessage = async (res) => {
    try {
        const body = await res.json();
        if (typeof body?.message === "string" && body.message.trim()) return body.message;
    } catch {}
    return null;
};

const failureFor = async (res) => {
    if (res.status === 401 || res.status === 403) {
        return new RoundError("Your sign-in has expired. Sign in again to keep playing.", { status: res.status });
    }
    if (RETRYABLE_STATUS(res.status)) {
        return new RoundError(NETWORK_MESSAGE, { status: res.status, retryable: true });
    }
    return new RoundError((await serverMessage(res)) || "The server refused that.", { status: res.status });
};

const postOnce = async (fetchFn, path, body, timeoutMs) => {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const res = await fetchFn(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: controller?.signal,
        });
        if (!res.ok) throw await failureFor(res);
        try {
            return await res.json();
        } catch {
            // A 200 that isn't the API's JSON didn't come from the API.
            throw new RoundError(NETWORK_MESSAGE, { retryable: true });
        }
    } catch (e) {
        if (e instanceof RoundError) throw e;
        throw new RoundError(NETWORK_MESSAGE, { retryable: true });
    } finally {
        if (timer) clearTimeout(timer);
    }
};

export const createTranslationApi = ({
    fetchFn = authFetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    retryDelaysMs = RETRY_DELAYS_MS,
} = {}) => {
    const post = async (path, body, timeoutMs) => {
        for (let attempt = 0; ; attempt++) {
            try {
                return await postOnce(fetchFn, path, body, timeoutMs);
            } catch (e) {
                if (!e.retryable || attempt >= retryDelaysMs.length) throw e;
                await sleep(retryDelaysMs[attempt]);
            }
        }
    };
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
