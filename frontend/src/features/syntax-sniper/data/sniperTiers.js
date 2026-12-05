// Syntax Sniper's Practice tiers (SRS T2.2).
//
// The practice bank is ranked easiest first, by difficulty, then by how many
// blanks a drill has, then by id, and cut into four equal tiers. With the
// built-in bank of 20 that is 5 drills a tier. A Practice round plays the
// student's tier plus one review drill from the nearest tier, the one below
// where there is one. Faculty can replace the bank, so the tiers are worked
// out from whatever bank is in use rather than written on the drills.
//
// The server decides the student's tier (backend SniperTiers.java); this file
// only picks the drills for it.

import { byId, shuffledWith } from "../../../shared/assessment/testSets";

export const FIRST_TIER = 1;
export const TOP_TIER = 4;

const REVIEW_DRILLS = 1;
const DIFFICULTY_RANK = { easy: 0, medium: 1, hard: 2 };

// A difficulty outside the three, from an authored drill, ranks as medium.
const difficultyRank = (d) => DIFFICULTY_RANK[d.difficulty] ?? DIFFICULTY_RANK.medium;

const easiestFirst = (a, b) =>
    difficultyRank(a) - difficultyRank(b) || a.answers.length - b.answers.length || byId(a, b);

// A whole tier from 1 to 4; anything else, such as a value from an older
// cache, reads as Tier 1.
export const validTier = (tier) =>
    Number.isInteger(tier) && tier >= FIRST_TIER && tier <= TOP_TIER ? tier : FIRST_TIER;

export const tierDrills = (bank, tier) => {
    const ranked = [...bank].sort(easiestFirst);
    const t = validTier(tier);
    return ranked.slice(Math.floor(((t - 1) * ranked.length) / TOP_TIER), Math.floor((t * ranked.length) / TOP_TIER));
};

// The other tiers, nearest first, the one below before the one above.
const nearestTiers = (tier) => {
    const out = [];
    for (let step = 1; step < TOP_TIER; step++) {
        if (tier - step >= FIRST_TIER) out.push(tier - step);
        if (tier + step <= TOP_TIER) out.push(tier + step);
    }
    return out;
};

// `length` drills: up to length - 1 from the tier, and the rest from the
// nearest tiers, in shuffled order.
export const practiceRound = (bank, tier, length, random = Math.random) => {
    const t = validTier(tier);
    const own = shuffledWith(tierDrills(bank, t), random).slice(0, length - REVIEW_DRILLS);
    const review = nearestTiers(t)
        .flatMap((other) => shuffledWith(tierDrills(bank, other), random))
        .slice(0, length - own.length);
    return shuffledWith([...own, ...review], random);
};
