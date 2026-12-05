// The fight around the Translation Terminal Pre-Test / Post-Test: one that
// cannot end before the last prompt. The set itself is picked on the server
// (TestSetsTest, BuiltInBankTest).

import { enemies } from "./translationEnemies";
import { promptsPerEnemy, enemyIndexAt, promptsForEnemy, testHitDamage } from "./translationTestRun";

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
