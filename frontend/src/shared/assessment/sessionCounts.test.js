import { sessionCounts, sessionSeconds } from "./sessionCounts";

describe("sessionCounts", () => {
    test("the total is every unit answered, right or wrong", () => {
        expect(sessionCounts(7, 3)).toEqual({ correctCount: 7, totalCount: 10, errorCount: 3 });
    });

    test("errors never exceed the total, and right + wrong always equals it", () => {
        [[0, 0], [0, 5], [5, 0], [1, 40], [40, 1], [123, 77]].forEach(([right, wrong]) => {
            const c = sessionCounts(right, wrong);
            expect(c.errorCount).toBeLessThanOrEqual(c.totalCount);
            expect(c.correctCount + c.errorCount).toBe(c.totalCount);
        });
    });

    test("bad input counts as 0 instead of breaking the submission", () => {
        expect(sessionCounts(undefined, null)).toEqual({ correctCount: 0, totalCount: 0, errorCount: 0 });
        expect(sessionCounts(NaN, -4)).toEqual({ correctCount: 0, totalCount: 0, errorCount: 0 });
        expect(sessionCounts(2.9, 1.2)).toEqual({ correctCount: 2, totalCount: 3, errorCount: 1 });
    });
});

describe("sessionSeconds", () => {
    test("rounds to whole seconds", () => {
        expect(sessionSeconds(1499)).toBe(1);
        expect(sessionSeconds(1500)).toBe(2);
        expect(sessionSeconds(61_000)).toBe(61);
    });

    test("is never 0 for a session that was played", () => {
        [0, 1, 499, -2000, NaN, undefined].forEach((ms) => {
            expect(sessionSeconds(ms)).toBe(1);
        });
    });
});
