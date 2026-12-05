import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    Box, Card, CardContent, Stack, Typography, Button, Chip, TextField,
    MenuItem, Alert, Snackbar, Divider, IconButton, Tooltip, LinearProgress,
} from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditIcon from "@mui/icons-material/Edit";
import AddIcon from "@mui/icons-material/Add";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import {
    listForAuthoring, createContent, updateContent, deactivateContent,
    importContent, toImportRows, CONTENT_GAME, CONTENT_BANK,
} from "../../../shared/api/gameContent";
import {
    practiceBank as sniperPractice, testBank as sniperTest,
} from "../../syntax-sniper/data/syntaxSniperDrills";
import { fetchBuiltInBanks } from "../../translation-terminal/data/translationApi";
import ContentItemFields from "../components/ContentItemFields";
import { FORM, checkDraft, formFor, payloadObject } from "../data/contentItems";
import {
    practiceBank as fallPractice, testBank as fallTest,
} from "../../falling-code/data/fallingBanks";

/**
 * Faculty content authoring (Objective 4.2).
 *
 * Drills, prompts and bug templates used to be static modules compiled into the
 * frontend bundle. Editing one meant a code change and a redeploy, so the
 * objective's "faculty CRUD, reflected in the UI" was not achievable at all.
 *
 * Bug Smasher's bugs and Translation Terminal's prompts have fields of their
 * own (data/contentItems.js): a picker for the kind of bug, and a box for other
 * accepted answers. The other shapes are edited as JSON, which is checked
 * before save, so a malformed edit is refused here rather than breaking a round
 * for a participant.
 */

const GAMES = [
    { value: CONTENT_GAME.SNIPER, label: "Syntax Sniper", types: ["DRILL"] },
    { value: CONTENT_GAME.TRANSLATION, label: "Translation Terminal", types: ["PROMPT"] },
    {
        value: CONTENT_GAME.FALLING, label: "Bug Smasher (Falling Code)",
        types: ["BUGGY_LINE", "WRONG_WORD", "WORD", "CODE_LINE", "SEQUENCE"],
    },
];

const EMPTY = {
    contentId: null,
    game: CONTENT_GAME.SNIPER,
    bank: CONTENT_BANK.PRACTICE,
    itemType: "DRILL",
    externalId: "",
    topic: "",
    difficulty: "medium",
    payload: "{}",
    active: true,
    position: null,
};

// A prompt with no variants imports without the field, so its JSON stays as an author would write it.
const withoutEmptyVariants = ({ acceptedVariants, ...prompt }) =>
    (acceptedVariants?.length ? { ...prompt, acceptedVariants } : prompt);

/**
 * Built-in banks, shaped for import. Mirrors what each game ships with, except
 * Translation Terminal's, whose answers are only on the server (SRS 3.4).
 */
async function builtInRows(game) {
    const G = CONTENT_GAME;
    const B = CONTENT_BANK;
    if (game === G.SNIPER) {
        return [
            ...toImportRows(game, B.PRACTICE, "DRILL", sniperPractice),
            ...toImportRows(game, B.TEST, "DRILL", sniperTest),
        ];
    }
    if (game === G.TRANSLATION) {
        const banks = await fetchBuiltInBanks();
        return [
            ...toImportRows(game, B.PRACTICE, "PROMPT", banks.practice, withoutEmptyVariants),
            ...toImportRows(game, B.TEST, "PROMPT", banks.test, withoutEmptyVariants),
        ];
    }
    // Falling Code's bank is an object of pools rather than a flat list, so each
    // pool imports under its own itemType. Plain-string pools are wrapped so
    // every payload is a JSON object.
    const pools = [
        ["WORD", "words", (w) => ({ id: null, value: w })],
        ["WRONG_WORD", "wrongWords", (x) => x],
        ["CODE_LINE", "codeLines", (l) => ({ id: null, value: l })],
        ["BUGGY_LINE", "buggyLines", (x) => x],
        ["SEQUENCE", "sequenceBlocks", (b) => ({ id: null, lines: b })],
    ];
    const out = [];
    for (const [type, key, shape] of pools) {
        out.push(...toImportRows(game, B.PRACTICE, type, (fallPractice[key] || []).map(shape)));
        out.push(...toImportRows(game, B.TEST, type, (fallTest[key] || []).map(shape)));
    }
    return out;
}

