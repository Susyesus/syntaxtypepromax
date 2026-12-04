// Syntax Sniper's speed and accuracy figures, per drill and per session
// (SRS T2.1, SDD 3.1.3):
//
//   completion time    = time on the drill + 500 ms per wrong key
//   keystrokes         = hits + misses (one right key fills one blank)
//   time per blank     = completion time / blanks
//   KPM                = keystrokes / completion time in minutes
//   keystroke accuracy = hits / keystrokes x 100, and 0 with no keystrokes
//
// A session's figures use the sums over its drills. The server works out the
// same figures for the exports (backend SniperMetrics.java): when one changes,
// the other must too.

export const PENALTY_MS_PER_MISS = 500;

// The token a blank expects, in the vocabulary of the drill rows' error
// categories. Wrong keys and missed drills are both classified by it, which is
// what gives the error distribution by token type.
const TOKEN_CATEGORY = {
    ";": "missing-semicolon",
    ",": "missing-comma",
    "{": "missing-brace",
    "}": "missing-brace",
    "(": "missing-parenthesis",
    ")": "missing-parenthesis",
};

export const OTHER_TOKEN = "missing-token";

export const TOKEN_LABEL = {
    "missing-semicolon": "Semicolon",
    "missing-comma": "Comma",
    "missing-brace": "Brace",
    "missing-parenthesis": "Parenthesis",
    [OTHER_TOKEN]: "Other",
};

export const tokenCategory = (expectedChar) =>
    expectedChar == null ? null : (TOKEN_CATEGORY[expectedChar] ?? OTHER_TOKEN);

const completionMs = (d) => d.timeMs + PENALTY_MS_PER_MISS * d.misses;

const figures = ({ blanks, hits, misses, ms }) => {
    const keystrokes = hits + misses;
    return {
        blanks,
        hits,
        keystrokes,
        completionMs: ms,
        timePerBlankMs: blanks === 0 ? null : Math.round(ms / blanks),
        kpm: ms === 0 ? null : Math.round(keystrokes * 60000 / ms * 10) / 10,
        accuracy: keystrokes === 0 ? 0 : Math.round(hits * 100 / keystrokes),
    };
};

// `drill` is a drill log entry: { blanks, hits, misses, timeMs }.
export const drillFigures = (drill) =>
    figures({ blanks: drill.blanks, hits: drill.hits, misses: drill.misses, ms: completionMs(drill) });

export const sessionFigures = (drills) => {
    if (drills.length === 0) return null;
    return figures(drills.reduce((sum, d) => ({
        blanks: sum.blanks + d.blanks,
        hits: sum.hits + d.hits,
        misses: sum.misses + d.misses,
        ms: sum.ms + completionMs(d),
    }), { blanks: 0, hits: 0, misses: 0, ms: 0 }));
};

// Wrong keys over the session by token, largest first, leaving out tokens with none.
export const tokenMissTotals = (drills) => {
    const totals = {};
    drills.forEach((d) => Object.entries(d.tokenMisses ?? {}).forEach(([token, n]) => {
        totals[token] = (totals[token] ?? 0) + n;
    }));
    return Object.entries(totals)
        .filter(([, n]) => n > 0)
        .sort(([, a], [, b]) => b - a)
        .map(([token, count]) => ({ token, label: TOKEN_LABEL[token] ?? TOKEN_LABEL[OTHER_TOKEN], count }));
};
