import {
    fingerprint, testSetId, seededRandom, shuffledWith, pickTestSet, isTestMode,
} from "./testSets";

// The shape the backend accepts (ScoreController.TEST_SET_LABEL).
const BACKEND_LABEL = /^[a-z][a-z0-9-]{0,63}$/;

describe("set labels", () => {
    test("the same content always gives the same label", () => {
        expect(fingerprint("int x = 0;")).toBe(fingerprint("int x = 0;"));
        expect(testSetId("sniper", [["T2-01", "x_"]])).toBe(testSetId("sniper", [["T2-01", "x_"]]));
    });

    test("any edit gives a new label", () => {
        expect(testSetId("sniper", [["T2-01", ";"]])).not.toBe(testSetId("sniper", [["T2-01", ","]]));
    });

    test("labels have the shape the backend stores", () => {
        // Many inputs, because a bare hash that happened to start with a digit
        // would be dropped by the backend without an error.
        ["sniper", "translation", "falling"].forEach((game) => {
            for (let i = 0; i < 50; i++) {
                const label = testSetId(game, [i]);
                expect(label).toMatch(BACKEND_LABEL);
                expect(label).toMatch(new RegExp(`^${game}-[0-9a-f]{8}$`));
            }
        });
    });

    test("only Pre-Test and Post-Test are test modes", () => {
        expect(isTestMode("PRE_TEST")).toBe(true);
        expect(isTestMode("POST_TEST")).toBe(true);
        expect(isTestMode("PRACTICE")).toBe(false);
        expect(isTestMode(null)).toBe(false);
    });
});

describe("seededRandom", () => {
    test("one seed gives one sequence", () => {
        const a = seededRandom("seed");
        const b = seededRandom("seed");
        const first = Array.from({ length: 20 }, a);
        expect(Array.from({ length: 20 }, b)).toEqual(first);
        first.forEach((n) => {
            expect(n).toBeGreaterThanOrEqual(0);
            expect(n).toBeLessThan(1);
        });
    });

    test("different seeds give different sequences", () => {
        const a = Array.from({ length: 5 }, seededRandom("a"));
        const b = Array.from({ length: 5 }, seededRandom("b"));
        expect(a).not.toEqual(b);
    });
});

describe("shuffledWith", () => {
    test("returns a permutation and leaves the input alone", () => {
        const input = [1, 2, 3, 4, 5, 6];
        const out = shuffledWith(input, seededRandom("x"));
        expect([...out].sort()).toEqual(input);
        expect(input).toEqual([1, 2, 3, 4, 5, 6]);
    });
});

describe("pickTestSet", () => {
    const item = (id, topic, difficulty) => ({ id, topic, difficulty });
    const bank = [
        item("A-1", "loops", "hard"), item("A-2", "loops", "easy"), item("A-3", "loops", "medium"),
        item("A-4", "loops", "medium"), item("A-5", "loops", "easy"),
        item("B-1", "basics", "easy"), item("B-2", "basics", "medium"), item("B-3", "basics", "medium"),
        item("B-4", "basics", "hard"),
    ];

    test("follows the difficulty plan per topic, in id order", () => {
        const set = pickTestSet(bank, { topics: ["basics", "loops"], perTopic: 4, plan: ["easy", "medium", "medium", "hard"] });
        expect(set.map((i) => i.id)).toEqual(["B-1", "B-2", "B-3", "B-4", "A-2", "A-3", "A-4", "A-1"]);
    });

    test("does not depend on the order the bank arrives in", () => {
        const opts = { topics: ["basics", "loops"], perTopic: 3, plan: ["easy", "hard"] };
        const ids = (b) => pickTestSet(b, opts).map((i) => i.id);
        expect(ids([...bank].reverse())).toEqual(ids(bank));
        expect(ids(shuffledWith(bank, seededRandom("order")))).toEqual(ids(bank));
    });

    test("tops up a topic that lacks a planned difficulty", () => {
        const set = pickTestSet(bank, { topics: ["basics"], perTopic: 3, plan: ["hard", "hard", "hard"] });
        expect(set.map((i) => i.id)).toEqual(["B-4", "B-1", "B-2"]);
    });

    test("fills from other items when a topic is short, up to the size", () => {
        const set = pickTestSet(bank, { topics: ["basics", "functions"], perTopic: 4 });
        expect(set).toHaveLength(8);
        expect(set.slice(0, 4).every((i) => i.topic === "basics")).toBe(true);
    });

    test("never returns more items than the bank has", () => {
        expect(pickTestSet(bank.slice(0, 3), { topics: ["loops"], perTopic: 10 })).toHaveLength(3);
    });
});