export default function ContentManager() {
    const [game, setGame] = useState(CONTENT_GAME.SNIPER);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(false);
    const [draft, setDraft] = useState(null);
    const [errors, setErrors] = useState({});
    const [toast, setToast] = useState(null);

    // Opening, switching or closing a draft drops the last save's errors.
    const openDraft = (next) => { setDraft(next); setErrors({}); };

    const gameMeta = useMemo(() => GAMES.find((g) => g.value === game), [game]);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            setRows(await listForAuthoring(game));
        } catch (e) {
            setToast({ severity: "error", text: e.message });
        } finally {
            setLoading(false);
        }
    }, [game]);

    useEffect(() => { refresh(); }, [refresh]);

    const startNew = () => openDraft({
        ...EMPTY,
        game,
        itemType: gameMeta.types[0],
    });

    const startEdit = (row) => openDraft({
        ...row,
        topic: row.topic ?? "",
        difficulty: row.difficulty ?? "",
        externalId: row.externalId ?? "",
    });

    const save = async () => {
        // Checked here so a malformed item is refused at authoring time
        // rather than silently breaking a participant's round later.
        const { dto, errors: found } = checkDraft(draft);
        if (found) {
            setErrors(found);
            setToast({ severity: "error", text: found.payload || "Check the highlighted fields." });
            return;
        }
        try {
            if (draft.contentId) await updateContent(draft.contentId, dto);
            else await createContent(dto);
            openDraft(null);
            setToast({ severity: "success", text: "Saved. Players pick it up on their next round." });
            refresh();
        } catch (e) {
            setToast({ severity: "error", text: e.message });
        }
    };

    const remove = async (row) => {
        try {
            await deactivateContent(row.contentId);
            setToast({ severity: "success", text: "Removed from play. The record is kept." });
            refresh();
        } catch (e) {
            setToast({ severity: "error", text: e.message });
        }
    };

    const runImport = async () => {
        try {
            const result = await importContent(await builtInRows(game), false);
            setToast({
                severity: "success",
                text: `Imported ${result.written} item(s). Existing items were left untouched.`,
            });
            refresh();
        } catch (e) {
            setToast({ severity: "error", text: e.message });
        }
    };

    const active = rows.filter((r) => r.active);
    const form = draft ? formFor(draft) : null;
    // An edited field loses its error from the last save.
    const clearErrors = (...fields) => setErrors((e) => {
        const left = { ...e };
        fields.forEach((f) => delete left[f]);
        return left;
    });
    // A field set to undefined leaves the payload: JSON.stringify drops it.
    const setPayload = (patch) => {
        setDraft((d) => ({ ...d, payload: JSON.stringify({ ...payloadObject(d.payload), ...patch }) }));
        clearErrors(...Object.keys(patch));
    };

    return (
        <Box sx={{ p: { xs: 2, md: 4 }, maxWidth: 1100, mx: "auto" }}>
            <Stack spacing={2}>
                <Typography variant="h5" sx={{ fontWeight: 800 }}>Game Content</Typography>
                <Typography sx={{ color: "text.secondary" }}>
                    Drills, prompts and bug templates the games load at the start of a round.
                    A game falls back to its built-in bank until a full bank exists here, so
                    partial edits never leave a student with an empty round.
                </Typography>

                <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
                    <TextField
                        select label="Game" value={game} size="small" sx={{ minWidth: 260 }}
                        onChange={(e) => { openDraft(null); setGame(e.target.value); }}
                    >
                        {GAMES.map((g) => <MenuItem key={g.value} value={g.value}>{g.label}</MenuItem>)}
                    </TextField>
                    <Button startIcon={<AddIcon />} variant="contained" onClick={startNew}>New item</Button>
                    <Tooltip title="Copy the built-in bank into the database. Existing items are not overwritten.">
                        <Button startIcon={<CloudUploadIcon />} variant="outlined" onClick={runImport}>
                            Import built-in content
                        </Button>
                    </Tooltip>
                    <Chip label={`${active.length} active / ${rows.length} total`} size="small" />
                </Stack>

                {loading && <LinearProgress />}

                {draft && (
                    <Card variant="outlined">
                        <CardContent>
                            <Stack spacing={2}>
                                <Typography sx={{ fontWeight: 700 }}>
                                    {draft.contentId ? `Edit ${draft.externalId || draft.contentId}` : "New item"}
                                </Typography>
                                <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                                    <TextField select label="Bank" size="small" sx={{ minWidth: 140 }}
                                        value={draft.bank}
                                        onChange={(e) => setDraft({ ...draft, bank: e.target.value })}>
                                        <MenuItem value={CONTENT_BANK.PRACTICE}>Practice</MenuItem>
                                        <MenuItem value={CONTENT_BANK.TEST}>Test</MenuItem>
                                    </TextField>
                                    <TextField select label="Type" size="small" sx={{ minWidth: 160 }}
                                        value={draft.itemType}
                                        onChange={(e) => setDraft({ ...draft, itemType: e.target.value })}>
                                        {gameMeta.types.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                                    </TextField>
                                    <TextField label="Reference id" size="small" value={draft.externalId}
                                        onChange={(e) => setDraft({ ...draft, externalId: e.target.value })} />
                                    {form !== FORM.BUG && (
                                        <TextField label="Topic" size="small" value={draft.topic}
                                            onChange={(e) => setDraft({ ...draft, topic: e.target.value })} />
                                    )}
                                    <TextField label="Difficulty" size="small" value={draft.difficulty}
                                        onChange={(e) => setDraft({ ...draft, difficulty: e.target.value })} />
                                </Stack>
                                {form === FORM.JSON ? (
                                    <TextField
                                        label="Content (JSON)" multiline minRows={6} value={draft.payload}
                                        onChange={(e) => { setDraft({ ...draft, payload: e.target.value }); clearErrors("payload"); }}
                                        InputProps={{ sx: { fontFamily: "monospace", fontSize: 13 } }}
                                        error={!!errors.payload}
                                        helperText={errors.payload
                                            || "The item's fields as JSON, in the shape Import built-in content writes them."}
                                    />
                                ) : (
                                    <ContentItemFields
                                        form={form} draft={draft} payload={payloadObject(draft.payload)}
                                        errors={errors} onPayload={setPayload}
                                    />
                                )}
                                <Stack direction="row" spacing={1}>
                                    <Button variant="contained" onClick={save}>Save</Button>
                                    <Button onClick={() => openDraft(null)}>Cancel</Button>
                                </Stack>
                            </Stack>
                        </CardContent>
                    </Card>
                )}

                <Card variant="outlined">
                    <CardContent>
                        {rows.length === 0 && !loading && (
                            <Alert severity="info">
                                Nothing authored yet — this game is using its built-in bank.
                                Use <strong>Import built-in content</strong> to bring it in and edit from there.
                            </Alert>
                        )}
                        <Stack divider={<Divider />}>
                            {rows.map((r) => (
                                <Stack key={r.contentId} direction="row" spacing={2} alignItems="center" sx={{ py: 1 }}>
                                    <Chip size="small" label={r.bank} />
                                    <Chip size="small" label={r.itemType} variant="outlined" />
                                    <Typography sx={{ minWidth: 90, fontFamily: "monospace", fontSize: 13 }}>
                                        {r.externalId || `#${r.contentId}`}
                                    </Typography>
                                    <Typography sx={{
                                        flexGrow: 1, fontFamily: "monospace", fontSize: 12,
                                        color: r.active ? "text.secondary" : "text.disabled",
                                        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                                    }}>
                                        {r.payload}
                                    </Typography>
                                    {!r.active && <Chip size="small" color="warning" label="removed" />}
                                    <IconButton size="small" aria-label={`Edit ${r.externalId || `#${r.contentId}`}`} onClick={() => startEdit(r)}>
                                        <EditIcon fontSize="small" />
                                    </IconButton>
                                    <IconButton size="small" aria-label={`Remove ${r.externalId || `#${r.contentId}`}`}
                                        onClick={() => remove(r)} disabled={!r.active}>
                                        <DeleteOutlineIcon fontSize="small" />
                                    </IconButton>
                                </Stack>
                            ))}
                        </Stack>
                    </CardContent>
                </Card>
            </Stack>

            <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast(null)}>
                <Alert severity={toast?.severity} onClose={() => setToast(null)}>{toast?.text}</Alert>
            </Snackbar>
        </Box>
    );
}
