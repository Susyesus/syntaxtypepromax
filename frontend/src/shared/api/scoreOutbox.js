// Sends finished games' scores to the server, and keeps the ones it can't send yet.
//
// The backend's host sleeps when idle and can take about a minute to wake, so
// the first request after a quiet spell can fail. Before this, a failed request
// lost the score, even a student's only Pre-Test. Now:
//   - Each score gets a submissionId once and keeps it on every resend. The
//     server saves a repeated id once and answers 200 again, so a resend can
//     never save a session twice.
//   - A failed send is retried, waiting longer each time.
//   - A score that still can't go is kept in localStorage, per account, and sent
//     the next time a game's mode picker opens, a score is saved, the browser
//     comes back online, or someone signs in.
//   - Scores go oldest first, one at a time. The server takes Practice only
//     after the Pre-Test, so a Practice round must never overtake the Pre-Test
//     before it.

import { API_BASE } from './client';
import { getAuthToken, subscribeToAuthChanges } from '../auth/AuthUtils';
import { getUserId } from '../auth/JwtUtils';

export const OUTCOME = {
    SAVED: 'saved',
    REJECTED: 'rejected',
    QUEUED: 'queued',
    FAILED: 'failed',
};

// Why a queued score is still waiting.
export const WAITING_FOR = {
    SERVER: 'server',
    SIGN_IN: 'sign-in',
};

// Waits between tries: about 40 seconds in all, on top of each try's own time,
// which covers most wake-ups. A score that still fails stays queued.
export const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000];
// A waking server holds the first request until it is up, so a try gets long enough for that.
const ATTEMPT_TIMEOUT_MS = 60000;

const RETRYABLE_STATUS = (status) => status === 408 || status === 425 || status === 429 || status >= 500;

const browserStorage = {
    get: (key) => {
        try { return window.localStorage.getItem(key); } catch { return null; }
    },
    set: (key, value) => window.localStorage.setItem(key, value),
    remove: (key) => window.localStorage.removeItem(key),
};

