import { CALL_TIMEOUT_MS, START_TIMEOUT_MS } from "../../../shared/api/retryingPost";
import { createChallengeRoundsApi, RoundError } from "./challengeRoundsApi";

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const setup = (...replies) => {
    const fetchFn = jest.fn();
    replies.forEach((r) => (r instanceof Error ? fetchFn.mockRejectedValueOnce(r) : fetchFn.mockResolvedValueOnce(r)));
    return { fetchFn, api: createChallengeRoundsApi({ fetchFn, sleep: jest.fn().mockResolvedValue() }) };
};
const sent = (fetchFn, i = 0) => ({ path: fetchFn.mock.calls[i][0], ...fetchFn.mock.calls[i][1], body: JSON.parse(fetchFn.mock.calls[i][1].body) });

describe("the requests", () => {
    test("start posts to the challenge's rounds", async () => {
        const round = { attemptId: 9, questions: [], answered: [] };
        const { fetchFn, api } = setup(json(200, round));
        await expect(api.startRound(12)).resolves.toEqual(round);
        expect(sent(fetchFn)).toMatchObject({ path: "/api/class-challenges/12/rounds", method: "POST", body: {} });
    });

    test("show names the round and the question", async () => {
        const { fetchFn, api } = setup(json(200, { position: 2, millisLeft: 18000 }));
        await expect(api.showQuestion(12, 9, 2)).resolves.toEqual({ position: 2, millisLeft: 18000 });
        expect(sent(fetchFn)).toMatchObject({ path: "/api/class-challenges/12/rounds/9/items/2", body: {} });
    });

    test("check sends the answer and whether the timer ran out", async () => {
        const reply = { isCorrect: true, timedOut: false, points: 120, finished: false, summary: null };
        const { fetchFn, api } = setup(json(200, reply));
        await expect(api.checkAnswer(12, 9, 2, "int x = 1;", false)).resolves.toEqual(reply);
        expect(sent(fetchFn)).toMatchObject({
            path: "/api/class-challenges/12/rounds/9/items/2/check",
            body: { studentAnswer: "int x = 1;", timedOut: false },
        });
    });

    test("ids from the address bar can't change the path", async () => {
        const { fetchFn, api } = setup(json(200, {}));
        await api.startRound("3/../../admin");
        expect(fetchFn.mock.calls[0][0]).toBe("/api/class-challenges/3%2F..%2F..%2Fadmin/rounds");
    });

    test("a refusal carries the server's reason and isn't retried", async () => {
        const { fetchFn, api } = setup(json(409, { message: "You have used all your attempts for this challenge." }));
        const call = api.startRound(12);
        await expect(call).rejects.toBeInstanceOf(RoundError);
        await expect(call).rejects.toMatchObject({ status: 409, retryable: false, message: "You have used all your attempts for this challenge." });
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });
});

describe("time limits", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const hanging = () => {
        const fetchFn = jest.fn((path, { signal }) => new Promise((_, reject) => {
            signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }));
        return { fetchFn, api: createChallengeRoundsApi({ fetchFn, sleep: () => Promise.resolve(), retryDelaysMs: [] }) };
    };

    test("starting waits for a server that's waking up", async () => {
        const { fetchFn, api } = hanging();
        const call = api.startRound(12);
        jest.advanceTimersByTime(START_TIMEOUT_MS - 1);
        expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(false);
        jest.advanceTimersByTime(1);
        await expect(call).rejects.toMatchObject({ retryable: true });
    });

    test.each([
        ["show", (api) => api.showQuestion(12, 9, 0)],
        ["check", (api) => api.checkAnswer(12, 9, 0, "x", false)],
    ])("%s gives up after the shorter limit", async (_, call) => {
        const { fetchFn, api } = hanging();
        const pending = call(api);
        jest.advanceTimersByTime(CALL_TIMEOUT_MS - 1);
        expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(false);
        jest.advanceTimersByTime(1);
        await expect(pending).rejects.toMatchObject({ retryable: true });
    });
});
