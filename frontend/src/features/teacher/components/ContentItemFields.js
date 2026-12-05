// The Content Manager's fields for a Bug Smasher bug or a Translation prompt.
// They edit the draft's payload; see data/contentItems.js.

import React from "react";
import { MenuItem, Stack, TextField } from "@mui/material";
import { BUG_CATEGORY_LABELS } from "../../falling-code/data/bugCategories";
import { LIMITS } from "../data/classChallenges";
import { BUG_KINDS, DAMAGE, FORM, asLines, asText, bugKindOf } from "../data/contentItems";

const mono = { "& textarea, & input": { fontFamily: "monospace" } };

function Field({ errors, name, helperText, ...props }) {
    return (
        <TextField
            size="small"
            fullWidth
            error={!!errors[name]}
            helperText={errors[name] || helperText}
            {...props}
        />
    );
}

function BugFields({ draft, payload, errors, onPayload }) {
    return (
        <Stack spacing={2}>
            <Field
                label="Buggy line" name="buggy" errors={errors} sx={mono}
                value={asText(payload.buggy)}
                helperText="What falls down the screen, e.g. int x = 5"
                onChange={(e) => onPayload({ buggy: e.target.value })}
                inputProps={{ maxLength: LIMITS.LINE }}
            />
            <Field
                label="Fixed line" name="correct" errors={errors} sx={mono}
                value={asText(payload.correct)}
                helperText="What students must type to smash it, e.g. int x = 5;"
                onChange={(e) => onPayload({ correct: e.target.value })}
                inputProps={{ maxLength: LIMITS.LINE }}
            />
            <Field
                select label="Kind of bug" name="category" errors={errors}
                value={bugKindOf(draft, payload)}
                helperText="A bug that falls without being fixed counts as a miss of this kind in the study's results."
                onChange={(e) => onPayload({ category: e.target.value })}
            >
                {BUG_KINDS.map((kind) => (
                    <MenuItem key={kind} value={kind}>{BUG_CATEGORY_LABELS[kind]}</MenuItem>
                ))}
            </Field>
        </Stack>
    );
}

function PromptFields({ payload, errors, onPayload }) {
    const damage = payload.damage;
    return (
        <Stack spacing={2}>
            <Field
                label="Instruction in plain English" name="prompt" errors={errors} multiline minRows={2}
                value={asText(payload.prompt)}
                helperText="e.g. Decrease lives by one."
                onChange={(e) => onPayload({ prompt: e.target.value })}
                inputProps={{ maxLength: LIMITS.PROMPT }}
            />
            <Field
                label="Expected answer" name="solution" errors={errors} sx={mono}
                value={asText(payload.solution)}
                helperText="The C code that does it, e.g. lives--;"
                onChange={(e) => onPayload({ solution: e.target.value })}
                inputProps={{ maxLength: LIMITS.SOLUTION }}
            />
            <Field
                label="Also accept (optional)" name="acceptedVariants" errors={errors} sx={mono} multiline minRows={2}
                value={asLines(payload.acceptedVariants).join("\n")}
                helperText={`Other ways to write it that also count as right, one per line (up to ${LIMITS.MAX_VARIANTS}), e.g. --lives; and lives -= 1; for lives--;. Spacing never matters.`}
                onChange={(e) => onPayload({ acceptedVariants: e.target.value.split("\n") })}
            />
            <Field
                label="Damage" name="damage" errors={errors} type="number" sx={{ maxWidth: 400 }}
                value={damage === undefined ? "" : String(damage)}
                placeholder={String(DAMAGE.DEFAULT)}
                helperText={`How hard a right answer hits the enemy: ${DAMAGE.MIN} to ${DAMAGE.MAX}, ${DAMAGE.DEFAULT} if left empty.`}
                onChange={(e) => onPayload({ damage: e.target.value === "" ? undefined : Number(e.target.value) })}
                inputProps={{ min: DAMAGE.MIN, max: DAMAGE.MAX, step: 1 }}
            />
        </Stack>
    );
}

export default function ContentItemFields({ form, draft, payload, errors, onPayload }) {
    if (form === FORM.BUG) return <BugFields draft={draft} payload={payload} errors={errors} onPayload={onPayload} />;
    if (form === FORM.PROMPT) return <PromptFields payload={payload} errors={errors} onPayload={onPayload} />;
    return null;
}
