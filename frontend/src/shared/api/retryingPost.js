// POSTs for rounds played against the server (Translation Terminal and class
// challenges). The server answers a repeated show or check with its first reply,
// and a repeated start with the same round, so a dropped connection is retried.

import { authFetch } from "./authFetch";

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

/** post(path, body, timeoutMs): the parsed reply, or a RoundError once the retries run out. */
export const createRetryingPost = ({
    fetchFn = authFetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    retryDelaysMs = RETRY_DELAYS_MS,
} = {}) => async (path, body, timeoutMs) => {
    for (let attempt = 0; ; attempt++) {
        try {
            return await postOnce(fetchFn, path, body, timeoutMs);
        } catch (e) {
            if (!e.retryable || attempt >= retryDelaysMs.length) throw e;
            await sleep(retryDelaysMs[attempt]);
        }
    }
};
