// The counts and time every scored session sends (SRS v3.0 T6.2 items 5-6,
// SDD 3.1.7 "Uniform counts").
//
// Each game counts in one unit: keystrokes in Syntax Sniper, items in
// Translation Terminal and Falling Code. A unit is either right or wrong, and
// the total is every unit answered, so errorCount never exceeds totalCount and
// correctCount + errorCount always equals it.
//
// Bad input becomes 0 rather than throwing: this runs as a Pre-Test or
// Post-Test ends, and throwing there would lose the student's only attempt.

const wholeCount = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export const sessionCounts = (right, wrong) => {
    const correctCount = wholeCount(right);
    const errorCount = wholeCount(wrong);
    return { correctCount, totalCount: correctCount + errorCount, errorCount };
};

// Whole seconds a played session took. Never 0: a session that ran took some
// time, and 0 is what made the pilot's timing data unusable.
export const sessionSeconds = (ms) =>
    Math.max(1, Math.round(Number.isFinite(ms) ? ms / 1000 : 0));
