// The Translation Terminal Pre-Test / Post-Test: the same 16 prompts for
// everyone, and a fight that cannot end before the last one.

import { practiceBank, testBank, enemies } from "./translationPrompts";
import {
    translationTestSet, translationTestSetId, promptsPerEnemy, enemyIndexAt,
    promptsForEnemy, testHitDamage, TEST_DIFFICULTY_PLAN,
} from "./translationTestRun";
import { seededRandom, shuffledWith } from "../../../shared/assessment/testSets";
import { TOPICS } from "../../../shared/assessment/topics";

const ids = (prompts) => prompts.map((p) => p.id);

describe("the fixed set", () => {
    const set = translationTestSet(testBank);

    test("holds 16 prompts, 4 per topic", () => {
        expect(set).toHaveLength(16);
        TOPICS.forEach((topic) => {
            expect(set.filter((p) => p.topic === topic)).toHaveLength(4);
        });
    });

    test("each topic gets one easy, two medium and one hard prompt", () => {
        TOPICS.forEach((topic) => {
            const difficulties = set.filter((p) => p.topic === topic).map((p) => p.difficulty).sort();
            expect(difficulties).toEqual([...TEST_DIFFICULTY_PLAN].sort());
        });
    });

    test("is the same whatever order the bank arrives in", () => {
        const reordered = translationTestSet(shuffledWith(testBank, seededRandom("db order")));
        expect(ids(reordered)).toEqual(ids(set));
        expect(translationTestSetId(reordered)).toBe(translationTestSetId(set));
    });

    test("comes only from the test bank", () => {
        const practiceIds = new Set(ids(practiceBank));
        expect(set.some((p) => practiceIds.has(p.id))).toBe(false);
    });

    test("editing a prompt's solution changes the set label", () => {
        const edited = set.map((p, i) => (i === 0 ? { ...p, solution: `${p.solution} ` } : p));
        expect(translationTestSetId(edited)).not.toBe(translationTestSetId(set));
    });
});

describe("the fight around it", () => {
    test("16 prompts split 4 per enemy", () => {
        expect(promptsPerEnemy(16, enemies.length)).toBe(4);
        expect([0, 3, 4, 7, 8, 15].map((pos) => enemyIndexAt(pos, 4, enemies.length))).toEqual([0, 0, 1, 1, 2, 3]);
    });

    test("an enemy falls only when all of its prompts are answered correctly", () => {
        enemies.forEach((enemy) => {
            const dmg = testHitDamage(enemy, 4);
            expect(dmg * 4).toBeGreaterThanOrEqual(enemy.hp);
            expect(dmg * 3).toBeLessThan(enemy.hp);
        });
    });

    test("a short authored set still gives every prompt to an enemy that can fall", () => {
        // 10 prompts over 4 enemies: 3, 3, 3 and 1.
        const perEnemy = promptsPerEnemy(10, enemies.length);
        const counts = enemies.map((_, i) => promptsForEnemy(i, 10, perEnemy));
        expect(counts).toEqual([3, 3, 3, 1]);
        expect(counts.reduce((a, b) => a + b, 0)).toBe(10);
        enemies.forEach((enemy, i) => {
            expect(testHitDamage(enemy, counts[i]) * counts[i]).toBeGreaterThanOrEqual(enemy.hp);
        });
    });
});
