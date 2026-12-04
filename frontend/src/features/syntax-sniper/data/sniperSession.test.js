// Pre-Test and Post-Test must be the same test for every student; Practice
// stays a random draw.

import { practiceBank, testBank } from "./syntaxSniperDrills";
import { buildSniperSession, sniperTestSetId, PRACTICE_SESSION_LENGTH } from "./sniperSession";
import { seededRandom } from "../../../shared/assessment/testSets";
import { TOPICS } from "../../../shared/assessment/topics";

const banks = { practice: practiceBank, test: testBank };
const ids = (deck) => deck.map((d) => d.id);

describe("Pre-Test and Post-Test", () => {
    test("play all 20 test drills, 5 per topic", () => {
        const deck = buildSniperSession("PRE_TEST", banks);
        expect(deck).toHaveLength(20);
        expect(new Set(ids(deck))).toEqual(new Set(ids(testBank)));
        TOPICS.forEach((topic) => {
            expect(deck.filter((d) => d.topic === topic)).toHaveLength(5);
        });
    });

    test("Pre and Post hold the same drills, so they share one set label", () => {
        const pre = buildSniperSession("PRE_TEST", banks, seededRandom("student-1"));
        const post = buildSniperSession("POST_TEST", banks, seededRandom("student-2"));
        expect(new Set(ids(post))).toEqual(new Set(ids(pre)));
        expect(sniperTestSetId(post)).toBe(sniperTestSetId(pre));
    });

    test("the order is shuffled per attempt", () => {
        const a = buildSniperSession("PRE_TEST", banks, seededRandom("a"));
        const b = buildSniperSession("PRE_TEST", banks, seededRandom("b"));
        expect(ids(a)).not.toEqual(ids(b));
    });

    test("never includes a practice drill", () => {
        const practiceIds = new Set(ids(practiceBank));
        expect(buildSniperSession("POST_TEST", banks).some((d) => practiceIds.has(d.id))).toBe(false);
    });

    test("a larger authored bank is still capped at 20", () => {
        const big = [...testBank, ...testBank.map((d) => ({ ...d, id: `${d.id}-x` }))];
        expect(buildSniperSession("PRE_TEST", { practice: practiceBank, test: big })).toHaveLength(20);
    });

    test("editing a drill changes the set label", () => {
        const edited = testBank.map((d, i) => (i === 0 ? { ...d, answers: [...d.answers].reverse().concat(";") } : d));
        expect(sniperTestSetId(edited)).not.toBe(sniperTestSetId(testBank));
    });
});

describe("Practice", () => {
    test("draws 6 drills from the practice bank", () => {
        const deck = buildSniperSession("PRACTICE", banks);
        expect(deck).toHaveLength(PRACTICE_SESSION_LENGTH);
        const practiceIds = new Set(ids(practiceBank));
        deck.forEach((d) => expect(practiceIds.has(d.id)).toBe(true));
    });
});
