// Error categories for Bug Smasher's bugs (SRS v3.0 T1.1 "error-category
// recording", T6.2 item 7). They are the tags the banks put on buggy lines,
// and the backend stores one count per tag (BugMisses.java).
//
// A misspelled keyword is an incorrect keyword. A Content Manager item may
// carry free text instead of a tag; its spelling is normalised, and anything
// still unknown counts as "other", so the counts always add up to every bug
// that fell without being fixed.

export const BUG_CATEGORIES = Object.freeze([
    "missing-terminator",
    "mismatched-delimiter",
    "incorrect-keyword",
    "malformed-declaration",
    "wrong-operator",
]);
export const OTHER_BUG = "other";
export const MISSPELLING_CATEGORY = "incorrect-keyword";

export const normalizeBugCategory = (raw) => {
    if (typeof raw !== "string") return OTHER_BUG;
    const tag = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
    return BUG_CATEGORIES.includes(tag) ? tag : OTHER_BUG;
};

// The category of a bug from a bank entry: its own tag, else the Content
// Manager's "Topic / category" field, else `fallback`.
export const bugCategoryOf = (entry, fallback = OTHER_BUG) =>
    normalizeBugCategory(entry?.category ?? entry?.topic ?? fallback);

// Every category at 0: the shape the score payload sends.
export const emptyBugMisses = () =>
    Object.fromEntries([...BUG_CATEGORIES, OTHER_BUG].map((c) => [c, 0]));
