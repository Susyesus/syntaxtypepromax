import React, { useEffect, useState } from "react";
import {
    Box, Card, CardContent, Stack, Typography, Button, Chip, Tooltip, Divider,
} from "@mui/material";
import LockIcon from "@mui/icons-material/Lock";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import {
    MODE, MODE_META, LOCK, attemptsRemaining, getAttempts, getHighLow, getLockReason,
    getPracticeProgress, resetMode, syncAttemptsFromServer,
} from "./modes";
import { getAuthToken } from "../auth/AuthUtils";
import { getUserRole } from "../auth/JwtUtils";
import { scoreOutbox } from "../api/scoreOutbox";

// What a locked card tells the student: the chip says what to do, the button
// says what is missing.
const lockText = (reason, practice) => {
    const left = practice.required - practice.done;
    switch (reason) {
        case LOCK.NEED_PRE_TEST:
            return { chip: "Take the Pre-Test first", button: "Pre-Test required" };
        case LOCK.NEED_PRACTICE:
            return {
                chip: `Finish ${left} more practice round${left === 1 ? "" : "s"} first`,
                button: "Practice required",
            };
        case LOCK.PRACTICE_DONE_TAKE_POST:
            return {
                chip: `All ${practice.required} rounds done — take the Post-Test`,
                button: "Post-Test next",
            };
        default:
            return { chip: "Locked", button: "Locked" };
    }
};

// Only staff can clear a student's Pre/Post attempts. Students who burned
// through their tries have to ask a teacher to reset them — there is no
// self-serve reset path.
const canResetAttempts = () => {
    try {
        const token = getAuthToken();
        if (!token) return false;
        const role = getUserRole(token);
        return role === "TEACHER" || role === "ADMIN";
    } catch {
        return false;
    }
};

