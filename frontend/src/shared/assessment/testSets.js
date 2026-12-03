// Fixed Pre-Test / Post-Test question sets (SRS v3.0).
//
// Every student gets the same items in the Pre-Test and again in the
// Post-Test, so a change in score is a change in the student and not in the
// questions. Each score also records a label for the set it used, which keeps
// cohorts that played different sets apart in the exports.
//
// Nothing here may depend on Math.random or on the order a bank arrives in:
// the same bank has to produce the same set in every browser.

export const isTestMode = (mode) => mode === "PRE_TEST" || mode === "POST_TEST";

// FNV-1a, 32-bit. A short, stable label for a set's content, not a security
// measure: editing any item produces a new label, so two versions of a set
// can never be mistaken for one another in the data.
export const fingerprint = (text) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
};

// Lowercase letters, digits and hyphens, starting with a letter. The backend
// accepts only this shape.
export const testSetId = (game, items) => `${game}-${fingerprint(JSON.stringify(items))}`;

// mulberry32, seeded from a string: the same seed gives the same sequence in
// every browser.
export const seededRandom = (seed) => {
    let state = parseInt(fingerprint(String(seed)), 16);
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};

// Fisher-Yates; returns a shuffled copy.
export const shuffledWith = (items, random = Math.random) => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
};

export const byId = (a, b) =>
    String(a.id).localeCompare(String(b.id), undefined, { numeric: true });

/**
 * Picks `perTopic` items from each of `topics`, following `plan` (a list of
 * difficulties) where the bank allows and topping up from the topic's other
 * items where it does not. A bank that is short on a topic is topped up from
 * the remaining items, up to `size`.
 *
 * Items are taken in id order, so the result depends only on the bank's
 * content, never on its order or on chance.
 */
export const pickTestSet = (bank, { topics, perTopic, plan = [], size = topics.length * perTopic }) => {
    const sorted = [...bank].sort(byId);
    const picked = [];
    const used = new Set();
    const take = (item) => {
        picked.push(item);
        used.add(item);
    };

    for (const topic of topics) {
        const pool = sorted.filter((item) => item.topic === topic);
        let count = 0;
        for (const difficulty of plan) {
            if (count >= perTopic) break;
            const item = pool.find((i) => !used.has(i) && i.difficulty === difficulty);
            if (item) {
                take(item);
                count++;
            }
        }
        for (const item of pool) {
            if (count >= perTopic) break;
            if (!used.has(item)) {
                take(item);
                count++;
            }
        }
    }

    const target = Math.min(size, sorted.length);
    for (const item of sorted) {
        if (picked.length >= target) break;
        if (!used.has(item)) take(item);
    }
    return picked;
};
