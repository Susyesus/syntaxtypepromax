// The fight around Translation Terminal's Pre-Test / Post-Test.
//
// The server picks the fixed set of prompts (4 per topic: easy, medium, medium,
// hard) and labels it; the game shows them in a new shuffled order each
// attempt. The prompts are split evenly across the enemies, and each correct
// answer takes an equal share of the current enemy's HP, so an enemy falls only
// when all of its prompts are answered correctly. Neither a defeated enemy nor a
// student out of HP ends the run early: everyone sees every prompt.

export const promptsPerEnemy = (promptCount, enemyCount) =>
    Math.max(1, Math.ceil(promptCount / Math.max(1, enemyCount)));

export const enemyIndexAt = (position, perEnemy, enemyCount) =>
    Math.min(enemyCount - 1, Math.floor(position / perEnemy));

// How many prompts the enemy at `enemyIndex` faces. The last enemy can get
// fewer when the set does not divide evenly.
export const promptsForEnemy = (enemyIndex, promptCount, perEnemy) =>
    Math.max(0, Math.min(perEnemy, promptCount - enemyIndex * perEnemy));

// Damage per correct answer: an equal share of the enemy's HP, rounded up so
// that answering every one of its prompts correctly always defeats it.
export const testHitDamage = (enemy, promptsAgainstIt) =>
    Math.ceil(enemy.hp / Math.max(1, promptsAgainstIt));
