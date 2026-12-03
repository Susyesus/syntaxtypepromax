// The fixed Pre-Test / Post-Test schedule for Falling Code: what falls, where,
// and when, worked out before the round starts.
//
// The live game decides each spawn from what the player has done so far (bug
// words unlock after N catches, a new line waits for the last one to clear),
// so two students never see the same round. A test needs the same items at the
// same moments for everyone, so this replays the game's own spawn rules ahead
// of time with a fixed seed, assuming a student who clears what they are given:
//   - "words caught" becomes "items dropped so far";
//   - a line counts as cleared LINE_CLEAR_SECONDS after it appears.
// Everything else (timing, ramps, chances, spacing) is the live game's tuning.

import { bugInjectionChance, getBugInjectionConfig } from "./bugInjectionConfig";
import {
    BASE_FALL_RATE, BUGGY_LINE_CHANCE, DIFFICULTY_FALL_RAMP, LINE_CHANCE_GROWTH,
    LINE_CHANCE_MAX, LINE_FALL_MUL, LINE_PHASE_START, MAX_KEYWORD_SUPPRESSION,
    SEQ_CHANCE_MAX, SEQ_PHASE_START, SPAWN_INTERVAL_MS,
} from "./fallingTuning";
import { seededRandom, testSetId } from "../../../shared/assessment/testSets";
import { bugCategoryOf, MISSPELLING_CATEGORY } from "./bugCategories";

export const FALLING_TEST_SEED = "falling-test-v1";
export const LINE_CLEAR_SECONDS = 8;
const STEP_SECONDS = 0.05;

const pick = (random, list) => list[Math.floor(random() * list.length)];

const asLine = (line) =>
    typeof line === "string"
        ? { text: line, expected: line, isCorrect: true }
        : { text: line.buggy, expected: line.correct, isCorrect: false, category: bugCategoryOf(line) };

/**
 * `pools` has the shape the game builds in startChallenge:
 * { correct, wrong, lines, buggyLines, sequenceBlocks }.
 *
 * Returns events sorted by `at` (seconds into the round):
 *   { at, kind: "word", text, expected, x, isCorrect, category? }
 *   { at, kind: "line", text, expected, x, isCorrect, category? }
 *   { at, kind: "sequence", lines: [{ text, expected, isCorrect, category? }], xs }
 * `category` (bugCategories.js) is on bugs only.
 */
