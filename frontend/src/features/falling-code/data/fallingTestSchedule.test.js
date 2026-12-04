// The Falling Code Pre-Test / Post-Test schedule: the same items at the same
// moments for every student, built from the test bank only.

import { buildChallengeForMode, practiceBank } from "./fallingBanks";
import {
    buildTestSchedule, buildFixedTestSchedule, fallingTestSetId, scheduleKind,
} from "./fallingTestSchedule";
import { getBugInjectionConfig } from "./bugInjectionConfig";
import { BUG_CATEGORIES } from "./bugCategories";

const poolsFor = (c) => ({
    correct: c.words,
    wrong: c.wrongWords,
    lines: c.codeLines,
    buggyLines: c.buggyLines,
    sequenceBlocks: c.sequenceBlocks,
});
const pre = buildChallengeForMode("PRE_TEST");
const post = buildChallengeForMode("POST_TEST");
const scheduleFor = (c) => buildFixedTestSchedule(poolsFor(c), { duration: c.testTimer, speed: c.speed });
const textsOf = (schedule) => schedule.flatMap((e) => (e.kind === "sequence" ? e.lines.map((l) => l.text) : [e.text]));

describe("the fixed schedule", () => {
    const schedule = scheduleFor(pre);

    test("is identical every time it is built", () => {
        expect(scheduleFor(pre)).toEqual(schedule);
    });

    test("is the same for the Pre-Test and the Post-Test", () => {
        expect(scheduleFor(post)).toEqual(schedule);
        expect(fallingTestSetId(scheduleFor(post))).toBe(fallingTestSetId(schedule));
    });

    test("contains every kind of item", () => {
        const kinds = new Set(schedule.map(scheduleKind));
        expect([...kinds].sort()).toEqual(["buggy-line", "keyword", "line", "misspelling", "sequence"]);
    });

    test("runs in time order inside the 60-second round", () => {
        expect(schedule.length).toBeGreaterThan(20);
        schedule.forEach((e, i) => {
            expect(e.at).toBeGreaterThan(0);
            expect(e.at).toBeLessThanOrEqual(pre.testTimer);
            if (i > 0) expect(e.at).toBeGreaterThan(schedule[i - 1].at);
        });
    });

    test("drops only test-bank items", () => {
        const allowed = new Set([
            ...pre.words,
            ...pre.wrongWords.map((w) => w.buggy),
            ...pre.codeLines,
            ...pre.buggyLines.map((b) => b.buggy),
            ...pre.sequenceBlocks.flat(),
        ]);
        textsOf(schedule).forEach((t) => expect(allowed.has(t)).toBe(true));
        const practiceOnly = [...practiceBank.codeLines, ...practiceBank.buggyLines.map((b) => b.buggy)];
        textsOf(schedule).forEach((t) => expect(practiceOnly).not.toContain(t));
    });

    test("asks for the fix, not the bug, on every buggy item", () => {
        schedule.filter((e) => e.kind !== "sequence" && !e.isCorrect).forEach((e) => {
            expect(e.expected).not.toBe(e.text);
        });
    });

    test("starts with plain keywords, as the live game does", () => {
        const { unlockAfterWords } = getBugInjectionConfig();
        schedule.slice(0, unlockAfterWords).forEach((e) => {
            expect(scheduleKind(e)).toBe("keyword");
        });
    });

    test("never drops two keywords on top of each other", () => {
        const words = schedule.filter((e) => e.kind === "word");
        words.forEach((a, i) => words.slice(i + 1).forEach((b) => {
            if (b.at - a.at < 1) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(14);
        }));
    });

    test("an edited bank gives a new set label", () => {
        const edited = { ...poolsFor(pre), correct: [...pre.words.slice(1), "unsigned"] };
        const other = buildFixedTestSchedule(edited, { duration: 60 });
        expect(fallingTestSetId(other)).not.toBe(fallingTestSetId(schedule));
    });

    test("every bug carries its error category, and nothing else does", () => {
        const items = schedule.flatMap((e) => (e.kind === "sequence" ? e.lines : [e]));
        items.filter((item) => item.isCorrect).forEach((item) => expect(item.category).toBeUndefined());
        items.filter((item) => !item.isCorrect).forEach((item) => expect(BUG_CATEGORIES).toContain(item.category));
        const misspellings = schedule.filter((e) => scheduleKind(e) === "misspelling");
        expect(misspellings.length).toBeGreaterThan(0);
        misspellings.forEach((e) => expect(e.category).toBe("incorrect-keyword"));
        const buggyLine = schedule.find((e) => scheduleKind(e) === "buggy-line");
        expect(buggyLine.category).toBe(pre.buggyLines.find((b) => b.buggy === buggyLine.text).category);
    });

    test("categories do not change the set label", () => {
        const untagged = schedule.map(({ category, ...e }) => (e.kind === "sequence"
            ? { ...e, lines: e.lines.map(({ category: c, ...l }) => l) }
            : e));
        expect(fallingTestSetId(untagged)).toBe(fallingTestSetId(schedule));
    });

    test("the built-in test keeps the label it shipped with", () => {
        // A new label splits the study's cohorts in the exports. Change this
        // only together with a deliberate change to the test's items.
        expect(fallingTestSetId(schedule)).toBe("falling-d5f43085");
    });
});

describe("pools without some kinds", () => {
    test("a bank with no sequences still gets a full schedule", () => {
        const pools = { ...poolsFor(pre), sequenceBlocks: [] };
        const schedule = buildFixedTestSchedule(pools, { duration: 60 });
        expect(schedule.length).toBeGreaterThan(20);
        expect(schedule.some((e) => e.kind === "sequence")).toBe(false);
    });

    test("one seed always gives the same schedule", () => {
        const a = buildTestSchedule(poolsFor(pre), { duration: 60, seed: "x" });
        expect(buildTestSchedule(poolsFor(pre), { duration: 60, seed: "x" })).toEqual(a);
    });
});
