import {
    OUTCOME, RETRY_DELAYS_MS, WAITING_FOR, createScoreOutbox, newSubmissionId, startScoreOutbox,
} from './scoreOutbox';

// jest.mock factories may only reach outside names that start with "mock".
const mockWindow = window;
jest.mock('./client', () => ({ API_BASE: 'https://api.example.test' }));
jest.mock('../auth/AuthUtils', () => ({
    getAuthToken: () => null,
    subscribeToAuthChanges: (callback) => {
        const handler = () => callback();
        mockWindow.addEventListener('authChange', handler);
        return () => mockWindow.removeEventListener('authChange', handler);
    },
}));
jest.mock('../auth/JwtUtils', () => ({ getUserId: () => null }));

const USERS = { 'token-A': 1, 'token-B': 2 };
const PRE = { score: 120, modeType: 'PRE_TEST', timeSpent: 40 };
const PRACTICE = { score: 90, modeType: 'PRACTICE', timeSpent: 35 };
const SAVED_BODY = { success: true, isNewBest: false, rank: null, awardedBadges: [] };

// A response with a JSON body, or with one that doesn't parse when `body` is left out.
const reply = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
        if (body === undefined) throw new SyntaxError('Unexpected token < in JSON');
        return body;
    },
});

// A fake backend: answers each request with the next scripted reply, repeating the last.
const fakeServer = (script) => {
    let replies = [...script];
    const calls = [];
    const fetchFn = jest.fn(async (url, init) => {
        calls.push({ url, init, body: JSON.parse(init.body) });
        const next = replies.length > 1 ? replies.shift() : replies[0];
        if (next instanceof Error) throw next;
        return next;
    });
    return { fetchFn, calls, respondWith: (...next) => { replies = next; } };
};

const memoryStorage = () => {
    const data = new Map();
    return {
        data,
        get: (key) => (data.has(key) ? data.get(key) : null),
        set: jest.fn((key, value) => { data.set(key, value); }),
        remove: jest.fn((key) => { data.delete(key); }),
    };
};

const setup = ({ script = [reply(200, SAVED_BODY)], storage = memoryStorage(), ...options } = {}) => {
    const session = { token: 'token-A' };
    const server = fakeServer(script);
    const sleep = jest.fn(async () => {});
    let n = 0;
    const outbox = createScoreOutbox({
        fetchFn: server.fetchFn,
        storage,
        sleep,
        newId: () => `submission-${String(++n).padStart(8, '0')}`,
        getToken: () => session.token,
        userIdOf: (token) => USERS[token] ?? null,
        ...options,
    });
    const queue = (userId = 1) => JSON.parse(storage.get(`scoreOutbox:u${userId}`) || '[]');
    return { outbox, server, sleep, storage, session, queue };
};

