// The typed text is one line, typed left to right and matched from its start.
// These keys would add a line break or move the caret, so the game swallows
// them. Enter used to put an invisible "\n" in the input, after which nothing
// on screen could match.
export const SWALLOWED_KEYS = new Set([
    "Enter", "Tab", "Delete",
    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
    "Home", "End", "PageUp", "PageDown",
]);

// What Backspace leaves of the typed text, as in a text field: one character;
// with Ctrl or Alt the last word or run of symbols and the spaces after it;
// with Cmd, nothing.
export const eraseTyped = (typed, { ctrlKey = false, altKey = false, metaKey = false } = {}) => {
    if (metaKey) return "";
    if (ctrlKey || altKey) return typed.replace(/(?:\w+|[^\w\s]+)?\s*$/, "");
    return typed.slice(0, -1);
};

// The falling item the typed text is heading for: the first whose answer
// starts with it. A line of a sequence counts only on that sequence's turn.
export const matchingWord = (words, typed, sequenceProgress) =>
    words.find((w) => {
        if (!(w.expected || w.text).startsWith(typed)) return false;
        return w.groupId == null || w.seqOrder === (sequenceProgress[w.groupId] ?? 0);
    });
