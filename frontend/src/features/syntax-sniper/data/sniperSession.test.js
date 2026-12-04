// Pre-Test and Post-Test must be the same test for every student; Practice
// stays a random draw.

import { practiceBank, testBank } from "./syntaxSniperDrills";
import { buildSniperSession, sniperTestSetId, PRACTICE_SESSION_LENGTH } from "./sniperSession";
import { tierDrills } from "./sniperTiers";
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
        const pre = buildSniperSession("PRE_TEST", banks, { random: seededRandom("student-1") });
        const post = buildSniperSession("POST_TEST", banks, { random: seededRandom("student-2") });
        expect(new Set(ids(post))).toEqual(new Set(ids(pre)));
        expect(sniperTestSetId(post)).toBe(sniperTestSetId(pre));
    });

    test("the order is shuffled per attempt", () => {
        const a = buildSniperSession("PRE_TEST", banks, { random: seededRandom("a") });
        const b = buildSniperSession("PRE_TEST", banks, { random: seededRandom("b") });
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

    test("plays Tier 1 when no tier is given", () => {
        const deck = buildSniperSession("PRACTICE", banks, { random: seededRandom("t") });
        const tier1 = new Set(ids(tierDrills(practiceBank, 1)));
        expect(deck.filter((d) => tier1.has(d.id))).toHaveLength(5);
    });

    test("plays the tier it is given", () => {
        const deck = buildSniperSession("PRACTICE", banks, { tier: 3, random: seededRandom("t") });
        const tier3 = new Set(ids(tierDrills(practiceBank, 3)));
        expect(deck.filter((d) => tier3.has(d.id))).toHaveLength(5);
    });

    test("the tier doesn't change the Pre-Test or Post-Test", () => {
        const atTier1 = buildSniperSession("POST_TEST", banks, { random: seededRandom("x") });
        const atTier4 = buildSniperSession("POST_TEST", banks, { tier: 4, random: seededRandom("x") });
        expect(ids(atTier4)).toEqual(ids(atTier1));
    });
});