describe('scoreOutbox', () => {
    test('saves a score on the first try and keeps nothing', async () => {
        const { outbox, server, queue } = setup({ script: [reply(200, { ...SAVED_BODY, isNewBest: true })] });

        const outcome = await outbox.submit('SYNTAX_SAVER', PRE);

        expect(outcome).toEqual({ status: OUTCOME.SAVED, data: { ...SAVED_BODY, isNewBest: true } });
        expect(server.calls).toHaveLength(1);
        const [{ url, init, body }] = server.calls;
        expect(url).toBe('https://api.example.test/api/scores/SYNTAX_SAVER');
        expect(init.method).toBe('POST');
        expect(init.headers.Authorization).toBe('Bearer token-A');
        expect(body).toEqual({ ...PRE, submissionId: 'submission-00000001' });
        expect(queue()).toEqual([]);
    });

    test('retries with the same submission id, waiting longer each time', async () => {
        const onRetry = jest.fn();
        const { outbox, server, sleep } = setup({
            script: [new TypeError('Failed to fetch'), reply(503), reply(502), reply(200, SAVED_BODY)],
        });

        const outcome = await outbox.submit('SYNTAX_SAVER', PRE, { onRetry });

        expect(outcome.status).toBe(OUTCOME.SAVED);
        expect(server.calls.map((c) => c.body.submissionId)).toEqual(Array(4).fill('submission-00000001'));
        expect(sleep.mock.calls.map(([ms]) => ms)).toEqual(RETRY_DELAYS_MS.slice(0, 3));
        expect(onRetry.mock.calls).toEqual([[1], [2], [3]]);
    });

    test.each([408, 425, 429, 500, 503])('a %i is retried', async (status) => {
        const { outbox, server } = setup({ script: [reply(status), reply(200, SAVED_BODY)] });
        await expect(outbox.submit('SYNTAX_SAVER', PRE)).resolves.toMatchObject({ status: OUTCOME.SAVED });
        expect(server.calls).toHaveLength(2);
    });

    test("keeps a score the server still can't take, and sends it later", async () => {
        const { outbox, server, queue } = setup({ script: [reply(503)] });

        const outcome = await outbox.submit('SYNTAX_SAVER', PRE);

        expect(outcome).toEqual({ status: OUTCOME.QUEUED, waitingFor: WAITING_FOR.SERVER });
        expect(server.calls).toHaveLength(1 + RETRY_DELAYS_MS.length);
        expect(queue()).toHaveLength(1);
        expect(queue()[0]).toMatchObject({
            category: 'SYNTAX_SAVER',
            payload: { ...PRE, submissionId: 'submission-00000001' },
        });

        server.respondWith(reply(200, SAVED_BODY));
        await expect(outbox.flush()).resolves.toEqual({ waitingFor: null });
        expect(server.calls.at(-1).body.submissionId).toBe('submission-00000001');
        expect(queue()).toEqual([]);
    });

    test('sends kept scores oldest first, and a newer one never overtakes', async () => {
        const { outbox, server, queue } = setup({ script: [reply(503)] });
        await outbox.submit('SYNTAX_SAVER', PRE);
        await outbox.submit('SYNTAX_SAVER', PRACTICE);

        // While the server was down, only the oldest score was tried.
        expect(new Set(server.calls.map((c) => c.body.modeType))).toEqual(new Set(['PRE_TEST']));
        expect(queue().map((e) => e.payload.modeType)).toEqual(['PRE_TEST', 'PRACTICE']);

        server.calls.length = 0;
        server.respondWith(reply(200, SAVED_BODY));
        await outbox.flush();

        expect(server.calls.map((c) => c.body.modeType)).toEqual(['PRE_TEST', 'PRACTICE']);
        expect(queue()).toEqual([]);
    });

    test("a refused score comes back with the server's reason, without retries, and isn't kept", async () => {
        const { outbox, server, queue } = setup({
            script: [reply(409, { message: "You have already taken this game's Pre-Test." })],
        });

        const outcome = await outbox.submit('SYNTAX_SAVER', PRE);

        expect(outcome).toEqual({ status: OUTCOME.REJECTED, message: "You have already taken this game's Pre-Test." });
        expect(server.calls).toHaveLength(1);
        expect(queue()).toEqual([]);
    });

    test('a refusal without a reason gets a plain one', async () => {
        const { outbox } = setup({ script: [reply(400)] });
        await expect(outbox.submit('SYNTAX_SAVER', PRE))
            .resolves.toEqual({ status: OUTCOME.REJECTED, message: 'The server did not accept this score.' });
    });

    test("a refused score doesn't hold back the ones after it", async () => {
        const { outbox, server, queue } = setup({ script: [reply(503)] });
        await outbox.submit('SYNTAX_SAVER', PRE);

        server.calls.length = 0;
        server.respondWith(reply(409, { message: 'no' }), reply(200, SAVED_BODY));
        const outcome = await outbox.submit('SYNTAX_SAVER', PRACTICE);

        expect(outcome.status).toBe(OUTCOME.SAVED);
        expect(server.calls.map((c) => c.body.modeType)).toEqual(['PRE_TEST', 'PRACTICE']);
        expect(queue()).toEqual([]);
    });

    test.each([401, 403])('a %i keeps the score for the next sign-in, without retrying', async (status) => {
        const { outbox, server, queue } = setup({ script: [reply(status)] });

        const outcome = await outbox.submit('SYNTAX_SAVER', PRE);

        expect(outcome).toEqual({ status: OUTCOME.QUEUED, waitingFor: WAITING_FOR.SIGN_IN });
        expect(server.calls).toHaveLength(1);
        expect(queue()).toHaveLength(1);
    });

    test("never sends one account's score with another account's token", async () => {
        const { outbox, server, queue, session } = setup({ script: [reply(503)] });
        await outbox.submit('SYNTAX_SAVER', PRE);
        server.calls.length = 0;
        server.respondWith(reply(200, SAVED_BODY));

        session.token = 'token-B';
        await outbox.flush();
        expect(server.calls).toHaveLength(0);
        expect(queue(1)).toHaveLength(1);

        session.token = 'token-A';
        await outbox.flush();
        expect(server.calls).toHaveLength(1);
        expect(server.calls[0].init.headers.Authorization).toBe('Bearer token-A');
        expect(queue(1)).toEqual([]);
    });

    test('stops retrying when the account changes in the middle', async () => {
        let session;
        const signOtherAccountIn = jest.fn(async () => { session.token = 'token-B'; });
        const ctx = setup({ script: [reply(503)], sleep: signOtherAccountIn });
        session = ctx.session;

        const outcome = await ctx.outbox.submit('SYNTAX_SAVER', PRE);

        expect(outcome).toEqual({ status: OUTCOME.QUEUED, waitingFor: WAITING_FOR.SIGN_IN });
        expect(ctx.server.calls).toHaveLength(1);
        expect(ctx.queue(1)).toHaveLength(1);
    });

    test("a 200 that isn't the API's JSON isn't taken as saved", async () => {
        const { outbox, server } = setup({ script: [reply(200), reply(200, SAVED_BODY)] });

        await expect(outbox.submit('SYNTAX_SAVER', PRE)).resolves.toMatchObject({ status: OUTCOME.SAVED });
        expect(server.calls).toHaveLength(2);
        expect(server.calls[1].body.submissionId).toBe(server.calls[0].body.submissionId);
    });

    test('a try that hangs is cut off and tried again', async () => {
        let calls = 0;
        const fetchFn = jest.fn((url, init) => {
            calls += 1;
            if (calls > 1) return Promise.resolve(reply(200, SAVED_BODY));
            return new Promise((resolve, reject) => {
                init.signal.addEventListener('abort', () => reject(new Error('aborted')));
            });
        });
        const { outbox } = setup({ fetchFn, attemptTimeoutMs: 20 });

        await expect(outbox.submit('SYNTAX_SAVER', PRE)).resolves.toMatchObject({ status: OUTCOME.SAVED });
        expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    test('flushes started together send a kept score once', async () => {
        const { outbox, server } = setup({ script: [reply(503)] });
        await outbox.submit('SYNTAX_SAVER', PRE);
        server.calls.length = 0;
        server.respondWith(reply(200, SAVED_BODY));

        await Promise.all([outbox.flush(), outbox.flush(), outbox.flush()]);

        expect(server.calls).toHaveLength(1);
    });

    test("a score is still sent when storage can't keep it", async () => {
        const storage = memoryStorage();
        storage.set.mockImplementation(() => { throw new Error('QuotaExceededError'); });

        const online = setup({ storage });
        await expect(online.outbox.submit('SYNTAX_SAVER', PRE)).resolves.toMatchObject({ status: OUTCOME.SAVED });

        const offline = setup({ storage, script: [reply(503)] });
        await expect(offline.outbox.submit('SYNTAX_SAVER', PRE)).resolves.toEqual({ status: OUTCOME.FAILED });
        expect(offline.server.calls).toHaveLength(1 + RETRY_DELAYS_MS.length);
    });

    test("a sent score isn't sent again when clearing it from storage fails", async () => {
        const storage = memoryStorage();
        storage.remove.mockImplementation(() => { throw new Error('SecurityError'); });
        const { outbox, server } = setup({ storage });

        await expect(outbox.submit('SYNTAX_SAVER', PRE)).resolves.toMatchObject({ status: OUTCOME.SAVED });
        await outbox.flush();

        expect(server.calls).toHaveLength(1);
    });

    test('unreadable storage counts as empty, and entries that are not scores are skipped', async () => {
        const storage = memoryStorage();
        storage.data.set('scoreOutbox:u1', '{not json');
        const { outbox, server } = setup({ storage });
        await expect(outbox.submit('SYNTAX_SAVER', PRE)).resolves.toMatchObject({ status: OUTCOME.SAVED });

        storage.data.set('scoreOutbox:u1', JSON.stringify([{ junk: true }, { id: 'x', category: 'GRID', payload: { score: 1 } }]));
        await outbox.flush();
        expect(server.calls.at(-1).url).toBe('https://api.example.test/api/scores/GRID');
        expect(server.calls).toHaveLength(2);
    });

    test('counts what this account still has to send', async () => {
        const { outbox, session } = setup({ script: [reply(503)] });
        expect(outbox.pendingCount()).toBe(0);
        await outbox.submit('SYNTAX_SAVER', PRE);
        expect(outbox.pendingCount()).toBe(1);
        session.token = 'token-B';
        expect(outbox.pendingCount()).toBe(0);
    });
});

describe('newSubmissionId', () => {
    const SERVER_RULE = /^[A-Za-z0-9-]{16,64}$/;
    const original = Object.getOwnPropertyDescriptor(window, 'crypto');
    const useCrypto = (value) => Object.defineProperty(window, 'crypto', { value, configurable: true });

    afterEach(() => {
        if (original) Object.defineProperty(window, 'crypto', original);
        else delete window.crypto;
    });

    test('uses the browser UUID where there is one', () => {
        useCrypto({ randomUUID: () => '6f1c2a7e-8d3b-4c5e-9f00-1a2b3c4d5e6f' });
        expect(newSubmissionId()).toBe('6f1c2a7e-8d3b-4c5e-9f00-1a2b3c4d5e6f');
    });

    test('falls back to random bytes, then to Math.random, always in the shape the server keeps', () => {
        useCrypto({ getRandomValues: (bytes) => bytes.fill(171) });
        expect(newSubmissionId()).toBe('ab'.repeat(16));

        useCrypto(undefined);
        const ids = new Set(Array.from({ length: 50 }, () => newSubmissionId()));
        expect(ids.size).toBe(50);
        ids.forEach((id) => expect(id).toMatch(SERVER_RULE));

        const random = jest.spyOn(Math, 'random').mockReturnValue(0.5);
        expect(newSubmissionId()).toMatch(SERVER_RULE);
        random.mockRestore();
    });
});

describe('startScoreOutbox', () => {
    test('sends at start, when the browser is back online, and on sign-in, until stopped', () => {
        const outbox = { flush: jest.fn(() => Promise.resolve({ waitingFor: null })) };

        const stop = startScoreOutbox(outbox);
        expect(outbox.flush).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event('online'));
        expect(outbox.flush).toHaveBeenCalledTimes(2);
        window.dispatchEvent(new Event('authChange'));
        expect(outbox.flush).toHaveBeenCalledTimes(3);

        stop();
        window.dispatchEvent(new Event('online'));
        window.dispatchEvent(new Event('authChange'));
        expect(outbox.flush).toHaveBeenCalledTimes(3);
    });
});
