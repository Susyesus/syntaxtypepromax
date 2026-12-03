import React, { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
    Box, Card, CardContent, Stack, Typography, Button, Chip, LinearProgress,
    Alert, useTheme, Snackbar,
} from "@mui/material";
import GpsFixedIcon from "@mui/icons-material/GpsFixed";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import { practiceBank, testBank } from "../data/syntaxSniperDrills";
import {
    buildSniperSession, sniperTestSetId, PRACTICE_SESSION_LENGTH,
} from "../data/sniperSession";
import { isTestMode } from "../../../shared/assessment/testSets";
import { sessionCounts, sessionSeconds } from "../../../shared/assessment/sessionCounts";
import { useGameBanks } from "../../../shared/api/useGameBanks";
import ModePickerCard from "../../../shared/assessment/ModePickerCard";
import {
    MODE, GAME, MODE_META, canStartMode, recordAttempt, getHighLow, getRemark, nextStepMessage,
} from "../../../shared/assessment/modes";
import { useScoreSubmission } from "../../../shared/hooks/useScoreSubmission";

/**
 * Syntax Sniper — fill-in-the-blank speedrun.
 *
 * Flow: mode picker → shuffled session of drills → results screen.
 * Mode determines (a) which drills are played (see sniperSession.js: Practice
 * draws 6 at random, Pre/Post-Test play the same fixed set for everyone),
 * (b) whether attempts are limited, and (c) the remarks tier shown at the end.
 */

const PER_DRILL_SECONDS = 25;

function buildSegments(drill) {
    const segs = [];
    const code = drill.code;
    let last = 0;
    let blankIdx = 0;
    for (let i = 0; i < code.length; i++) {
        if (code[i] === "_") {
            if (i > last) segs.push({ kind: "text", value: code.slice(last, i) });
            segs.push({ kind: "blank", expected: drill.answers[blankIdx], index: blankIdx });
            blankIdx++;
            last = i + 1;
        }
    }
    if (last < code.length) segs.push({ kind: "text", value: code.slice(last) });
    return segs;
}

// Names the punctuation token a missed drill was stuck on (Objective 2.3).
// The blank the player never filled is the error, so the expected character
// there classifies it — this is what turns per-drill rows into the punctuation
// error distribution the objective asks for ("semicolons are missed twice as
// often as commas"), rather than an undifferentiated count of failures.
const TOKEN_CATEGORY = {
    ";": "missing-semicolon",
    ",": "missing-comma",
    "{": "missing-brace",
    "}": "missing-brace",
    "(": "missing-parenthesis",
    ")": "missing-parenthesis",
};

const classifyMiss = (expectedChar) =>
    expectedChar == null ? null : (TOKEN_CATEGORY[expectedChar] ?? "missing-token");