// A UUID where the browser has one; the server accepts 16 to 64 letters, digits and hyphens.
export const newSubmissionId = () => {
    const c = window.crypto;
    if (c?.randomUUID) return c.randomUUID();
    if (c?.getRandomValues) {
        return Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
    return `${Date.now().toString(36)}-${part()}-${part()}`;
};

const isEntry = (e) => e && typeof e.id === 'string' && typeof e.category === 'string'
    && e.payload && typeof e.payload === 'object';

const serverMessage = async (res) => {
    try {
        const body = await res.json();
        if (typeof body?.message === 'string' && body.message.trim()) return body.message.trim().slice(0, 200);
    } catch {}
    return 'The server did not accept this score.';
};

export const createScoreOutbox = ({
    fetchFn = (...args) => fetch(...args),
    storage = browserStorage,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    retryDelaysMs = RETRY_DELAYS_MS,
    attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
    newId = newSubmissionId,
    getToken = getAuthToken,
    userIdOf = getUserId,
} = {}) => {
    const keyFor = (userId) => `scoreOutbox:u${userId}`;
    // Sent or refused this page load. Kept in memory too, so a storage write
    // that fails can't make the drain send the same score in a loop.
    const finished = new Set();
    const outcomes = new Map();
    const retryListeners = new Map();
    let chain = Promise.resolve();

    const read = (userId) => {
        try {
            const list = JSON.parse(storage.get(keyFor(userId)) || '[]');
            return Array.isArray(list) ? list.filter((e) => isEntry(e) && !finished.has(e.id)) : [];
        } catch {
            return [];
        }
    };

    const write = (userId, list) => {
        if (list.length === 0) storage.remove(keyFor(userId));
        else storage.set(keyFor(userId), JSON.stringify(list));
    };

    const sendOnce = async (entry, token) => {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), attemptTimeoutMs) : null;
        try {
            const res = await fetchFn(`${API_BASE}/api/scores/${encodeURIComponent(entry.category)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(entry.payload),
                signal: controller?.signal,
            });
            if (res.ok) {
                // A 200 that isn't the API's JSON didn't come from the API. Resending is
                // safe, so try again rather than count it as saved.
                try { return { kind: 'saved', data: await res.json() }; } catch { return { kind: 'retry' }; }
            }
            if (res.status === 401 || res.status === 403) return { kind: 'sign-in' };
            if (RETRYABLE_STATUS(res.status)) return { kind: 'retry' };
            return { kind: 'rejected', message: await serverMessage(res) };
        } catch {
            return { kind: 'retry' };
        } finally {
            if (timer) clearTimeout(timer);
        }
    };

    // One score, with retries when `retry` is set. Never sends one account's
    // score with another account's token.
    const deliver = async (entry, userId, retry) => {
        for (let attempt = 0; ; attempt += 1) {
            const token = getToken();
            if (!token || userIdOf(token) !== userId) return { kind: 'sign-in' };
            const result = await sendOnce(entry, token);
            if (result.kind !== 'retry') return result;
            if (!retry || attempt >= retryDelaysMs.length) return { kind: 'server' };
            retryListeners.get(entry.id)?.(attempt + 1);
            await sleep(retryDelaysMs[attempt]);
        }
    };

    const settle = (id, result) => {
        finished.add(id);
        if (!retryListeners.has(id)) return;
        outcomes.set(id, result.kind === 'saved'
            ? { status: OUTCOME.SAVED, data: result.data }
            : { status: OUTCOME.REJECTED, message: result.message });
    };

    // Sends the signed-in account's queue, oldest first, and stops at the first
    // score that can't go yet, so nothing overtakes it.
    const drain = async (retry) => {
        const userId = userIdOf(getToken());
        if (userId == null) return { waitingFor: WAITING_FOR.SIGN_IN };
        for (;;) {
            const entry = read(userId)[0];
            if (!entry) return { waitingFor: null };
            const result = await deliver(entry, userId, retry);
            if (result.kind !== 'saved' && result.kind !== 'rejected') {
                return { waitingFor: result.kind === 'sign-in' ? WAITING_FOR.SIGN_IN : WAITING_FOR.SERVER };
            }
            settle(entry.id, result);
            try {
                write(userId, read(userId));
            } catch {
                // It stays in storage and goes again on a later page load; the server saves it once.
            }
        }
    };

    // Drains run one after another, never side by side, so one page never sends a score twice at once.
    const flush = ({ retry = false } = {}) => {
        const run = chain.then(() => drain(retry));
        chain = run.catch(() => {});
        return run;
    };

    const submit = async (category, payload, { onRetry } = {}) => {
        const userId = userIdOf(getToken());
        const id = newId();
        const entry = { id, category, payload: { ...payload, submissionId: id }, queuedAt: Date.now() };
        retryListeners.set(id, onRetry || (() => {}));
        try {
            let kept = userId != null;
            if (kept) {
                try { write(userId, [...read(userId), entry]); } catch { kept = false; }
            }
            if (!kept) {
                // Nowhere to keep it, so try now, with retries, and report what happened.
                const result = await deliver(entry, userId, true);
                if (result.kind === 'saved') return { status: OUTCOME.SAVED, data: result.data };
                if (result.kind === 'rejected') return { status: OUTCOME.REJECTED, message: result.message };
                return { status: OUTCOME.FAILED };
            }
            const run = await flush({ retry: true });
            if (outcomes.has(id)) return outcomes.get(id);
            if (run.waitingFor) return { status: OUTCOME.QUEUED, waitingFor: run.waitingFor };
            // Another tab sent it first; the server saved it once.
            return { status: OUTCOME.SAVED, data: null };
        } finally {
            retryListeners.delete(id);
            outcomes.delete(id);
        }
    };

    const pendingCount = () => {
        const userId = userIdOf(getToken());
        return userId == null ? 0 : read(userId).length;
    };

    return { submit, flush, pendingCount };
};

export const scoreOutbox = createScoreOutbox();

// Sends whatever this device is holding when the app starts, when the browser
// comes back online, and when someone signs in. Returns a function that stops it.
export const startScoreOutbox = (outbox = scoreOutbox) => {
    const send = () => { outbox.flush().catch(() => {}); };
    window.addEventListener('online', send);
    const stopAuth = subscribeToAuthChanges(send);
    send();
    return () => {
        window.removeEventListener('online', send);
        stopAuth();
    };
};
