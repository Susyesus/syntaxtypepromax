import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
    Box, Card, CardContent, Stack, Typography, Button, Chip, LinearProgress,
    Alert, useTheme, IconButton, Tooltip, Snackbar,
} from "@mui/material";
import TerminalIcon from "@mui/icons-material/Terminal";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import FlashOnIcon from "@mui/icons-material/FlashOn";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import { enemies } from "../data/translationEnemies";
import { promptsPerEnemy, enemyIndexAt, promptsForEnemy, testHitDamage } from "../data/translationTestRun";
import { translationApi } from "../data/translationApi";
import AnswerFeedback from "../components/AnswerFeedback";
import { shuffledWith } from "../../../shared/assessment/testSets";
import { sessionCounts, sessionSeconds } from "../../../shared/assessment/sessionCounts";
import ModePickerCard from "../../../shared/assessment/ModePickerCard";
import { useScoreSubmission } from "../../../shared/hooks/useScoreSubmission";
import {
    MODE, GAME, MODE_META, canStartMode, recordAttempt, getHighLow, getRemark, nextStepMessage,
} from "../../../shared/assessment/modes";

/**
 * Translation Terminal — English→C combat, checked on the server (SRS T3.1).
 *
 * Picking a mode starts a round on the server, which hands over the prompts
 * without their answers. Each prompt is shown through the server, which times
 * the answer, and each answer is sent there to be checked; the game only learns
 * right or wrong, and in Practice what to fix.
 *
 * Practice: mode picker → enemy picker → combat → victory/defeat results, with
 * random prompts until the enemy or the student runs out of HP. A wrong answer
 * stops the fight to show the first wrong token and a hint.
 * Pre-Test / Post-Test: mode picker → the server's fixed set, in a shuffled
 * order (see translationTestRun.js) → "Test complete". The run always lasts
 * every prompt; running out of HP does not end it, and there is no feedback.
 */

const ROUND_SECONDS = 20;
const TUTORIAL_SEEN_KEY = "tt:tutorial_seen";
const TUTORIAL_TOTAL = 4;

function pickPromptForEnemy(bank, enemy, alreadyUsed) {
    const pool = bank.filter((p) => !alreadyUsed.includes(p.id));
    if (pool.length === 0) {
        return bank[Math.floor(Math.random() * bank.length)];
    }
    const easier = enemy.hp < 50;
    const filtered = pool.filter((p) => (easier ? p.difficulty !== "hard" : true));
    const final = filtered.length ? filtered : pool;
    return final[Math.floor(Math.random() * final.length)];
}

/** A call to the server that failed: why, and Try again when sending it again is safe. */
function RoundProblem({ problem, onBack }) {
    return (
        <Alert
            severity="error"
            sx={{ mt: 2 }}
            action={
                <Stack direction="row" spacing={1}>
                    {problem.retry && <Button color="inherit" size="small" onClick={problem.retry}>Try again</Button>}
                    <Button color="inherit" size="small" onClick={onBack}>Back to mode picker</Button>
                </Stack>
            }
        >
            {problem.message}
        </Alert>
    );
}