export const buildTestSchedule = (pools, { duration, speed = 1, seed = FALLING_TEST_SEED }) => {
    const random = seededRandom(seed);
    const unlockAfter = getBugInjectionConfig().unlockAfterWords;
    const lines = pools.lines || [];
    const buggyLines = pools.buggyLines || [];
    const sequenceBlocks = pools.sequenceBlocks || [];
    const events = [];
    // On screen: { x, y, isLine, clearAt }. Words stay until they fall off,
    // which keeps the spacing checks conservative.
    let inFlight = [];
    let dropped = 0;
    let lastSpawn = 0;

    const trySpawn = (at, progress) => {
        if (pools.correct.length + pools.wrong.length === 0) return;
        const bugPhaseUnlocked = dropped >= unlockAfter;
        const wrongChance = bugInjectionChance(dropped);
        const anyLineInFlight = inFlight.some((w) => w.isLine);
        const lineChance = (lines.length > 0 && progress >= LINE_PHASE_START && !anyLineInFlight)
            ? Math.min(LINE_CHANCE_MAX, (progress - LINE_PHASE_START) * LINE_CHANCE_GROWTH)
            : 0;

        if (random() < lineChance) {
            const seqChance = sequenceBlocks.length > 0 && progress >= SEQ_PHASE_START
                ? Math.min(SEQ_CHANCE_MAX, ((progress - SEQ_PHASE_START) / (1 - SEQ_PHASE_START)) * SEQ_CHANCE_MAX)
                : 0;

            if (random() < seqChance) {
                if (inFlight.some((w) => w.y < 6)) return;
                const block = pick(random, sequenceBlocks).slice(0, 3).map(asLine);
                const xs = block.length === 2 ? [28, 72] : [18, 50, 82];
                events.push({ at, kind: "sequence", lines: block, xs });
                block.forEach((_, i) => inFlight.push({ x: xs[i], y: 0, isLine: true, clearAt: at + LINE_CLEAR_SECONDS }));
                dropped += block.length;
                return;
            }

            const useBuggyLine = bugPhaseUnlocked && buggyLines.length > 0 && random() < BUGGY_LINE_CHANCE;
            const line = useBuggyLine ? asLine(pick(random, buggyLines)) : asLine(pick(random, lines));
            if (inFlight.some((w) => w.y < 6 && Math.abs(w.x - 50) < 30)) return;
            events.push({ at, kind: "line", ...line, x: 50 });
            inFlight.push({ x: 50, y: 0, isLine: true, clearAt: at + LINE_CLEAR_SECONDS });
            dropped += 1;
            return;
        }

        if (progress >= LINE_PHASE_START) {
            const linePhaseProgress = (progress - LINE_PHASE_START) / (1 - LINE_PHASE_START);
            if (random() < linePhaseProgress * MAX_KEYWORD_SUPPRESSION) return;
        }

        const useWrong = pools.wrong.length > 0 && random() < wrongChance;
        const pool = useWrong ? pools.wrong : pools.correct;
        if (pool.length === 0) return;
        const entry = pick(random, pool);

        let x;
        for (let attempt = 0; attempt < 6; attempt++) {
            const candidate = random() * 80 + 5;
            if (!inFlight.some((w) => w.y < 18 && Math.abs(w.x - candidate) < 14)) {
                x = candidate;
                break;
            }
        }
        if (x === undefined) return;

        events.push({
            at,
            kind: "word",
            text: useWrong ? entry.buggy : entry,
            expected: useWrong ? entry.correct : entry,
            x: Math.round(x * 100) / 100,
            isCorrect: !useWrong,
            ...(useWrong ? { category: bugCategoryOf(entry, MISSPELLING_CATEGORY) } : {}),
        });
        inFlight.push({ x, y: 0, isLine: false, clearAt: Infinity });
        dropped += 1;
    };

    const steps = Math.floor(duration / STEP_SECONDS);
    for (let step = 1; step <= steps; step++) {
        const t = step * STEP_SECONDS;
        const at = Math.round(t * 100) / 100;
        const progress = Math.min(1, t / Math.max(1, duration));
        const difficultyMul = 1 + progress * DIFFICULTY_FALL_RAMP;
        const fallRate = BASE_FALL_RATE * speed * difficultyMul;

        inFlight = inFlight
            .map((w) => ({ ...w, y: w.y + (w.isLine ? fallRate * LINE_FALL_MUL : fallRate) * STEP_SECONDS }))
            .filter((w) => w.y <= 100 && t < w.clearAt);

        if ((t - lastSpawn) * 1000 > (SPAWN_INTERVAL_MS / speed) / difficultyMul) {
            trySpawn(at, progress);
            lastSpawn = t;
        }
    }
    return events;
};

export const scheduleKind = (event) => {
    if (event.kind === "sequence") return "sequence";
    if (event.kind === "line") return event.isCorrect ? "line" : "buggy-line";
    return event.isCorrect ? "keyword" : "misspelling";
};

const kindsOffered = (pools) => new Set([
    ...(pools.correct.length ? ["keyword"] : []),
    ...(pools.wrong.length ? ["misspelling"] : []),
    ...((pools.lines || []).length ? ["line"] : []),
    ...((pools.buggyLines || []).length ? ["buggy-line"] : []),
    ...((pools.sequenceBlocks || []).length ? ["sequence"] : []),
]);

export const MAX_SEED_TRIES = 100;

/**
 * The schedule every student gets: the first of the seeds
 * `falling-test-v1-1`, `-2`, … whose round contains every kind of item the
 * pools offer, so no test is missing, say, a buggy line by chance. Falls back
 * to the first seed if none of them does.
 */
export const buildFixedTestSchedule = (pools, { duration, speed = 1 }) => {
    const wanted = [...kindsOffered(pools)];
    let first = null;
    for (let n = 1; n <= MAX_SEED_TRIES; n++) {
        const schedule = buildTestSchedule(pools, { duration, speed, seed: `${FALLING_TEST_SEED}-${n}` });
        if (!first) first = schedule;
        const kinds = new Set(schedule.map(scheduleKind));
        if (wanted.every((k) => kinds.has(k))) return schedule;
    }
    return first;
};

// What the student sees, and when. Categories are left out: they describe the
// items rather than change them, so tagging a bug does not relabel the set.
export const fallingTestSetId = (schedule) =>
    testSetId("falling", schedule.map((e) => (e.kind === "sequence"
        ? [e.at, e.kind, e.lines.map((l) => l.text)]
        : [e.at, e.kind, e.text, e.x])));
