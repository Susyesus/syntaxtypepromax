import { drillFigures, sessionFigures, tokenCategory, tokenMissTotals } from "./sniperMetrics";

// The same drills and numbers as the backend's SniperMetricsTest, so the
// results screen and the exports agree.
const drill = (blanks, hits, misses, timeMs) => ({ blanks, hits, misses, timeMs });

describe("drillFigures", () => {
    test("a wrong key adds half a second to the completion time", () => {
        expect(drillFigures(drill(4, 4, 2, 9000))).toEqual({
            blanks: 4, hits: 4, keystrokes: 6, completionMs: 10000, timePerBlankMs: 2500, kpm: 36, accuracy: 67,
        });
    });

    test("a drill with no keys pressed has 0 KPM and 0% accuracy", () => {
        const f = drillFigures(drill(3, 0, 0, 25000));
        expect(f.kpm).toBe(0);
        expect(f.accuracy).toBe(0);
        expect(f.timePerBlankMs).toBe(8333);
    });

    test("time per blank rounds to the nearest millisecond", () => {
        expect(drillFigures(drill(3, 3, 2, 4000)).timePerBlankMs).toBe(1667);
    });

    test("no time gives no KPM, and no blanks no time per blank", () => {
        expect(drillFigures(drill(2, 0, 0, 0)).kpm).toBeNull();
        expect(drillFigures(drill(0, 0, 0, 4000)).timePerBlankMs).toBeNull();
    });
});

describe("sessionFigures", () => {
    test("uses the sums over the drills", () => {
        expect(sessionFigures([drill(4, 4, 2, 9000), drill(3, 1, 1, 24500)])).toEqual({
            blanks: 7, hits: 5, keystrokes: 8, completionMs: 35000, timePerBlankMs: 5000, kpm: 13.7, accuracy: 63,
        });
    });

    test("is null for no drills", () => {
        expect(sessionFigures([])).toBeNull();
    });
});

describe("tokens", () => {
    test("classifies the token a blank expects", () => {
        expect([";", ",", "{", "}", "(", ")", "=", null].map(tokenCategory)).toEqual([
            "missing-semicolon", "missing-comma", "missing-brace", "missing-brace",
            "missing-parenthesis", "missing-parenthesis", "missing-token", null,
        ]);
    });

    test("totals wrong keys by token over the session, largest first, without the zeros", () => {
        const drills = [
            { tokenMisses: { "missing-semicolon": 1, "missing-brace": 2 } },
            { tokenMisses: { "missing-brace": 1, "missing-comma": 0 } },
            { tokenMisses: { "missing-token": 1 } },
            {},
        ];
        expect(tokenMissTotals(drills)).toEqual([
            { token: "missing-brace", label: "Brace", count: 3 },
            { token: "missing-semicolon", label: "Semicolon", count: 1 },
            { token: "missing-token", label: "Other", count: 1 },
        ]);
    });
});
