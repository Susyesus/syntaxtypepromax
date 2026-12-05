// Content Manager items that get fields of their own instead of the JSON box
// (SDD 3.1.5): Bug Smasher's bugs, with a picker for the kind of bug, and
// Translation Terminal's prompts, with their other accepted answers. Every
// other item type is still edited as JSON.
//
// The draft's payload stays a JSON string, the form the server stores, and the
// fields read and write it. Keys the fields don't show are kept as they are.

import {
    BUG_CATEGORIES, MISSPELLING_CATEGORY, OTHER_BUG, bugCategoryOf,
} from "../../falling-code/data/bugCategories";
import { cleanVariants, itemErrors } from "./classChallenges";

export const FORM = Object.freeze({ BUG: "BUG", PROMPT: "PROMPT", JSON: "JSON" });

export const BUG_KINDS = Object.freeze([...BUG_CATEGORIES, OTHER_BUG]);

// A prompt's damage to the enemy on a right answer. The built-in prompts use
// 10 to 25, and the game uses 10 when there is none.
export const DAMAGE = Object.freeze({ MIN: 1, MAX: 100, DEFAULT: 10 });

const BUG_TYPES = ["BUGGY_LINE", "WRONG_WORD"];

/** The payload as an object, or null when it isn't a JSON object. */
export function payloadObject(json) {
    try {
        const value = JSON.parse(json);
        return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
    } catch {
        return null;
    }
}

/** Which editor a draft gets. A payload that isn't a JSON object stays in the JSON box to be fixed. */
export function formFor(draft) {
    if (!payloadObject(draft.payload)) return FORM.JSON;
    if (draft.game === "FALLING" && BUG_TYPES.includes(draft.itemType)) return FORM.BUG;
    if (draft.game === "TRANSLATION" && draft.itemType === "PROMPT") return FORM.PROMPT;
    return FORM.JSON;
}

/**
 * The kind of bug a miss counts under, as the game works it out: the item's
 * own tag, else its topic (how older items carried it), else its pool's.
 */
export const bugKindOf = (draft, payload) => bugCategoryOf(
    { category: payload.category, topic: draft.topic || undefined },
    draft.itemType === "WRONG_WORD" ? MISSPELLING_CATEGORY : OTHER_BUG,
);

export const asText = (value) => (typeof value === "string" ? value : "");
export const asLines = (value) => (Array.isArray(value) ? value.map(asText) : []);

const rowFields = (draft) => ({ ...draft, topic: draft.topic || null, difficulty: draft.difficulty || null });

function checkBug(draft, payload) {
    const buggy = asText(payload.buggy);
    const correct = asText(payload.correct);
    const errors = itemErrors("FALLING", { buggy, correct });
    if (Object.keys(errors).length) return { errors };
    // The kind goes in the payload, as the built-in bugs carry it, so the
    // topic no longer stands in for it.
    const saved = { ...payload, buggy: buggy.trim(), correct: correct.trim(), category: bugKindOf(draft, payload) };
    return { dto: { ...rowFields(draft), topic: null, payload: JSON.stringify(saved) } };
}

function checkPrompt(draft, payload) {
    const prompt = asText(payload.prompt);
    const solution = asText(payload.solution);
    const variants = asLines(payload.acceptedVariants);
    const errors = itemErrors("TRANSLATION", { prompt, solution, acceptedVariants: variants });
    const { damage } = payload;
    if (damage !== undefined && !(Number.isInteger(damage) && damage >= DAMAGE.MIN && damage <= DAMAGE.MAX)) {
        errors.damage = `A whole number from ${DAMAGE.MIN} to ${DAMAGE.MAX}.`;
    }
    if (Object.keys(errors).length) return { errors };

    const { acceptedVariants, ...rest } = payload;
    const kept = cleanVariants(variants, solution);
    const saved = {
        ...rest,
        prompt: prompt.trim(),
        solution: solution.trim(),
        ...(kept.length ? { acceptedVariants: kept } : {}),
    };
    return { dto: { ...rowFields(draft), payload: JSON.stringify(saved) } };
}

/**
 * Checks a draft before it is saved. Returns `{ dto }`, what to send, or
 * `{ errors }`, a message per field.
 */
export function checkDraft(draft) {
    const form = formFor(draft);
    if (form === FORM.BUG) return checkBug(draft, payloadObject(draft.payload));
    if (form === FORM.PROMPT) return checkPrompt(draft, payloadObject(draft.payload));
    try {
        JSON.parse(draft.payload);
    } catch {
        return { errors: { payload: "Payload is not valid JSON." } };
    }
    return { dto: rowFields(draft) };
}