export default function SyntaxSniper() {
    const theme = useTheme();
    const isDark = theme.palette.mode === "dark";
    const navigate = useNavigate();

    const { submitScore, submitSuccess, submitMessage, snackbarOpen, setSnackbarOpen } = useScoreSubmission();

    const [view, setView] = useState("mode"); // mode | playing | done
    const [mode, setMode] = useState(null);
    const [session, setSession] = useState([]);
    const [drillIdx, setDrillIdx] = useState(0);
    const [filled, setFilled] = useState([]);
    const [active, setActive] = useState(0);
    const [timeLeft, setTimeLeft] = useState(PER_DRILL_SECONDS);
    const [score, setScore] = useState(0);
    const [misses, setMisses] = useState(0);
    const [completedDrills, setCompletedDrills] = useState(0);
    const [shake, setShake] = useState(false);
    // The session's keystroke counts, set when it ends, for the results screen.
    const [finalCounts, setFinalCounts] = useState(null);

    const drill = session[drillIdx];
    const segments = useMemo(() => (drill ? buildSegments(drill) : []), [drill]);

    // Faculty-authored drills when the database holds a full bank, the built-in
    // bank otherwise (Objective 4.2). Returns the built-in bank synchronously on
    // first render, so a session started before the fetch resolves is still a
    // real one rather than an empty deck recorded as a score.
    const banks = useGameBanks("SNIPER", "DRILL", practiceBank, testBank, PRACTICE_SESSION_LENGTH);
    // Label of the fixed set a Pre/Post-Test round played; null in Practice.
    const testSetRef = useRef(null);

    const activeRef = useRef(active);
    const filledRef = useRef(filled);
    const viewRef = useRef(view);
    const drillIdxRef = useRef(drillIdx);
    const sessionRef = useRef(session);
    const timeLeftRef = useRef(timeLeft);
    useEffect(() => { activeRef.current = active; }, [active]);
    useEffect(() => { filledRef.current = filled; }, [filled]);
    useEffect(() => { viewRef.current = view; }, [view]);
    useEffect(() => { drillIdxRef.current = drillIdx; }, [drillIdx]);
    useEffect(() => { sessionRef.current = session; }, [session]);
    useEffect(() => { timeLeftRef.current = timeLeft; }, [timeLeft]);

    // These three are read inside finalise which is captured in a stale closure
    // (keyboard handler has [] deps). Without refs, finalise always sees the
    // initial values: mode=null (skips recordAttempt), score=0, etc.
    const modeRef = useRef(mode);
    const scoreRef = useRef(score);
    const completedDrillsRef = useRef(completedDrills);

    // Per-drill log for Objective 2.3. Kept in refs, not state, for the same
    // reason as the three above: advanceDrill and finalise are reached from the
    // keyboard handler's stale closure, and a state value read there would be
    // the initial one — which would silently log an empty session.
    const drillLogRef = useRef([]);
    const drillStartRef = useRef(0);
    const drillMissesRef = useRef(0);
    // Right and wrong keystrokes this session (SDD 3.1.7). Counted in the
    // handler itself: the last right key ends the session in the same event,
    // before a state update or a ref-syncing effect could catch up.
    const keysRef = useRef({ right: 0, wrong: 0 });
    useEffect(() => { modeRef.current = mode; }, [mode]);
    useEffect(() => { scoreRef.current = score; }, [score]);
    useEffect(() => { completedDrillsRef.current = completedDrills; }, [completedDrills]);

    const startSession = (m) => {
        const deck = buildSniperSession(m, banks);
        testSetRef.current = isTestMode(m) ? sniperTestSetId(deck) : null;
        return deck;
    };

    const onPickMode = (m) => {
        if (!canStartMode(GAME.SNIPER, m)) return;
        setMode(m);
        const deck = startSession(m);
        setSession(deck);
        setScore(0);
        setMisses(0);
        setCompletedDrills(0);
        drillLogRef.current = [];
        keysRef.current = { right: 0, wrong: 0 };
        startDrillIn(deck, 0);
    };

    const startDrillIn = (deck, idx) => {
        const d = deck[idx];
        if (!d) {
            finalise();
            return;
        }
        setDrillIdx(idx);
        setFilled(new Array(d.answers.length).fill(null));
        setActive(0);
        setTimeLeft(PER_DRILL_SECONDS);
        setView("playing");
        // Completion time is measured from the drill appearing, not from the
        // first keystroke, so time spent reading counts toward it.
        drillStartRef.current = Date.now();
        drillMissesRef.current = 0;
    };

    const restart = () => {
        // Replays start a new round, so they are held to the same limits as
        // the mode picker — Practice included, now that it has a cap.
        if (!mode || !canStartMode(GAME.SNIPER, mode)) return;
        const deck = startSession(mode);
        setSession(deck);
        setScore(0);
        setMisses(0);
        setCompletedDrills(0);
        drillLogRef.current = [];
        keysRef.current = { right: 0, wrong: 0 };
        startDrillIn(deck, 0);
    };

    const backToModePicker = () => {
        setView("mode");
        setMode(null);
        setSession([]);
    };

    // Timer
    useEffect(() => {
        if (view !== "playing") return;
        const t = setInterval(() => {
            setTimeLeft((prev) => {
                if (prev <= 0.1) {
                    clearInterval(t);
                    advanceDrill(false);
                    return 0;
                }
                return prev - 0.1;
            });
        }, 100);
        return () => clearInterval(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, drillIdx]);

    // Keyboard handler
    useEffect(() => {
        const handler = (e) => {
            if (viewRef.current !== "playing") return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.key.length !== 1) return;

            const d = sessionRef.current[drillIdxRef.current];
            if (!d) return;
            const idx = activeRef.current;
            const expected = d.answers[idx];
            if (expected == null) return;

            e.preventDefault();
            if (e.key === expected) {
                keysRef.current.right += 1;
                const next = [...filledRef.current];
                next[idx] = e.key;
                setFilled(next);
                setScore((s) => s + 10);
                if (idx + 1 >= d.answers.length) {
                    advanceDrill(true);
                } else {
                    setActive(idx + 1);
                }
            } else {
                keysRef.current.wrong += 1;
                setMisses((m) => m + 1);
                drillMissesRef.current += 1;
                setTimeLeft((t) => Math.max(0, t - 0.5));
                setShake(true);
                setTimeout(() => setShake(false), 180);
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const advanceDrill = (cleared) => {
        const tNow = timeLeftRef.current;
        let earned = 0;
        if (cleared) {
            setCompletedDrills((c) => c + 1);
            earned = 50 + Math.round(tNow * 5);
            setScore((s) => s + earned);
        }

        // Record this drill before moving on (Objective 2.3). A missed drill is
        // classified by the blank the player was still on when time ran out.
        const played = sessionRef.current[drillIdxRef.current];
        if (played) {
            drillLogRef.current.push({
                itemId: played.id ?? null,
                topic: played.topic ?? null,
                difficulty: played.difficulty ?? null,
                cleared,
                timeMs: Math.max(0, Date.now() - drillStartRef.current),
                misses: drillMissesRef.current,
                errorCategory: cleared ? null : classifyMiss(played.answers[activeRef.current]),
            });
        }

        const nextIdx = drillIdxRef.current + 1;
        if (nextIdx >= sessionRef.current.length) {
            finalise(earned);
        } else {
            startDrillIn(sessionRef.current, nextIdx);
        }
    };

    // Compute final score with any pending advance bonus that React hasn't
    // committed yet, then persist + transition to results.
    const finalise = (pendingBonus = 0) => {
        // Use refs so this works correctly even when called from a stale closure
        // (the keyboard handler captures advanceDrill/finalise at initial render).
        const totalScore = scoreRef.current + pendingBonus;
        const drillsCleared = completedDrillsRef.current + (pendingBonus > 0 ? 1 : 0);
        const totalBlanks = sessionRef.current.reduce((sum, d) => sum + d.answers.length, 0);
        const counts = sessionCounts(keysRef.current.right, keysRef.current.wrong);
        const percent = sessionRef.current.length === 0
            ? 0
            : Math.round((drillsCleared / sessionRef.current.length) * 100);

        if (modeRef.current) {
            recordAttempt(GAME.SNIPER, modeRef.current, {
                score: totalScore,
                percent,
                misses: counts.errorCount,
                drillsCleared,
                totalDrills: sessionRef.current.length,
                totalBlanks,
                hits: counts.correctCount,
            });
        }
        submitScore("SYNTAX_SAVER", {
            score: totalScore,
            accuracy: percent,
            wpm: 0,
            modeType: modeRef.current,        // PRE_TEST / PRACTICE / POST_TEST
            ...counts,                         // keystrokes: right, right + wrong, wrong
            timeSpent: sessionSeconds(drillLogRef.current.reduce((ms, d) => ms + d.timeMs, 0)),
            drills: drillLogRef.current,       // per-drill detail (Objective 2.3)
            testSet: testSetRef.current,       // fixed Pre/Post set; null in Practice
        });
        setFinalCounts(counts);
        setView("done");
    };

    // Keystroke accuracy. It used to be derived from the score, which also
    // holds the time bonuses, so it overstated the right keystrokes.
    const accuracy = !finalCounts || finalCounts.totalCount === 0
        ? 100
        : Math.round((finalCounts.correctCount / finalCounts.totalCount) * 100);

    const stats = mode ? getHighLow(GAME.SNIPER, mode) : { highest: null, lowest: null, count: 0 };
    const remarkPercent = session.length === 0 ? 0 : Math.round((completedDrills / session.length) * 100);
    const remark = getRemark(remarkPercent);

    return (
        <>
        <Box
            sx={{
                minHeight: "100vh", bgcolor: "background.default", py: 4, px: { xs: 2, md: 4 },
                position: "relative", overflow: "hidden",
                "&::before": {
                    content: '""', position: "absolute",
                    top: -120, left: -120, width: 360, height: 360, borderRadius: "50%",
                    background: "radial-gradient(circle, #C8456D 0%, transparent 70%)",
                    opacity: isDark ? 0.18 : 0.10, filter: "blur(28px)", pointerEvents: "none",
                },
                "&::after": {
                    content: '""', position: "absolute",
                    bottom: -150, right: -150, width: 420, height: 420, borderRadius: "50%",
                    background: "radial-gradient(circle, #FFC700 0%, transparent 70%)",
                    opacity: isDark ? 0.15 : 0.10, filter: "blur(32px)", pointerEvents: "none",
                },
            }}
        >
            <Box sx={{ maxWidth: 1000, mx: "auto", position: "relative", zIndex: 1 }}>
                <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1 }}>
                    <GpsFixedIcon color="primary" />
                    <Typography variant="h4" sx={{ fontFamily: "'Pixelify Sans', sans-serif" }}>
                        Syntax Sniper
                    </Typography>
                    {mode && (
                        <Chip
                            size="small"
                            label={MODE_META[mode].label}
                            sx={{
                                bgcolor: MODE_META[mode].color,
                                color: mode === MODE.POST_TEST ? "#000" : "#fff",
                                fontWeight: 700,
                            }}
                        />
                    )}
                </Stack>
                <Typography variant="body2" sx={{ mb: 3, color: "text.secondary" }}>
                    Each blank takes ONE key — semicolons, braces, parens, commas. Build punctuation muscle memory under time pressure.
                </Typography>

                {view === "mode" && (
                    <ModePickerCard
                        game={GAME.SNIPER}
                        onPick={onPickMode}
                        title="Syntax Sniper — pick a mode"
                        subtitle="Practice draws 6 drills from an open bank. Pre-Test and Post-Test give everyone the same 20 drills from a separate, sealed bank, in shuffled order."
                        ready={!banks.loading}
                    />
                )}

                {view === "playing" && drill && (
                    <Card sx={{
                        animation: shake ? "snipe-shake 180ms" : "none",
                        "@keyframes snipe-shake": {
                            "0%,100%": { transform: "translateX(0)" },
                            "25%":     { transform: "translateX(-6px)" },
                            "75%":     { transform: "translateX(6px)" },
                        },
                    }}>
                        <CardContent>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                                <Typography variant="overline" color="text.secondary">
                                    Drill {drillIdx + 1} / {session.length} — {drill.title}
                                    <Chip
                                        size="small"
                                        label={drill.difficulty}
                                        sx={{ ml: 1, textTransform: "capitalize" }}
                                        color={
                                            drill.difficulty === "easy" ? "success"
                                                : drill.difficulty === "medium" ? "warning"
                                                    : "error"
                                        }
                                        variant="outlined"
                                    />
                                </Typography>
                                <Stack direction="row" spacing={2}>
                                    <Chip size="small" label={`Score ${score}`} color="primary" />
                                    <Chip size="small" label={`Misses ${misses}`} color={misses > 0 ? "error" : "default"} variant="outlined" />
                                    <Chip size="small" label={`Time ${timeLeft.toFixed(1)}s`} color="warning" />
                                </Stack>
                            </Stack>

                            <LinearProgress
                                variant="determinate"
                                value={(timeLeft / PER_DRILL_SECONDS) * 100}
                                color={timeLeft < 5 ? "error" : "primary"}
                                sx={{ mb: 2, height: 6, borderRadius: 3 }}
                            />

                            <Box
                                component="pre"
                                sx={{
                                    fontFamily: "'JetBrains Mono', monospace",
                                    fontSize: 16, lineHeight: 1.7, m: 0, p: 2,
                                    bgcolor: isDark ? "#0F0F1E" : "#fff8f0",
                                    border: "1px solid", borderColor: "divider", borderRadius: 1,
                                    whiteSpace: "pre-wrap", overflow: "auto",
                                }}
                            >
                                {segments.map((seg, i) => {
                                    if (seg.kind === "text") return <span key={i}>{seg.value}</span>;
                                    const isActive = seg.index === active;
                                    const isFilled = filled[seg.index] != null;
                                    return (
                                        <Box
                                            key={i}
                                            component="span"
                                            sx={{
                                                display: "inline-block", minWidth: "1ch", px: "2px",
                                                borderBottom: isActive ? "3px solid #C8456D" : "2px solid rgba(127,127,127,0.4)",
                                                bgcolor: isFilled
                                                    ? "rgba(62,207,106,0.18)"
                                                    : isActive ? "rgba(200,69,109,0.18)" : "transparent",
                                                color: isFilled ? "#3ecf6a" : isActive ? "#C8456D" : "inherit",
                                                fontWeight: 700,
                                                animation: isActive ? "snipe-blink 900ms infinite" : "none",
                                                "@keyframes snipe-blink": {
                                                    "0%, 100%": { opacity: 1 },
                                                    "50%":      { opacity: 0.55 },
                                                },
                                            }}
                                        >
                                            {filled[seg.index] ?? "_"}
                                        </Box>
                                    );
                                })}
                            </Box>

                            <Typography variant="caption" sx={{ mt: 2, display: "block", color: "text.secondary" }}>
                                Tip: just press the key. Wrong keys cost 0.5 seconds.
                            </Typography>
                        </CardContent>
                    </Card>
                )}

                {view === "done" && (
                    <Card>
                        <CardContent sx={{ textAlign: "center", py: 6 }}>
                            <Typography variant="h4" sx={{ fontFamily: "'Pixelify Sans', sans-serif", mb: 1 }}>
                                Session complete
                            </Typography>
                            <Alert
                                severity={remark.tone}
                                icon={false}
                                sx={{
                                    mb: 3,
                                    mx: "auto",
                                    maxWidth: 480,
                                    justifyContent: "center",
                                    "& .MuiAlert-message": { fontWeight: 700, fontSize: "1.05rem" },
                                }}
                            >
                                {remark.text}
                            </Alert>

                            <Stack direction="row" spacing={3} justifyContent="center" sx={{ mb: 3, flexWrap: "wrap" }}>
                                <Stat label="Score" value={score} />
                                <Stat label="Drills cleared" value={`${completedDrills} / ${session.length}`} />
                                <Stat label="Misses" value={misses} />
                                <Stat label="Accuracy" value={`${accuracy}%`} />
                            </Stack>

                            {mode && stats.count > 1 && (
                                <Stack direction="row" spacing={2} justifyContent="center" sx={{ mb: 3 }}>
                                    <Chip
                                        icon={<EmojiEventsIcon sx={{ color: "#FFC700 !important" }} />}
                                        label={`Highest ${stats.highest}`}
                                        variant="outlined"
                                        color="primary"
                                    />
                                    <Chip label={`Lowest ${stats.lowest}`} variant="outlined" />
                                    <Chip label={`Attempt ${stats.count}`} variant="outlined" />
                                </Stack>
                            )}

                            <Stack direction="row" spacing={2} justifyContent="center" sx={{ flexWrap: "wrap" }}>
                                <Button
                                    startIcon={<RestartAltIcon />}
                                    variant="contained"
                                    color="primary"
                                    onClick={restart}
                                    disabled={!canStartMode(GAME.SNIPER, mode)}
                                >
                                    Play again
                                </Button>
                                <Button variant="outlined" onClick={backToModePicker}>
                                    Back to mode picker
                                </Button>
                                <Button
                                    startIcon={<TrendingUpIcon />}
                                    variant="outlined"
                                    color="success"
                                    onClick={() => navigate("/my-stats")}
                                >
                                    View My Stats
                                </Button>
                            </Stack>
                            {nextStepMessage(GAME.SNIPER, mode) && (
                                <Typography variant="caption" sx={{ mt: 2, display: "block", color: "text.secondary" }}>
                                    {nextStepMessage(GAME.SNIPER, mode)}
                                </Typography>
                            )}
                        </CardContent>
                    </Card>
                )}
            </Box>
        </Box>

        <Snackbar
            open={snackbarOpen}
            autoHideDuration={5000}
            onClose={() => setSnackbarOpen(false)}
            anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        >
            <Alert onClose={() => setSnackbarOpen(false)} severity={submitSuccess ? "success" : "error"} sx={{ width: "100%" }}>
                {submitMessage}
            </Alert>
        </Snackbar>
        </>
    );
}

function Stat({ label, value }) {
    return (
        <Box>
            <Typography variant="overline" color="text.secondary">{label}</Typography>
            <Typography variant="h5">{value}</Typography>
        </Box>
    );
}