// Reusable Pre-Test / Practice / Post-Test picker. `game` is a stable string
// key (see GAME constants in modes.js). `onPick(mode)` fires once the student
// commits to a mode that still has attempts left. `ready` is false while the
// game is still loading its question banks: a test started before they arrive
// could be built from different items than everyone else's.
export default function ModePickerCard({ game, onPick, title = "Choose your mode", subtitle, ready = true }) {
    const showReset = canResetAttempts();

    // Attempt counts are read synchronously while rendering, so the server
    // reconcile has to finish before the Start buttons mean anything. Every
    // game routes its Pre/Post-Test through this picker, so doing it here
    // covers all three. Until it resolves the buttons stay disabled: showing
    // them against a stale device-local count is the bug being fixed, and a
    // student who clicks fast would otherwise slip straight past the limit.
    const [attemptsSynced, setAttemptsSynced] = useState(false);
    useEffect(() => {
        let cancelled = false;
        // Send any score this device is still holding. Not awaited: the local
        // counts already include those attempts, and the sync only raises counts.
        scoreOutbox.flush().catch(() => {});
        syncAttemptsFromServer().finally(() => {
            if (!cancelled) setAttemptsSynced(true);
        });
        return () => { cancelled = true; };
    }, []);

    return (
        <Card>
            <CardContent>
                <Typography variant="h6" sx={{ mb: 0.5 }}>{title}</Typography>
                {subtitle && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        {subtitle}
                    </Typography>
                )}
                <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ mt: 2 }}>
                    {Object.values(MODE).map((m) => {
                        const meta = MODE_META[m];
                        const remaining = attemptsRemaining(game, m);
                        const attempts = getAttempts(game, m);
                        const stats = getHighLow(game, m);
                        const lockReason = getLockReason(game, m);
                        const locked = lockReason !== null;
                        const blocked = locked || remaining === 0;
                        const practice = getPracticeProgress(game);
                        const lock = locked ? lockText(lockReason, practice) : null;
                        const limitText = locked
                            ? lock.chip
                            : m === MODE.PRACTICE
                                ? practice.unlimited
                                    ? "Unlimited practice"
                                    : `${practice.done} / ${practice.required} practice rounds done`
                                : meta.attemptLimit === Infinity
                                    ? "Unlimited attempts"
                                    : `${remaining} / ${meta.attemptLimit} attempts left`;
                        return (
                            <Card
                                key={m}
                                variant="outlined"
                                sx={{
                                    flex: 1,
                                    borderColor: meta.color,
                                    borderWidth: 2,
                                    opacity: blocked ? 0.55 : 1,
                                    transition: "transform 120ms, box-shadow 120ms",
                                    "&:hover": blocked ? {} : {
                                        transform: "translateY(-3px)",
                                        boxShadow: `0 8px 24px ${meta.color}33`,
                                    },
                                }}
                            >
                                <CardContent>
                                    {meta.iconSrc ? (
                                        <Box
                                            component="img"
                                            src={meta.iconSrc}
                                            alt={`${meta.label} icon`}
                                            sx={{
                                                display: "block",
                                                mx: "auto",
                                                width: 64,
                                                height: 64,
                                                imageRendering: "pixelated",
                                                objectFit: "contain",
                                            }}
                                        />
                                    ) : (
                                        <Typography sx={{ fontSize: 38, textAlign: "center", lineHeight: 1 }}>
                                            {meta.icon}
                                        </Typography>
                                    )}
                                    <Typography
                                        variant="h6"
                                        sx={{ color: meta.color, textAlign: "center", fontWeight: 700, mt: 1 }}
                                    >
                                        {meta.label}
                                    </Typography>
                                    <Typography
                                        variant="body2"
                                        color="text.secondary"
                                        sx={{ textAlign: "center", minHeight: 60, mt: 1 }}
                                    >
                                        {meta.description}
                                    </Typography>

                                    <Divider sx={{ my: 1.5 }} />

                                    <Stack spacing={0.75} sx={{ minHeight: 56 }}>
                                        <Chip
                                            size="small"
                                            label={limitText}
                                            icon={blocked ? <LockIcon sx={{ fontSize: 14 }} /> : undefined}
                                            color={
                                                blocked
                                                    ? "default"
                                                    : meta.attemptLimit === Infinity
                                                        ? "success"
                                                        : "warning"
                                            }
                                            variant="outlined"
                                        />
                                        {stats.count > 0 && (
                                            <Stack direction="row" spacing={0.75}>
                                                <Chip
                                                    size="small"
                                                    label={`Best ${stats.highest}`}
                                                    icon={<EmojiEventsIcon sx={{ fontSize: 14, color: "#FFC700 !important" }} />}
                                                    color="primary"
                                                    variant="outlined"
                                                />
                                                <Chip
                                                    size="small"
                                                    label={`Low ${stats.lowest}`}
                                                    variant="outlined"
                                                />
                                            </Stack>
                                        )}
                                    </Stack>

                                    <Button
                                        fullWidth
                                        variant="contained"
                                        disabled={blocked || !attemptsSynced || !ready}
                                        onClick={() => onPick(m)}
                                        sx={{
                                            mt: 1.5,
                                            bgcolor: meta.color,
                                            color: meta.key === MODE.POST_TEST ? "#000" : "#fff",
                                            "&:hover": { bgcolor: meta.color, opacity: 0.9 },
                                        }}
                                    >
                                        {!attemptsSynced
                                            ? "Checking attempts…"
                                            : locked ? lock.button
                                                : blocked ? "Limit reached"
                                                    : !ready ? "Loading questions…" : "Start"}
                                    </Button>

                                    {showReset && attempts > 0 && meta.attemptLimit !== Infinity && (
                                        <Tooltip title="Teacher override — gives the student a fresh set of attempts in this mode. Their submitted scores stay on record. Applies on this device only, so run it on the machine the student will use.">
                                            <Button
                                                size="small"
                                                fullWidth
                                                startIcon={<RestartAltIcon sx={{ fontSize: 14 }} />}
                                                sx={{
                                                    mt: 0.75,
                                                    fontSize: 11,
                                                    color: "text.secondary",
                                                    border: "1px dashed",
                                                    borderColor: "divider",
                                                }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    const ok = window.confirm(
                                                        `Give the student signed in on this device a fresh set of ${meta.label} attempts? Their already-submitted scores stay on record; only the attempt allowance is reset, and only on this device.`
                                                    );
                                                    if (!ok) return;
                                                    resetMode(game, m);
                                                    window.location.reload();
                                                }}
                                            >
                                                Reset attempts (teacher)
                                            </Button>
                                        </Tooltip>
                                    )}
                                </CardContent>
                            </Card>
                        );
                    })}
                </Stack>

                <Box sx={{ mt: 2, p: 1.5, bgcolor: "action.hover", borderRadius: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                        <strong>How this works:</strong> Take the <em>Pre-Test</em> first to set a
                        baseline — that unlocks <em>Practice</em>. Finish{" "}
                        {getPracticeProgress(game).required} Practice rounds to unlock the{" "}
                        <em>Post-Test (Final)</em>. Each test is one attempt only. After the
                        Post-Test, Practice is unlimited. Practice and Test use different question
                        banks — you won't see the same items twice.
                    </Typography>
                </Box>
            </CardContent>
        </Card>
    );
}
