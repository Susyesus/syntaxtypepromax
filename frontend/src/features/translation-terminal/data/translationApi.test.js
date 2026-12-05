import { createTranslationApi, fetchBuiltInBanks, RETRY_DELAYS_MS, CALL_TIMEOUT_MS, START_TIMEOUT_MS } from "./translationApi";

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const setup = (...replies) => {
    const fetchFn = jest.fn();
    replies.forEach((r) => (r instanceof Error ? fetchFn.mockRejectedValueOnce(r) : fetchFn.mockResolvedValueOnce(r)));
    const sleep = jest.fn().mockResolvedValue();
    return { fetchFn, sleep, api: createTranslationApi({ fetchFn, sleep }) };
};
const sent = (fetchFn, i = 0) => ({ path: fetchFn.mock.calls[i][0], ...fetchFn.mock.calls[i][1], body: JSON.parse(fetchFn.mock.calls[i][1].body) });

describe("the requests", () => {
    test("start sends the mode", async () => {
        const round = { attemptId: 4, prompts: [] };
        const { fetchFn, api } = setup(json(200, round));
        await expect(api.startRound("PRE_TEST")).resolves.toEqual(round);
        expect(sent(fetchFn)).toMatchObject({ path: "/api/translation/attempts", method: "POST", body: { mode: "PRE_TEST" } });
    });

    test("show sends the prompt's id to its position", async () => {
        const { fetchFn, api } = setup(json(200, { position: 2, itemId: "P2-07" }));
        await api.showPrompt(4, 2, "P2-07");
        expect(sent(fetchFn)).toMatchObject({ path: "/api/translation/attempts/4/items/2", body: { itemId: "P2-07" } });
    });

    test("check sends the answer and whether the game's timer ran out", async () => {
        const reply = { isCorrect: false, timedOut: true, feedbackText: null, mismatchedTokens: [] };
        const { fetchFn, api } = setup(json(200, reply));
        await expect(api.checkAnswer(4, 2, "P2-07", "total = 2;", true)).resolves.toEqual(reply);
        expect(sent(fetchFn)).toMatchObject({
            path: "/api/translation/attempts/4/items/2/check",
            body: { itemId: "P2-07", studentAnswer: "total = 2;", timedOut: true },
        });
    });
});

describe("failures", () => {
    test("a dropped connection or a 5xx is retried, then succeeds", async () => {
        const { fetchFn, sleep, api } = setup(new TypeError("Failed to fetch"), json(503, {}), json(200, { position: 0 }));
        await expect(api.showPrompt(1, 0, "T2-01")).resolves.toEqual({ position: 0 });
        expect(fetchFn).toHaveBeenCalledTimes(3);
        expect(sleep.mock.calls.map(([ms]) => ms)).toEqual(RETRY_DELAYS_MS);
        expect(sent(fetchFn, 2).body).toEqual(sent(fetchFn, 0).body);
    });

    test("after the retries, it says the server couldn't be reached, and can be tried again", async () => {
        const { fetchFn, api } = setup(new TypeError("x"), new TypeError("x"), new TypeError("x"));
        await expect(api.checkAnswer(1, 0, "T2-01", "a", false))
            .rejects.toMatchObject({ retryable: true, message: expect.stringMatching(/Couldn't reach the server/) });
        expect(fetchFn).toHaveBeenCalledTimes(1 + RETRY_DELAYS_MS.length);
    });

    test("a refusal is not retried, and carries the server's reason", async () => {
        const { fetchFn, api } = setup(json(409, { message: "Take this game's Pre-Test before Practice." }));
        await expect(api.startRound("PRACTICE"))
            .rejects.toMatchObject({ status: 409, retryable: false, message: "Take this game's Pre-Test before Practice." });
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    test("a refusal without a reason still says something", async () => {
        const { api } = setup({ ok: false, status: 400, json: async () => { throw new Error("not json"); } });
        await expect(api.startRound("X")).rejects.toMatchObject({ status: 400, message: "The server refused that." });
    });

    test("an expired sign-in asks the student to sign in again", async () => {
        const { fetchFn, api } = setup(json(403, {}));
        await expect(api.showPrompt(1, 0, "T2-01")).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/sign in again/i) });
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    test("a 200 that isn't JSON didn't come from the API, so it's retried", async () => {
        const { fetchFn, api } = setup({ ok: true, status: 200, json: async () => { throw new Error("html"); } }, json(200, { ok: 1 }));
        await expect(api.showPrompt(1, 0, "T2-01")).resolves.toEqual({ ok: 1 });
        expect(fetchFn).toHaveBeenCalledTimes(2);
    });
});

describe("time limits", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const hangingFetch = () => jest.fn((path, { signal }) => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));

    test("a call that hangs is given up after its time limit", async () => {
        const fetchFn = hangingFetch();
        const api = createTranslationApi({ fetchFn, sleep: () => Promise.resolve(), retryDelaysMs: [] });
        const call = api.showPrompt(1, 0, "T2-01");
        jest.advanceTimersByTime(CALL_TIMEOUT_MS - 1);
        expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(false);
        jest.advanceTimersByTime(1);
        await expect(call).rejects.toMatchObject({ retryable: true });
    });

    test("starting waits longer, for a server that's waking up", async () => {
        const fetchFn = hangingFetch();
        const api = createTranslationApi({ fetchFn, sleep: () => Promise.resolve(), retryDelaysMs: [] });
        const call = api.startRound("PRACTICE");
        jest.advanceTimersByTime(CALL_TIMEOUT_MS);
        expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(false);
        jest.advanceTimersByTime(START_TIMEOUT_MS - CALL_TIMEOUT_MS);
        await expect(call).rejects.toMatchObject({ retryable: true });
    });
});

describe("the built-in banks, for the Content Manager", () => {
    test("are read from the server", async () => {
        const banks = { practice: [{ id: "FP-1" }], test: [{ id: "FT-1" }] };
        const fetchFn = jest.fn().mockResolvedValue(json(200, banks));
        await expect(fetchBuiltInBanks(fetchFn)).resolves.toEqual(banks);
        expect(fetchFn).toHaveBeenCalledWith("/api/translation/built-in");
    });

    test("a refusal is an error, not an empty bank to import", async () => {
        const fetchFn = jest.fn().mockResolvedValue(json(403, { message: "Forbidden" }));
        await expect(fetchBuiltInBanks(fetchFn)).rejects.toThrow("Couldn't load the built-in prompts from the server.");
    });
});