export default function TranslationTerminal() {
    const theme = useTheme();
    const isDark = theme.palette.mode === "dark";

    // mode | tutorial | starting | picker | combat | victory | defeat | complete
    const [view, setView] = useState("mode");
    const [tutorialStep, setTutorialStep] = useState(0);
    const [mode, setMode] = useState(null);
    const [enemyIdx, setEnemyIdx] = useState(0);
    const [enemyHp, setEnemyHp] = useState(0);
    const [playerHp, setPlayerHp] = useState(100);
    const [playerMaxHp] = useState(100);
    const [prompt, setPrompt] = useState(null);
    const [answer, setAnswer] = useState("");
    const [time, setTime] = useState(ROUND_SECONDS);
    const [usedIds, setUsedIds] = useState([]);
    const [flash, setFlash] = useState(null);
    const [combo, setCombo] = useState(0);
    const [promptsAnswered, setPromptsAnswered] = useState(0);
    const [promptsCorrect, setPromptsCorrect] = useState(0);
    const [recorded, setRecorded] = useState(false);
    const [pasteBlocked, setPasteBlocked] = useState(false);
    // Pre/Post-Test only: { prompts, perEnemy, setId }, and how far through the
    // run the student is.
    const [testRun, setTestRun] = useState(null);
    const [testPos, setTestPos] = useState(0);
    const [enemiesDefeated, setEnemiesDefeated] = useState(0);
    const testRunRef = useRef(null);
    const testPosRef = useRef(0);

    // The server's round, and the position the next prompt is shown at.
    const roundRef = useRef(null);
    const positionRef = useRef(0);
    // Within combat: showing (waiting for the server to note the prompt) →
    // answering → checking → feedback (Practice, after a wrong answer).
    const [phase, setPhase] = useState("showing");
    const phaseRef = useRef("showing");
    const moveTo = (next) => { phaseRef.current = next; setPhase(next); };
    const [feedback, setFeedback] = useState(null);
    const afterFeedbackRef = useRef(null);
    // A call that failed: its message, and how to try it again when that's safe.
    const [problem, setProblem] = useState(null);
    const deadlineRef = useRef(0);
    const answerRef = useRef("");
    useEffect(() => { answerRef.current = answer; }, [answer]);

    // Time on task (SDD 3.1.4): each prompt runs from when it appears to when
    // it is answered or times out. The server keeps its own count and saves
    // that one; this is what the game sends alongside.
    const answerMsRef = useRef(0);
    const promptShownAtRef = useRef(0);
    const clockPrompt = () => {
        answerMsRef.current += Math.max(0, Date.now() - promptShownAtRef.current);
    };

    const navigate = useNavigate();
    const { submitScore, submitSeverity, submitMessage, snackbarOpen, setSnackbarOpen } = useScoreSubmission();

    const inputRef = useRef(null);
    const recordedRef = useRef(recorded);
    const pasteHintRef = useRef(null);
    useEffect(() => { recordedRef.current = recorded; }, [recorded]);
    useEffect(() => () => clearTimeout(pasteHintRef.current), []);

    // The answer box measures whether the student can WRITE the C statement, so
    // the answer has to be typed. Paste, drag-drop and cut/copy are all blocked:
    // paste and drop would let a model answer in from another tab, and copy/cut
    // would let one student hand their answer to the next. This covers the
    // ordinary routes (Ctrl/Cmd-V, right-click, middle-click, dragging text in)
    // — it is an honesty measure, not a sandbox, and devtools still defeats it.
    const blockClipboard = (e) => {
        e.preventDefault();
        setPasteBlocked(true);
        clearTimeout(pasteHintRef.current);
        pasteHintRef.current = setTimeout(() => setPasteBlocked(false), 2500);
    };

    const enemy = enemies[enemyIdx];
    const limitSeconds = () => roundRef.current?.timeLimitSeconds || ROUND_SECONDS;
    const fail = (error, retry) => setProblem({ message: error.message, retry: error.retryable ? retry : null });

    // Puts a prompt on screen once the server has noted it, so the time the
    // server allows starts no later than the student's.
    const present = async (p) => {
        setPrompt(p);
        setAnswer("");
        setFeedback(null);
        setProblem(null);
        setTime(limitSeconds());
        moveTo("showing");
        try {
            await translationApi.showPrompt(roundRef.current.attemptId, positionRef.current, p.id);
        } catch (e) {
            fail(e, () => present(p));
            return;
        }
        deadlineRef.current = Date.now() + limitSeconds() * 1000;
        promptShownAtRef.current = Date.now();
        moveTo("answering");
        setTimeout(() => inputRef.current?.focus(), 50);
    };

    // A new round on the server. Practice goes on to the enemy picker, or
    // straight into a fight with `enemyIdx` for Rematch and Next enemy.
    const startRound = async (m, enemyIdxToFight = null) => {
        setView("starting");
        setProblem(null);
        let round;
        try {
            round = await translationApi.startRound(m);
        } catch (e) {
            fail(e, () => startRound(m, enemyIdxToFight));
            return;
        }
        roundRef.current = round;
        positionRef.current = 0;
        answerMsRef.current = 0;
        if (m !== MODE.PRACTICE) startTest(round);
        else if (enemyIdxToFight != null) startCombat(enemyIdxToFight, round);
        else setView("picker");
    };

    const startTest = (round) => {
        const run = {
            prompts: shuffledWith(round.prompts),
            perEnemy: promptsPerEnemy(round.prompts.length, enemies.length),
            setId: round.testSet,
        };
        testRunRef.current = run;
        testPosRef.current = 0;
        setTestRun(run);
        setTestPos(0);
        setEnemiesDefeated(0);
        setEnemyIdx(0);
        setEnemyHp(enemies[0].hp);
        setPlayerHp(playerMaxHp);
        setCombo(0);
        setPromptsAnswered(0);
        setPromptsCorrect(0);
        setRecorded(false);
        setView("combat");
        present(run.prompts[0]);
    };

    // Next prompt of the fixed run, a fresh enemy every `perEnemy` prompts, and
    // the end of the test after the last prompt — never earlier.
    const advanceTest = () => {
        const run = testRunRef.current;
        const next = testPosRef.current + 1;
        if (next >= run.prompts.length) {
            setView("complete");
            return;
        }
        testPosRef.current = next;
        setTestPos(next);
        if (next % run.perEnemy === 0) {
            const idx = enemyIndexAt(next, run.perEnemy, enemies.length);
            setEnemyIdx(idx);
            setEnemyHp(enemies[idx].hp);
        }
        present(run.prompts[next]);
    };

    // Practice lets the student choose their opponent (difficulty). Pre-Test and
    // Post-Test are standardized assessments — everyone answers the same fixed
    // prompts against the same enemies, so no difficulty selection is offered.
    const onPickMode = (m) => {
        if (!canStartMode(GAME.TRANSLATION, m)) return;
        setMode(m);
        tutorialFromPickerRef.current = false;
        try {
            if (!localStorage.getItem(TUTORIAL_SEEN_KEY)) {
                setTutorialStep(0);
                setView("tutorial");
                return;
            }
        } catch {}
        startRound(m);
    };

    // The tutorial opens before the first round, or from the enemy picker's help
    // button, where the round has already started and only the picker is left.
    const tutorialFromPickerRef = useRef(false);
    const finishTutorial = () => {
        try { localStorage.setItem(TUTORIAL_SEEN_KEY, "1"); } catch {}
        setTutorialStep(0);
        if (tutorialFromPickerRef.current) setView("picker");
        else startRound(mode);
    };

    const openTutorial = () => {
        tutorialFromPickerRef.current = true;
        setTutorialStep(0);
        setView("tutorial");
    };

    const startCombat = (idx, round = roundRef.current) => {
        const e = enemies[idx];
        if (!e) return;
        testRunRef.current = null;
        setTestRun(null);
        setEnemyIdx(idx);
        setEnemyHp(e.hp);
        setPlayerHp(playerMaxHp);
        setCombo(0);
        setPromptsAnswered(0);
        setPromptsCorrect(0);
        setRecorded(false);
        const p = pickPromptForEnemy(round.prompts, e, []);
        setUsedIds([p.id]);
        setView("combat");
        present(p);
    };

    // Rematch and "Next enemy" each start a new round, so they are held to the
    // same limits as the mode picker — Practice included, now that it has a
    // cap — and get a new round from the server, since the last one was saved.
    const playNextRound = (idx) => {
        if (!canStartMode(GAME.TRANSLATION, mode)) return;
        startRound(MODE.PRACTICE, idx);
    };
    // A test retaken after a teacher reset replays the fixed run, not a
    // Practice-style fight.
    const restart = () => {
        if (mode === MODE.PRACTICE) {
            playNextRound(enemyIdx);
        } else if (canStartMode(GAME.TRANSLATION, mode)) {
            startRound(mode);
        }
    };

    const backToModePicker = () => {
        setProblem(null);
        setFeedback(null);
        setView("mode");
        setMode(null);
    };

    // Round timer, from a deadline rather than by counting ticks, so a tab the
    // browser slows down can't stretch it. Runs only while the student can type.
    const submitRef = useRef(null);
    useEffect(() => {
        if (view !== "combat" || phase !== "answering") return;
        const t = setInterval(() => {
            const left = Math.max(0, (deadlineRef.current - Date.now()) / 1000);
            setTime(left);
            if (left <= 0) submitRef.current(true);
        }, 100);
        return () => clearInterval(t);
    }, [view, phase]);

    const nextPrompt = () => {
        const e = enemies[enemyIdx];
        const bank = roundRef.current.prompts;
        const next = pickPromptForEnemy(bank, e, usedIds);
        setUsedIds((used) => [...used, next.id]);
        present(next);
    };

    // Auto-advance to the next enemy after a win so combat is continuous. Player
    // HP carries over (no healing between enemies) — only the enemy is fresh.
    // Prompt tallies and the `recorded` flag carry across the whole run, so the
    // session is logged once — at the final victory or at defeat.
    const advanceToNextEnemy = (idx) => {
        const e = enemies[idx];
        if (!e) return;
        setEnemyIdx(idx);
        setEnemyHp(e.hp);
        setCombo(0);
        const p = pickPromptForEnemy(roundRef.current.prompts, e, usedIds);
        setUsedIds((used) => [...used, p.id]);
        present(p);
    };

    const hit = () => {
        setFlash("hit");
        setTimeout(() => setFlash(null), 300);
        setPromptsAnswered((n) => n + 1);
        setPromptsCorrect((n) => n + 1);
        const run = testRunRef.current;
        if (run) {
            const pos = testPosRef.current;
            const idx = enemyIndexAt(pos, run.perEnemy, enemies.length);
            const dmg = testHitDamage(enemies[idx], promptsForEnemy(idx, run.prompts.length, run.perEnemy));
            const left = Math.max(0, enemyHp - dmg);
            if (enemyHp > 0 && left === 0) setEnemiesDefeated((n) => n + 1);
            setEnemyHp(left);
            setCombo(combo + 1);
            advanceTest();
            return;
        }
        const newCombo = combo + 1;
        const multiplier = 1 + Math.floor(newCombo / 3);
        const dmg = (prompt.damage || 10) * multiplier;
        setCombo(newCombo);
        if (enemyHp - dmg <= 0) {
            if (enemyIdx + 1 < enemies.length) {
                advanceToNextEnemy(enemyIdx + 1); // beat enemy → straight to the next
            } else {
                setEnemyHp(0);
                setView("victory");               // cleared the final enemy
            }
        } else {
            setEnemyHp(enemyHp - dmg);
            nextPrompt();
        }
    };

    const miss = (reply, typed) => {
        setFlash("miss");
        setTimeout(() => setFlash(null), 300);
        setCombo(0);
        setPromptsAnswered((n) => n + 1);
        const run = testRunRef.current;
        if (run) {
            const attacker = enemies[enemyIndexAt(testPosRef.current, run.perEnemy, enemies.length)];
            setPlayerHp((prev) => Math.max(0, prev - attacker.attack));
            advanceTest();
            return;
        }
        const hpLeft = Math.max(0, playerHp - enemy.attack);
        setPlayerHp(hpLeft);
        afterFeedbackRef.current = hpLeft === 0 ? () => setView("defeat") : nextPrompt;
        setFeedback({
            answer: typed,
            text: reply.feedbackText || "Not quite.",
            token: reply.mismatchedTokens?.[0] || null,
        });
        moveTo("feedback");
    };

    const continueAfterFeedback = () => {
        const next = afterFeedbackRef.current;
        afterFeedbackRef.current = null;
        setFeedback(null);
        next?.();
    };

    // Sends the answer on screen, or what was typed when the timer ran out. The
    // game is frozen until the server replies, so the state read here is still
    // current when the reply arrives.
    const submit = async (timedOut = false) => {
        if (phaseRef.current !== "answering" || !prompt) return;
        moveTo("checking");
        clockPrompt();
        const attemptId = roundRef.current.attemptId;
        const position = positionRef.current;
        const typed = answerRef.current;
        const send = async () => {
            setProblem(null);
            let reply;
            try {
                reply = await translationApi.checkAnswer(attemptId, position, prompt.id, typed, timedOut);
            } catch (e) {
                fail(e, send);
                return;
            }
            positionRef.current = position + 1;
            if (reply.isCorrect) hit();
            else miss(reply, typed);
        };
        await send();
    };
    submitRef.current = submit;

    const onKey = (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit(false);
        }
    };

    // Record the run once when it ends. Score = HP remaining + 5 × prompts
    // cleared correctly + 50 for beating every enemy. Percent = correct /
    // answered for remarks. The server replaces the counts, time and test set
    // with the ones from the answers it checked for this round.
    useEffect(() => {
        const ended = view === "victory" || view === "defeat" || view === "complete";
        if (ended && !recordedRef.current && mode) {
            const beatAll = view === "victory" || (view === "complete" && enemiesDefeated === enemies.length);
            const score = playerHp + promptsCorrect * 5 + (beatAll ? 50 : 0);
            const percent = promptsAnswered === 0
                ? 0
                : Math.round((promptsCorrect / promptsAnswered) * 100);
            recordAttempt(GAME.TRANSLATION, mode, {
                score, percent, outcome: view,
                enemy: enemy?.name, promptsAnswered, promptsCorrect,
                hpRemaining: playerHp,
            });
            submitScore("CODE_CHALLENGES", {
                score, accuracy: percent, wpm: 0,
                modeType: mode,                              // PRE_TEST / PRACTICE / POST_TEST
                ...sessionCounts(promptsCorrect, promptsAnswered - promptsCorrect), // prompts
                timeSpent: sessionSeconds(answerMsRef.current),
                testSet: testRunRef.current?.setId ?? null,  // fixed Pre/Post set; null in Practice
                translationAttemptId: roundRef.current?.attemptId ?? null,
            });
            setRecorded(true);
        }
        // submitScore is a new function every render; listing it would rerun this on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, mode, playerHp, promptsAnswered, promptsCorrect, enemy, enemiesDefeated]);

    // ─── Tutorial slides ──────────────────────────────────────────────────────
    const renderTutorial = () => {
        const mono = { fontFamily: "'JetBrains Mono', monospace" };
        const codeBox = (text, accent) => (
            <Box sx={{
                ...mono, fontSize: "0.9rem", px: 1.5, py: 1,
                bgcolor: isDark ? "#0F0F1E" : "#f4f4f8",
                border: "1.5px solid", borderColor: accent || "divider",
                borderRadius: 1, color: accent || "text.primary",
            }}>
                {text}
            </Box>
        );

        const slides = [
            // ── Slide 0: What is this ──
            {
                badge: "🗡️",
                title: "What is Translation Terminal?",
                body: (
                    <Stack spacing={2}>
                        <Typography>
                            You're a programmer doing battle. Each enemy represents a C programming challenge.
                            Defeat it by correctly writing C code from English descriptions before the timer runs out.
                        </Typography>
                        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
                            {enemies.map((e) => (
                                <Chip
                                    key={e.id}
                                    label={`${e.emoji} ${e.name}`}
                                    variant="outlined"
                                    size="small"
                                    sx={{ borderColor: e.color, color: e.color, fontWeight: 700 }}
                                />
                            ))}
                        </Stack>
                        <Typography variant="body2" color="text.secondary">
                            Start with the Syntax Slime — it's the weakest.
                            Work your way up to the Segfault Dragon.
                        </Typography>
                    </Stack>
                ),
            },
            // ── Slide 1: How a round works ──
            {
                badge: "💡",
                title: "How a round works",
                body: (
                    <Stack spacing={2}>
                        <Typography>
                            Each round shows an English description. Read it, type the exact C code, and press Enter to attack.
                        </Typography>
                        <Box sx={{ bgcolor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)", borderRadius: 2, p: 2 }}>
                            <Typography variant="overline" color="text.secondary">Prompt</Typography>
                            <Typography variant="h6" sx={{ mt: 0.5 }}>
                                Declare an integer named coins and set it to 5.
                            </Typography>
                        </Box>
                        {codeBox("int coins = 5;", "#7BE093")}
                        <Typography variant="caption" color="text.secondary">
                            ↑ This is what you'd type. Then press Enter or click Attack.
                        </Typography>
                    </Stack>
                ),
            },
            // ── Slide 2: Combat rules ──
            {
                badge: "⚔️",
                title: "Combat rules",
                body: (
                    <Stack spacing={1.5}>
                        {[
                            {
                                color: "#3ecf6a", bg: "rgba(62,207,106,0.08)",
                                label: "✅ Correct answer",
                                text: "You deal damage to the enemy. Chain 3+ correct in a row for a combo multiplier.",
                            },
                            {
                                color: "#ef4444", bg: "rgba(239,68,68,0.08)",
                                label: "❌ Wrong answer or timeout",
                                text: `The enemy attacks you and your combo resets. You have ${ROUND_SECONDS} seconds per prompt. In Practice, you'll see what to fix.`,
                            },
                            {
                                color: "#FFC700", bg: "rgba(255,199,0,0.08)",
                                label: "⚡ Combo multiplier",
                                text: "3 correct in a row = 2× damage · 6 in a row = 3× · 9 in a row = 4×",
                            },
                        ].map(({ color, bg, label, text }) => (
                            <Box key={label} sx={{ p: 1.5, borderRadius: 1.5, bgcolor: bg, border: `1px solid ${color}` }}>
                                <Typography variant="body2" sx={{ color, fontWeight: 700 }}>{label}</Typography>
                                <Typography variant="body2" sx={{ mt: 0.5 }}>{text}</Typography>
                            </Box>
                        ))}
                    </Stack>
                ),
            },
            // ── Slide 3: Whitespace tips ──
            {
                badge: "📐",
                title: "Whitespace tolerance & tips",
                body: (
                    <Stack spacing={2}>
                        <Typography>
                            Spacing around operators and after commas doesn't matter.
                            Both of these are accepted for the same prompt:
                        </Typography>
                        <Stack spacing={1}>
                            {codeBox("int coins = 5;", undefined)}
                            {codeBox("int coins=5;", undefined)}
                        </Stack>
                        <Box sx={{ p: 1.5, bgcolor: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)", borderRadius: 1.5 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>Things that DO matter exactly:</Typography>
                            <Typography variant="body2" component="ul" sx={{ pl: 2, m: 0 }}>
                                <li>Semicolons — <Box component="span" sx={{ ...mono, color: "#FF6B6B" }}>int coins = 5</Box> is wrong; the <Box component="span" sx={{ ...mono, color: "#7BE093" }}>;</Box> is required</li>
                                <li>Variable names — spelled exactly as stated in the prompt</li>
                                <li>Types and keywords — <Box component="span" sx={mono}>int</Box> vs <Box component="span" sx={mono}>float</Box> matters</li>
                            </Typography>
                        </Box>
                        <Typography variant="body2" color="text.secondary">
                            Tip: read carefully — the prompt names the type, variable name, and value precisely.
                            Some prompts accept more than one correct way to write them.
                        </Typography>
                    </Stack>
                ),
            },
        ];

        const slide = slides[tutorialStep];

        return (
            <Card>
                <CardContent sx={{ p: { xs: 3, md: 4 } }}>
                    {/* Header row */}
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 3 }}>
                        <Stack direction="row" spacing={1.5} alignItems="center">
                            <Typography sx={{ fontSize: "2rem", lineHeight: 1 }}>{slide.badge}</Typography>
                            <Box>
                                <Typography variant="overline" color="text.secondary">
                                    Step {tutorialStep + 1} of {TUTORIAL_TOTAL}
                                </Typography>
                                <Typography variant="h5" sx={{ color: "text.primary", lineHeight: 1.2 }}>
                                    {slide.title}
                                </Typography>
                            </Box>
                        </Stack>
                        <Button size="small" color="inherit" sx={{ color: "text.secondary" }} onClick={finishTutorial}>
                            Skip tutorial
                        </Button>
                    </Stack>

                    {/* Progress dots */}
                    <Stack direction="row" spacing={0.75} sx={{ mb: 3 }}>
                        {Array.from({ length: TUTORIAL_TOTAL }).map((_, i) => (
                            <Box
                                key={i}
                                onClick={() => setTutorialStep(i)}
                                sx={{
                                    width: i === tutorialStep ? 24 : 8, height: 8,
                                    borderRadius: 4,
                                    bgcolor: i === tutorialStep ? "primary.main"
                                        : i < tutorialStep ? "primary.light"
                                            : isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.12)",
                                    transition: "all 250ms",
                                    cursor: i !== tutorialStep ? "pointer" : "default",
                                }}
                            />
                        ))}
                    </Stack>

                    {/* Slide body */}
                    <Box sx={{ minHeight: 220 }}>
                        {slide.body}
                    </Box>

                    {/* Navigation */}
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 4 }}>
                        <Button
                            startIcon={<ArrowBackIcon />}
                            onClick={() => setTutorialStep((s) => s - 1)}
                            disabled={tutorialStep === 0}
                            color="inherit"
                            sx={{ color: "text.secondary" }}
                        >
                            Back
                        </Button>
                        {tutorialStep < TUTORIAL_TOTAL - 1 ? (
                            <Button
                                variant="contained"
                                endIcon={<ArrowForwardIcon />}
                                onClick={() => setTutorialStep((s) => s + 1)}
                            >
                                Next
                            </Button>
                        ) : (
                            <Button
                                variant="contained"
                                color="primary"
                                endIcon={<ArrowForwardIcon />}
                                onClick={finishTutorial}
                            >
                                Pick your enemy →
                            </Button>
                        )}
                    </Stack>
                </CardContent>
            </Card>
        );
    };

    const enemyHpPct = enemy ? (enemyHp / enemy.hp) * 100 : 0;
    const playerHpPct = (playerHp / playerMaxHp) * 100;

    const stats = mode ? getHighLow(GAME.TRANSLATION, mode) : { highest: null, lowest: null, count: 0 };
    const accuracyPct = promptsAnswered === 0 ? 0 : Math.round((promptsCorrect / promptsAnswered) * 100);
    const remark = getRemark(accuracyPct);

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
            <Box sx={{ maxWidth: 1100, mx: "auto", position: "relative", zIndex: 1 }}>
                <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1 }}>
                    <TerminalIcon color="primary" />
                    <Typography variant="h4" sx={{ fontFamily: "'Pixelify Sans', sans-serif" }}>
                        Translation Terminal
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
                    Read the prompt in English. Type the C syntax from memory before the timer runs out. Defeat the enemy.
                </Typography>

                {view === "tutorial" && renderTutorial()}

                {view === "mode" && (
                    <ModePickerCard
                        game={GAME.TRANSLATION}
                        onPick={onPickMode}
                        title="Translation Terminal — pick a mode"
                        subtitle="Practice uses a separate prompt bank from Pre-Test / Post-Test, so drilling won't leak the test answers. Pre-Test and Post-Test give everyone the same 16 prompts, 4 per enemy, and you answer all of them."
                        ready
                    />
                )}

                {view === "starting" && (
                    <Card>
                        <CardContent sx={{ py: 4 }}>
                            {problem ? (
                                <RoundProblem problem={problem} onBack={backToModePicker} />
                            ) : (
                                <Stack spacing={2} alignItems="center">
                                    <Typography variant="h6">Starting your round…</Typography>
                                    <LinearProgress sx={{ width: "60%" }} />
                                    <Typography variant="caption" color="text.secondary">
                                        If the server has been asleep, this can take up to a minute.
                                    </Typography>
                                </Stack>
                            )}
                        </CardContent>
                    </Card>
                )}

                {view === "picker" && (
                    <Card>
                        <CardContent>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                                <Typography variant="h6">Choose your enemy</Typography>
                                <Stack direction="row" spacing={1} alignItems="center">
                                    <Tooltip title="How to play">
                                        <IconButton size="small" onClick={openTutorial} sx={{ color: "text.secondary" }}>
                                            <HelpOutlineIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                    <Button size="small" onClick={backToModePicker}>Change mode</Button>
                                </Stack>
                            </Stack>
                            <Stack
                                direction="row" spacing={2}
                                sx={{ flexWrap: "wrap", "& > *": { mb: 2 } }}
                            >
                                {enemies.map((e, i) => (
                                    <Card
                                        key={e.id}
                                        variant="outlined"
                                        sx={{ width: 240, cursor: "pointer", "&:hover": { borderColor: e.color } }}
                                        onClick={() => startCombat(i)}
                                    >
                                        <CardContent sx={{ textAlign: "center" }}>
                                            {e.sprite ? (
                                                <Box
                                                    component="img"
                                                    src={e.sprite}
                                                    alt={e.name}
                                                    sx={{
                                                        width: 96, height: 96, imageRendering: "pixelated",
                                                        objectFit: "contain", display: "block", mx: "auto",
                                                    }}
                                                />
                                            ) : (
                                                <Typography sx={{ fontSize: 48 }}>{e.emoji}</Typography>
                                            )}
                                            <Typography variant="h6" sx={{ color: e.color }}>{e.name}</Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                HP {e.hp} · ATK {e.attack}
                                            </Typography>
                                            <Button
                                                variant="contained"
                                                sx={{ mt: 2, bgcolor: e.color, "&:hover": { bgcolor: e.color, opacity: 0.85 } }}
                                                fullWidth
                                            >
                                                Engage
                                            </Button>
                                        </CardContent>
                                    </Card>
                                ))}
                            </Stack>
                        </CardContent>
                    </Card>
                )}

                {view === "combat" && enemy && prompt && (
                    <Stack spacing={2}>
                        <Card sx={{
                            transition: "transform 150ms",
                            transform: flash === "miss" ? "translateX(-6px)" : "none",
                            border: "2px solid",
                            borderColor: flash === "hit" ? "#3ecf6a" : flash === "miss" ? "#ef4444" : "transparent",
                        }}>
                            <CardContent>
                                {/* Enemy bar */}
                                <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 1 }}>
                                    {enemy.sprite ? (
                                        <Box component="img" src={enemy.sprite} alt={enemy.name}
                                            sx={{ width: 64, height: 64, imageRendering: "pixelated", objectFit: "contain" }} />
                                    ) : (
                                        <Typography sx={{ fontSize: 32 }}>{enemy.emoji}</Typography>
                                    )}
                                    <Box sx={{ flex: 1 }}>
                                        <Stack direction="row" justifyContent="space-between">
                                            <Typography variant="subtitle1" sx={{ color: enemy.color, fontWeight: 700 }}>{enemy.name}</Typography>
                                            <Typography variant="caption">{enemyHp} / {enemy.hp}</Typography>
                                        </Stack>
                                        <LinearProgress
                                            variant="determinate" value={enemyHpPct}
                                            sx={{ height: 10, borderRadius: 5, "& .MuiLinearProgress-bar": { bgcolor: enemy.color } }}
                                        />
                                    </Box>
                                </Stack>

                                {/* Player bar */}
                                <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
                                    <Box component="img" src="/assets/enemies/student.png" alt="You"
                                        sx={{ width: 64, height: 64, imageRendering: "pixelated", objectFit: "contain" }} />
                                    <Box sx={{ flex: 1 }}>
                                        <Stack direction="row" justifyContent="space-between">
                                            <Typography variant="subtitle2">You</Typography>
                                            <Typography variant="caption">{playerHp} / {playerMaxHp}</Typography>
                                        </Stack>
                                        <LinearProgress
                                            variant="determinate" value={playerHpPct} color="success"
                                            sx={{ height: 8, borderRadius: 4 }}
                                        />
                                    </Box>
                                    {combo > 0 && !testRun && (
                                        <Chip
                                            icon={<FlashOnIcon />}
                                            label={`${combo}x combo`}
                                            color="warning"
                                            variant={combo >= 3 ? "filled" : "outlined"}
                                        />
                                    )}
                                </Stack>

                                <LinearProgress
                                    variant="determinate"
                                    value={(time / limitSeconds()) * 100}
                                    color={time < 4 ? "error" : "primary"}
                                    sx={{ mb: 2, height: 4, borderRadius: 2 }}
                                />

                                {testRun && playerHp === 0 && (
                                    <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 1 }}>
                                        Out of HP — the test keeps going until you have answered every prompt.
                                    </Typography>
                                )}
                                {testRun && (
                                    <Chip
                                        size="small"
                                        variant="outlined"
                                        label={`Prompt ${testPos + 1} / ${testRun.prompts.length}`}
                                        sx={{ float: "right" }}
                                    />
                                )}
                                <Typography variant="overline" color="text.secondary">Prompt</Typography>
                                {/* The prompt appears once the server has noted it, which starts its clock. */}
                                <Typography variant="h6" sx={{ mb: 2 }} color={phase === "showing" ? "text.secondary" : undefined}>
                                    {phase === "showing" ? "Loading the next prompt…" : prompt.prompt}
                                </Typography>

                                <textarea
                                    ref={inputRef}
                                    value={answer}
                                    disabled={phase !== "answering"}
                                    aria-label="Your C code"
                                    onChange={(e) => setAnswer(e.target.value)}
                                    onKeyDown={onKey}
                                    onPaste={blockClipboard}
                                    onDrop={blockClipboard}
                                    onCopy={blockClipboard}
                                    onCut={blockClipboard}
                                    spellCheck={false}
                                    autoComplete="off"
                                    placeholder="Type the C code here, then press Enter…"
                                    style={{
                                        width: "100%", minHeight: 80, padding: 12,
                                        fontFamily: "'JetBrains Mono', monospace", fontSize: 15, lineHeight: 1.5,
                                        border: "2px solid", borderColor: isDark ? "#2a2a3e" : "#d0d0e0",
                                        borderRadius: 6,
                                        background: isDark ? "#0F0F1E" : "#fff",
                                        color: isDark ? "#fff" : "#1a1a2e",
                                        outline: "none", resize: "vertical",
                                    }}
                                />
                                {phase === "feedback" && feedback && (
                                    <AnswerFeedback
                                        answer={feedback.answer}
                                        text={feedback.text}
                                        token={feedback.token}
                                        onContinue={continueAfterFeedback}
                                    />
                                )}
                                {problem && <RoundProblem problem={problem} onBack={backToModePicker} />}
                                <Stack direction="row" spacing={2} justifyContent="space-between" sx={{ mt: 2 }}>
                                    <Typography
                                        variant="caption"
                                        color={pasteBlocked ? "error" : "text.secondary"}
                                    >
                                        {pasteBlocked
                                            ? "Copy and paste are disabled — type your answer."
                                            : "Whitespace tolerant. Press Enter to attack."}
                                    </Typography>
                                    <Button
                                        variant="contained" color="primary"
                                        onClick={() => submit(false)}
                                        disabled={phase !== "answering"}
                                    >
                                        {phase === "checking" ? "Checking…" : "Attack"}
                                    </Button>
                                </Stack>
                            </CardContent>
                        </Card>
                    </Stack>
                )}

                {(view === "victory" || view === "defeat" || view === "complete") && (
                    <Card>
                        <CardContent sx={{ textAlign: "center", py: 6 }}>
                            <Typography variant="h4" sx={{ fontFamily: "'Pixelify Sans', sans-serif", mb: 1 }}>
                                {view === "victory" ? "Victory!" : view === "defeat" ? "Defeated." : "Test complete"}
                            </Typography>
                            <Alert
                                severity={remark.tone}
                                icon={false}
                                sx={{
                                    mb: 3, mx: "auto", maxWidth: 480, justifyContent: "center",
                                    "& .MuiAlert-message": { fontWeight: 700, fontSize: "1.05rem" },
                                }}
                            >
                                {remark.text}
                            </Alert>

                            <Typography sx={{ mb: 3 }}>
                                {view === "victory"
                                    ? `You defeated the ${enemy?.name} — ${promptsCorrect}/${promptsAnswered} prompts correct.`
                                    : view === "defeat"
                                        ? `The ${enemy?.name} got the better of you. ${promptsCorrect}/${promptsAnswered} prompts cleared.`
                                        : `${promptsCorrect}/${promptsAnswered} prompts correct · ${enemiesDefeated}/${enemies.length} enemies defeated.`}
                            </Typography>

                            {mode && stats.count > 1 && (
                                <Stack direction="row" spacing={2} justifyContent="center" sx={{ mb: 3 }}>
                                    <Chip
                                        icon={<EmojiEventsIcon sx={{ color: "#FFC700 !important" }} />}
                                        label={`Highest ${stats.highest}`}
                                        variant="outlined" color="primary"
                                    />
                                    <Chip label={`Lowest ${stats.lowest}`} variant="outlined" />
                                    <Chip label={`Attempt ${stats.count}`} variant="outlined" />
                                </Stack>
                            )}

                            <Stack direction="row" spacing={2} justifyContent="center" sx={{ flexWrap: "wrap" }}>
                                <Button
                                    startIcon={<RestartAltIcon />}
                                    variant="outlined"
                                    onClick={restart}
                                    disabled={!canStartMode(GAME.TRANSLATION, mode)}
                                >
                                    Rematch
                                </Button>
                                {view === "victory" && enemyIdx + 1 < enemies.length && (
                                    <Button
                                        variant="contained"
                                        color="primary"
                                        onClick={() => playNextRound(enemyIdx + 1)}
                                        disabled={!canStartMode(GAME.TRANSLATION, mode)}
                                    >
                                        Next enemy →
                                    </Button>
                                )}
                                <Button onClick={backToModePicker}>Back to mode picker</Button>
                                <Button
                                    startIcon={<TrendingUpIcon />}
                                    variant="outlined"
                                    color="success"
                                    onClick={() => navigate("/my-stats")}
                                >
                                    View My Stats
                                </Button>
                            </Stack>
                            {nextStepMessage(GAME.TRANSLATION, mode) && (
                                <Typography variant="caption" sx={{ mt: 2, display: "block", color: "text.secondary" }}>
                                    {nextStepMessage(GAME.TRANSLATION, mode)}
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
            <Alert onClose={() => setSnackbarOpen(false)} severity={submitSeverity} sx={{ width: "100%" }}>
                {submitMessage}
            </Alert>
        </Snackbar>
        </>
    );
}
