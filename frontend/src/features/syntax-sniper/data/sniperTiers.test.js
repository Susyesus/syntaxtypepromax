import { practiceBank } from "./syntaxSniperDrills";
import { practiceRound, tierDrills, validTier } from "./sniperTiers";
import { seededRandom } from "../../../shared/assessment/testSets";

const ids = (drills) => drills.map((d) => d.id);

const drill = (id, difficulty, blanks) => ({ id, difficulty, answers: new Array(blanks).fill(";") });

describe("tierDrills", () => {
    // The tiers agreed for the built-in bank. A change to a drill's difficulty
    // or blanks that moves it between tiers fails here, on purpose.
    test.each([
        [1, ["P2-01", "P2-07", "P2-16", "P2-02", "P2-05"]],
        [2, ["P2-06", "P2-12", "P2-19", "P2-11", "P2-03"]],
        [3, ["P2-09", "P2-14", "P2-17", "P2-04", "P2-10"]],
        [4, ["P2-15", "P2-18", "P2-08", "P2-13", "P2-20"]],
    ])("the built-in bank's Tier %i", (tier, expected) => {
        expect(ids(tierDrills(practiceBank, tier))).toEqual(expected);
    });

    test("ranks by difficulty, then blanks, then id, whatever the bank's order", () => {
        const bank = [
            drill("H-1", "hard", 1), drill("M-2", "medium", 3), drill("E-10", "easy", 2),
            drill("E-9", "easy", 2), drill("M-1", "medium", 1), drill("E-1", "easy", 4),
            drill("X-1", "tricky", 1), drill("H-2", "hard", 2),
        ];
        expect([1, 2, 3, 4].map((t) => ids(tierDrills(bank, t)))).toEqual([
            ["E-9", "E-10"], ["E-1", "M-1"], ["X-1", "M-2"], ["H-1", "H-2"],
        ]);
    });

    test("splits an uneven bank into four tiers that hold every drill once", () => {
        const bank = Array.from({ length: 7 }, (_, i) => drill(`D-${i + 1}`, "easy", 1));
        const tiers = [1, 2, 3, 4].map((t) => ids(tierDrills(bank, t)));
        expect(tiers.flat().sort()).toEqual(ids(bank).sort());
        tiers.forEach((t) => expect(t.length).toBeGreaterThanOrEqual(1));
    });
});

describe("practiceRound", () => {
    const tierOf = (id) => [1, 2, 3, 4].find((t) => ids(tierDrills(practiceBank, t)).includes(id));

    test.each([
        [1, 2],
        [2, 1],
        [3, 2],
        [4, 3],
    ])("Tier %i plays its 5 drills and 1 review drill from Tier %i", (tier, reviewTier) => {
        const round = practiceRound(practiceBank, tier, 6, seededRandom(`round-${tier}`));
        expect(round).toHaveLength(6);
        expect(new Set(ids(round)).size).toBe(6);
        const tiers = round.map((d) => tierOf(d.id));
        expect(tiers.filter((t) => t === tier)).toHaveLength(5);
        expect(tiers.filter((t) => t === reviewTier)).toHaveLength(1);
    });

    test("the review drill isn't always last", () => {
        const positions = new Set();
        for (let i = 0; i < 20; i++) {
            const round = practiceRound(practiceBank, 2, 6, seededRandom(`order-${i}`));
            positions.add(round.findIndex((d) => tierOf(d.id) !== 2));
        }
        expect(positions.size).toBeGreaterThan(1);
    });

    test("a bank of 6 plays every drill", () => {
        const bank = Array.from({ length: 6 }, (_, i) => drill(`D-${i + 1}`, "easy", i + 1));
        [1, 2, 3, 4].forEach((tier) => {
            expect(ids(practiceRound(bank, tier, 6)).sort()).toEqual(ids(bank).sort());
        });
    });

    test("a larger bank still plays 5 from the tier and 1 review drill", () => {
        const big = [...practiceBank, ...practiceBank.map((d) => ({ ...d, id: `${d.id}-x` }))];
        const tier3 = new Set(ids(tierDrills(big, 3)));
        const round = practiceRound(big, 3, 6, seededRandom("big"));
        expect(round.filter((d) => tier3.has(d.id))).toHaveLength(5);
    });

    test("an unknown tier plays Tier 1", () => {
        const tier1 = new Set(ids(tierDrills(practiceBank, 1)));
        [0, 5, 2.5, "3", null, undefined].forEach((tier) => {
            const round = practiceRound(practiceBank, tier, 6, seededRandom("x"));
            expect(round.filter((d) => tier1.has(d.id))).toHaveLength(5);
        });
        expect(validTier(4)).toBe(4);
    });
});
