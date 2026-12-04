// Falling Code's spawn and fall tuning. Shared by the live game and by the
// fixed Pre-Test / Post-Test schedule, so the two cannot drift apart.

export const BASE_FALL_RATE = 7; // % of the play area per second at speed 1
export const SPAWN_INTERVAL_MS = 1800; // at speed 1, before the difficulty ramp

// Difficulty ramp: after this fraction of the game has elapsed, full code lines
// begin to drop. The chance ramps with continued progress, so the back half of
// the round is meaningfully harder than the start.
export const LINE_PHASE_START = 0.4;
export const LINE_CHANCE_MAX = 0.35;
export const LINE_CHANCE_GROWTH = 0.7;
export const LINE_FALL_MUL = 0.55;
export const DIFFICULTY_FALL_RAMP = 0.5;
// Keyword suppression: once line phase begins, keyword spawn probability shrinks
// linearly, reaching MAX_KEYWORD_SUPPRESSION (85%) at round end so the screen
// isn't cluttered with keywords while code lines and sequence blocks are active.
export const MAX_KEYWORD_SUPPRESSION = 0.85;
// Sequence blocks start dropping after SEQ_PHASE_START fraction of the round.
export const SEQ_PHASE_START = 0.65;
export const SEQ_CHANCE_MAX = 0.45;
// Share of line spawns that are buggy lines once the bug phase has unlocked.
export const BUGGY_LINE_CHANCE = 0.3;
