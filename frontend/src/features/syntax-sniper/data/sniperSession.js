// Which drills a Syntax Sniper round plays.
//
// Practice: 6 drills at the student's tier, 5 from the tier and 1 review
// drill from the nearest tier, drawn afresh every round (sniperTiers.js).
// Pre-Test / Post-Test: the same fixed set for every student (5 drills from
// each of the four topics), in a new shuffled order each attempt.

import { TOPICS } from "../../../shared/assessment/topics";
import {
    byId, isTestMode, pickTestSet, shuffledWith, testSetId,
} from "../../../shared/assessment/testSets";
import { FIRST_TIER, practiceRound } from "./sniperTiers";

export const PRACTICE_SESSION_LENGTH = 6;
export const TEST_DRILLS_PER_TOPIC = 5;

export const sniperTestSet = (testBank) =>
    pickTestSet(testBank, { topics: TOPICS, perTopic: TEST_DRILLS_PER_TOPIC });

export const sniperTestSetId = (drills) =>
    testSetId("sniper", [...drills].sort(byId).map((d) => [d.id, d.code, d.answers]));

export const buildSniperSession = (mode, banks, { tier = FIRST_TIER, random = Math.random } = {}) =>
    isTestMode(mode)
        ? shuffledWith(sniperTestSet(banks.test), random)
        : practiceRound(banks.practice, tier, PRACTICE_SESSION_LENGTH, random);
