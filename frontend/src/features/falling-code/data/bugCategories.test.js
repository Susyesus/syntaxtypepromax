import {
    BUG_CATEGORIES, OTHER_BUG, MISSPELLING_CATEGORY,
    normalizeBugCategory, bugCategoryOf, emptyBugMisses,
} from "./bugCategories";
import { practiceBank, testBank } from "./fallingBanks";

describe("normalizeBugCategory", () => {
    test("keeps the banks' tags", () => {
        BUG_CATEGORIES.forEach((tag) => expect(normalizeBugCategory(tag)).toBe(tag));
    });

    test("accepts the SRS spelling and loose spacing", () => {
        expect(normalizeBugCategory("MISSING_TERMINATOR")).toBe("missing-terminator");
        expect(normalizeBugCategory("  Mismatched delimiter ")).toBe("mismatched-delimiter");
    });

    test("anything else is other", () => {
        ["loops", "", "missing-semicolon", null, undefined, 3].forEach((raw) => {
            expect(normalizeBugCategory(raw)).toBe(OTHER_BUG);
        });
    });
});

describe("bugCategoryOf", () => {
    test("a buggy line uses its tag", () => {
        expect(bugCategoryOf({ buggy: "int x 5;", correct: "int x = 5;", category: "malformed-declaration" }))
            .toBe("malformed-declaration");
    });

    test("a misspelled word is an incorrect keyword", () => {
        expect(bugCategoryOf({ buggy: "whlie", correct: "while" }, MISSPELLING_CATEGORY)).toBe("incorrect-keyword");
    });

    test("a Content Manager item falls back to its topic field", () => {
        expect(bugCategoryOf({ buggy: "x", correct: "x;", topic: "Missing terminator" })).toBe("missing-terminator");
        expect(bugCategoryOf({ buggy: "x", correct: "x;", topic: "loops" })).toBe(OTHER_BUG);
    });

    test("every built-in buggy line has a known category", () => {
        [...practiceBank.buggyLines, ...testBank.buggyLines].forEach((line) => {
            expect(bugCategoryOf(line)).not.toBe(OTHER_BUG);
        });
    });
});

test("emptyBugMisses has every category, all at 0", () => {
    expect(emptyBugMisses()).toEqual({
        "missing-terminator": 0,
        "mismatched-delimiter": 0,
        "incorrect-keyword": 0,
        "malformed-declaration": 0,
        "wrong-operator": 0,
        other: 0,
    });
});
