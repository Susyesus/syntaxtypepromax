// Which drills a Syntax Sniper round plays.
//
// Practice: 6 random drills from the practice bank, different every round.
// Pre-Test / Post-Test: the same fixed set for every student (5 drills from
// each of the four topics), in a new shuffled order each attempt.

import { TOPICS } from "../../../shared/assessment/topics";
import {
    byId, isTestMode, pickTestSet, shuffledWith, testSetId,
} from "../../../shared/assessment/testSets";

export const PRACTICE_SESSION_LENGTH = 6;
export const TEST_DRILLS_PER_TOPIC = 5;

export const sniperTestSet = (testBank) =>
    pickTestSet(testBank, { topics: TOPICS, perTopic: TEST_DRILLS_PER_TOPIC });

export const sniperTestSetId = (drills) =>
    testSetId("sniper", [...drills].sort(byId).map((d) => [d.id, d.code, d.answers]));

export const buildSniperSession = (mode, banks, random = Math.random) =>
    isTestMode(mode)
        ? shuffledWith(sniperTestSet(banks.test), random)
        : shuffledWith(banks.practice, random).slice(0, PRACTICE_SESSION_LENGTH);
