import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { API_BASE } from "../../../shared/api/client";
import { authFetch } from "../../../shared/api/authFetch";
import { useScoreSubmission } from "../../../shared/hooks/useScoreSubmission";
import { buildChallengeForMode, practiceBank, testBank } from "../data/fallingBanks";
import { bugInjectionChance, getBugInjectionConfig } from "../data/bugInjectionConfig";
import {
    BASE_FALL_RATE, BUGGY_LINE_CHANCE, DIFFICULTY_FALL_RAMP, LINE_CHANCE_GROWTH,
    LINE_CHANCE_MAX, LINE_FALL_MUL, LINE_PHASE_START, MAX_KEYWORD_SUPPRESSION,
    SEQ_CHANCE_MAX, SEQ_PHASE_START, SPAWN_INTERVAL_MS,
} from "../data/fallingTuning";
import { buildFixedTestSchedule, fallingTestSetId } from "../data/fallingTestSchedule";
import {
    bugCategoryOf, emptyBugMisses, MISSPELLING_CATEGORY, OTHER_BUG,
} from "../data/bugCategories";
import { eraseTyped, matchingWord, SWALLOWED_KEYS } from "../data/typedInput";
import { useGameBanks } from "../../../shared/api/useGameBanks";
import { useKeystrokeFocusGuard } from "../../../shared/hooks/useKeystrokeFocusGuard";
import ModePickerCard from "../../../shared/assessment/ModePickerCard";
import {
    MODE, GAME, MODE_META, canStartMode, recordAttempt, getHighLow, getRemark, nextStepMessage,
} from "../../../shared/assessment/modes";
import { sessionCounts, sessionSeconds } from "../../../shared/assessment/sessionCounts";
import {
    Box,
    Card,
    CardContent,
    Stack,
    Typography,
    Button,
    Chip,
    IconButton,
    CircularProgress,
    Snackbar,
    Alert,
    Tooltip,
    useTheme,
} from "@mui/material";
import FavoriteIcon from "@mui/icons-material/Favorite";
import FavoriteBorderIcon from "@mui/icons-material/FavoriteBorder";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import LocalFireDepartmentIcon from "@mui/icons-material/LocalFireDepartment";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import BoltIcon from "@mui/icons-material/Bolt";
import CenterFocusStrongIcon from "@mui/icons-material/CenterFocusStrong";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CloudDownloadIcon from "@mui/icons-material/CloudDownload";

const gradientText = {
    background: "linear-gradient(90deg, #C8456D 0%, #E78AAC 50%, #FFC700 100%)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    backgroundClip: "text",
    display: "inline-block",
};

const GAME_HEIGHT_BASE = 600; // baseline; CSS clamp scales it
const PB_PREFIX = "fall:best:";

// Built-in code-line pool. Used when a challenge doesn't define its own lines.
const DEFAULT_CODE_LINES = [
    'printf("Hello, World!\\n");',
    'int main(void) { return 0; }',
    'for (int i = 0; i < n; i++)',
    'if (ptr != NULL) free(ptr);',
    'scanf("%d", &num);',
    'while (count < max) count++;',
    'struct Node *head = NULL;',
    'return EXIT_SUCCESS;',
    'char buffer[256];',
    '#include <stdio.h>',
    'int *arr = malloc(n * sizeof(int));',
    'typedef struct Point Point;',
];

const loadPB = (id) => {
    try {
        const raw = localStorage.getItem(`${PB_PREFIX}${id}`);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};
const savePB = (id, stats) => {
    try {
        localStorage.setItem(`${PB_PREFIX}${id}`, JSON.stringify(stats));
    } catch {}
};

const streakMultiplier = (streak) => 1 + Math.floor(streak / 5); // 1x → 2x at 5 → 3x at 10 …
const basePointsPerWord = 10;

// Default challenge is now produced from the mode-aware fallingBanks module —
// PRACTICE pulls the easier/wider pool, PRE_TEST and POST_TEST share the
// sealed test bank with tighter timer and fewer lives.

const FallingTypingTest = () => {
    const theme = useTheme();
    const isDark = theme.palette.mode === "dark";
    const navigate = useNavigate();

    // Top-level view states: 'mode' | 'picker' | 'playing' | 'gameover'
    const [view, setView] = useState("mode");
    const [mode, setMode] = useState(null);
    const [availableChallenges, setAvailableChallenges] = useState([]);
    const [challengesLoading, setChallengesLoading] = useState(true);
    const [challengesError, setChallengesError] = useState(null);
    const [selectedChallenge, setSelectedChallenge] = useState(null);
    const [personalBest, setPersonalBest] = useState(null);

    // Challenge config
    const [gameDuration, setGameDuration] = useState(60);
    const [speed, setSpeed] = useState(1);
    const [useLives, setUseLives] = useState(false);
    const [maxLives, setMaxLives] = useState(3);

    // Active game state
    const [timeLeft, setTimeLeft] = useState(60);
    const [score, setScore] = useState(0);
    const [lives, setLives] = useState(3);
    const [streak, setStreak] = useState(0);
    const [bestStreak, setBestStreak] = useState(0);
    const [isPaused, setIsPaused] = useState(false);
    const [fallingWords, setFallingWords] = useState([]);
    const [popups, setPopups] = useState([]);
    const [currentInput, setCurrentInput] = useState("");
    const [bugPhaseAlert, setBugPhaseAlert] = useState(false);
    const [linePhaseAlert, setLinePhaseAlert] = useState(false);
    const [seqPhaseAlert, setSeqPhaseAlert] = useState(false);
    const [activeWordId, setActiveWordId] = useState(null);
    const [flash, setFlash] = useState(null); // { color, expiresAt }

    // Final stats
    const [finalStats, setFinalStats] = useState(null);

    // Refs (animation + counters)
    const fallingWordsRef = useRef([]);
    const wordIdCounter = useRef(0);
    const popupIdCounter = useRef(0);
    const lastSpawnRef = useRef(0);
    const lastFrameRef = useRef(0);
    const animationRef = useRef(null);
    const gameStartedAtRef = useRef(0);
    const pausedAccumRef = useRef(0);
    const pauseStartRef = useRef(0);
    const correctCharsRef = useRef(0);
    const totalCharsRef = useRef(0);
    const wordsCaughtRef = useRef(0);
    const wordsMissedRef = useRef(0);
    const bugsFixedRef = useRef(0);
    // Bugs that fell without being fixed, by error category (bugCategories.js).
    const bugMissesRef = useRef(emptyBugMisses());
    const bugPhaseStartedRef = useRef(false);
    const linePhaseStartedRef = useRef(false);
    const seqPhaseStartedRef = useRef(false);
    // groupId → next expected seqOrder (0-based). Cleaned up per frame.
    const sequenceProgressRef = useRef({});
    const linesCaughtRef = useRef(0);
    const linesMissedRef = useRef(0);
    const streakRef = useRef(0);
    const bestStreakRef = useRef(0);
    const livesRef = useRef(3);
    const useLivesRef = useRef(false);
    const isPausedRef = useRef(false);
    const wordPoolsRef = useRef({ correct: [], wrong: [] });
    const speedRef = useRef(1);
    const inputRef = useRef("");
    const hiddenInputRef = useRef(null);
    // Times the typing input lost focus this round, sent with the score
    // (SDD 10.3).
    const focusLossesRef = useRef(0);

    // Focus the capture textarea WITHOUT scrolling. That textarea is 1x1,
    // opacity 0 and absolutely positioned, and a bare focus() scrolls it into
    // view — which yanked the page upward every time the player clicked the
    // falling-code area. preventScroll keeps the caret without moving the page.
    const focusInput = useCallback(() => {
        hiddenInputRef.current?.focus({ preventScroll: true });
    }, []);
    const gameOverRef = useRef(false);
    const scoreRef = useRef(0);
    const gameDurationRef = useRef(60);
    const selectedChallengeRef = useRef(null);

    const modeRef = useRef(null);
    const submitScoreRef = useRef(null);

    // Pre/Post-Test: the fixed schedule of what falls and when, how much of it
    // has dropped, and the set label sent with the score. Null in Practice.
    const scheduleRef = useRef(null);
    const scheduleIdxRef = useRef(0);
    const testSetRef = useRef(null);
    const [fixedTest, setFixedTest] = useState(false);

    // Keep refs in sync with state used by endGame.
    useEffect(() => { scoreRef.current = score; }, [score]);
    useEffect(() => { gameDurationRef.current = gameDuration; }, [gameDuration]);
    useEffect(() => { selectedChallengeRef.current = selectedChallenge; }, [selectedChallenge]);
    useEffect(() => { modeRef.current = mode; }, [mode]);

    const { submitScore, submitMessage, submitSeverity, snackbarOpen, setSnackbarOpen } =
        useScoreSubmission();

    // Must come after submitScore is declared.
    useEffect(() => { submitScoreRef.current = submitScore; }, [submitScore]);

    // ─── Load challenge list ──────────────────────────────────────────────────
    useEffect(() => {
        let cancelled = false;
        const loadList = async () => {
            setChallengesLoading(true);
            setChallengesError(null);
            try {
                const res = await authFetch(`${API_BASE}/api/challenges/falling`);
                if (!res.ok) throw new Error(`status ${res.status}`);
                const data = await res.json();
                if (!cancelled) {
                    setAvailableChallenges(Array.isArray(data) ? data : []);
                }
            } catch (e) {
                if (!cancelled) setChallengesError("Couldn't load challenges from server.");
            } finally {
                if (!cancelled) setChallengesLoading(false);
            }
        };
        loadList();

        // If a challenge was set in sessionStorage (e.g., from /typingtest mode picker), pre-select it.
        let stored = null;
        try {
            stored = JSON.parse(sessionStorage.getItem("fallingChallenge"));
        } catch {}
        if (stored?.challengeId) {
            loadChallengeById(stored.challengeId);
            sessionStorage.removeItem("fallingChallenge");
        }
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const loadChallengeById = async (id) => {
        try {
            const res = await authFetch(`${API_BASE}/api/challenges/falling/${id}`);
            if (!res.ok) throw new Error();
            const c = await res.json();
            startChallenge(c);
        } catch (e) {
            setChallengesError("Failed to load that challenge.");
        }
    };

    // ─── Start / Reset game ───────────────────────────────────────────────────
    const startChallenge = (c) => {
        const dur = c.testTimer || c.duration || 60;
        const spd = c.speed || 1;
        const useL = !!(c.maxLives && c.maxLives > 0);
        const ml = c.maxLives || 3;

        setSelectedChallenge(c);
        setGameDuration(dur);
        setSpeed(spd);
        setUseLives(useL);
        setMaxLives(ml);
        useLivesRef.current = useL;
        speedRef.current = spd;

        const challengeLines = (c.codeLines || c.lines || [])
            .map((l) => String(l).trim())
            .filter(Boolean);
        // Bug pairs keep their error category; `fallback` is used when the
        // entry carries none.
        const normPair = (fallback) => (w) => {
            if (typeof w === "string") {
                const s = w.trim();
                return s ? { buggy: s, correct: s, category: bugCategoryOf(null, fallback) } : null;
            }
            if (w && w.buggy && w.correct) {
                return {
                    buggy: String(w.buggy).trim(),
                    correct: String(w.correct).trim(),
                    category: bugCategoryOf(w, fallback),
                };
            }
            return null;
        };
        wordPoolsRef.current = {
            correct: (c.words || []).map((w) => String(w).trim()).filter(Boolean),
            wrong:   (c.wrongWords || []).map(normPair(MISSPELLING_CATEGORY)).filter(Boolean),
            lines:   challengeLines.length > 0 ? challengeLines : DEFAULT_CODE_LINES,
            // Full-line bug pairs: { buggy, correct } where both are complete C statements.
            buggyLines: (c.buggyLines || []).map(normPair(OTHER_BUG)).filter(Boolean),
            // Sequence blocks: arrays of 2–3 lines that must be typed in execution order.
            sequenceBlocks: (c.sequenceBlocks || []).filter((b) => Array.isArray(b) && b.length >= 2),
        };

        scheduleRef.current = c.fixedSchedule
            ? buildFixedTestSchedule(wordPoolsRef.current, { duration: dur, speed: spd })
            : null;
        scheduleIdxRef.current = 0;
        testSetRef.current = scheduleRef.current ? fallingTestSetId(scheduleRef.current) : null;
        setFixedTest(!!scheduleRef.current);

        setPersonalBest(loadPB(c.challengeId || c.id));
        resetGameState(dur, ml, useL);
        setView("playing");
        setTimeout(focusInput, 50);
    };

    // Faculty-authored bug templates, falling back to the built-in ones
    // (Objective 4.2). Only the buggyLines pool is authorable — the word and
    // code-line pools drive typing speed rather than error detection, so leaving
    // them fixed keeps the Bug Smasher measure comparable across participants
    // even if a teacher edits the templates mid-study.
    const bugTemplates = useGameBanks(
        "FALLING", "BUGGY_LINE", practiceBank.buggyLines, testBank.buggyLines, 4);
    const authoredBugTemplates = (m) =>
        (m === "PRACTICE" ? bugTemplates.practice : bugTemplates.test);

    // Mode picker → either drop into the default mode-built challenge (the
    // common case) or open the challenge browser so the student can pick from
    // teacher-authored challenges in the chosen mode.
    const onPickMode = (m) => {
        if (!canStartMode(GAME.FALLING, m)) return;
        setMode(m);
        // Faculty-authored bug templates replace the built-in ones when the
        // database holds them; every other pool keeps its built-in bank.
        startChallenge(buildChallengeForMode(m, {
            buggyLines: authoredBugTemplates(m),
        }));
    };
    const openChallengePicker = (m) => {
        if (!canStartMode(GAME.FALLING, m)) return;
        setMode(m);
        setView("picker");
    };
    const backToModePicker = () => {
        if (animationRef.current) cancelAnimationFrame(animationRef.current);
        setView("mode");
        setMode(null);
        setSelectedChallenge(null);
    };

    const resetGameState = (dur, ml, useL) => {
        setTimeLeft(dur);
        setScore(0);
        setLives(ml);
        setStreak(0);
        setBestStreak(0);
        setIsPaused(false);
        setFallingWords([]);
        setPopups([]);
        setCurrentInput("");
        setActiveWordId(null);
        setFlash(null);
        setFinalStats(null);

        fallingWordsRef.current = [];
        wordIdCounter.current = 0;
        popupIdCounter.current = 0;
        lastSpawnRef.current = 0;
        lastFrameRef.current = 0;
        gameStartedAtRef.current = performance.now();
        pausedAccumRef.current = 0;
        pauseStartRef.current = 0;
        correctCharsRef.current = 0;
        totalCharsRef.current = 0;
        wordsCaughtRef.current = 0;
        wordsMissedRef.current = 0;
        bugsFixedRef.current = 0;
        bugMissesRef.current = emptyBugMisses();
        bugPhaseStartedRef.current = false;
        setBugPhaseAlert(false);
        linePhaseStartedRef.current = false;
        setLinePhaseAlert(false);
        seqPhaseStartedRef.current = false;
        setSeqPhaseAlert(false);
        sequenceProgressRef.current = {};
        linesCaughtRef.current = 0;
        linesMissedRef.current = 0;
        streakRef.current = 0;
        bestStreakRef.current = 0;
        livesRef.current = useL ? ml : Infinity;
        isPausedRef.current = false;
        inputRef.current = "";
        focusLossesRef.current = 0;
        gameOverRef.current = false;
    };

    // Milliseconds of play so far, pauses excluded.
    const playedMs = () => performance.now() - gameStartedAtRef.current - pausedAccumRef.current;

    // ─── Game over ────────────────────────────────────────────────────────────
    const endGame = useCallback(() => {
        if (gameOverRef.current) return;
        gameOverRef.current = true;
        if (animationRef.current) cancelAnimationFrame(animationRef.current);

        const totalCorrect = wordsCaughtRef.current;
        // The time actually played: the full timer, or less when a Practice
        // round ends early on lives. WPM used the full timer even then.
        const roundMs = Math.min(gameDurationRef.current * 1000, playedMs());
        const elapsedSec = Math.max(1, roundMs / 1000);
        const charsTyped = totalCharsRef.current;
        const wpm = Math.round((charsTyped / 5) / (elapsedSec / 60));
        const accuracy = totalCharsRef.current > 0
            ? Math.round((correctCharsRef.current / totalCharsRef.current) * 100)
            : 100;
        const stats = {
            score: scoreRef.current,
            wpm,
            accuracy,
            wordsCaught: totalCorrect,
            wordsMissed: wordsMissedRef.current,
            bugsFixed: bugsFixedRef.current,
            bestStreak: bestStreakRef.current,
            linesCaught: linesCaughtRef.current,
            linesMissed: linesMissedRef.current,
        };

        const c = selectedChallengeRef.current;
        const challengeKey = c?.challengeId || c?.id;
        if (challengeKey) {
            const prev = loadPB(challengeKey);
            if (!prev || stats.score > prev.score) {
                const newPB = { ...stats, at: Date.now() };
                savePB(challengeKey, newPB);
                setPersonalBest(newPB);
                stats.isNewBest = true;
            }
        }

        // Record this attempt against the active assessment mode so the
        // ModePickerCard and result screen can show attempts-left and hi/lo.
        const m = modeRef.current;
        if (m) {
            const percent = stats.wordsCaught + wordsMissedRef.current === 0
                ? 0
                : Math.round((stats.wordsCaught / (stats.wordsCaught + wordsMissedRef.current)) * 100);
            recordAttempt(GAME.FALLING, m, {
                score: stats.score,
                percent,
                wpm: stats.wpm,
                accuracy: stats.accuracy,
                linesCaught: stats.linesCaught,
                challengeKey,
            });
        }

        // Auto-submit to backend so XP, leaderboard, and badges are always awarded.
        // Bug Smasher has its own category (SRS v3.0 T1.1); until December 2026
        // these sessions were saved as FALLING_WORDS.
        submitScoreRef.current?.("BUG_SMASHER", {
            wpm: stats.wpm,
            accuracy: stats.accuracy,
            score: stats.score,
            modeType: m,                                        // PRE_TEST / PRACTICE / POST_TEST / null
            ...sessionCounts(stats.wordsCaught, stats.wordsMissed), // items cleared, missed
            timeSpent: sessionSeconds(roundMs),
            testSet: testSetRef.current,                         // fixed Pre/Post set; null in Practice
            bugMisses: { ...bugMissesRef.current },             // missed bugs by error category
            focusLosses: focusLossesRef.current,
        });

        setFinalStats(stats);
        setView("gameover");
    }, []);

    // ─── Spawn logic ──────────────────────────────────────────────────────────
    // Bug Bash phase: bug words don't start dropping until the player has caught
    // a few correct words. The probability ramps up after the threshold so the
    // game feels progressively harder. Both the threshold and the 15-40% rate
    // band live in bugInjectionConfig so they can be tuned without editing this
    // component — see Objective 1.1.
    const BUG_PHASE_THRESHOLD = getBugInjectionConfig().unlockAfterWords;

    // Elapsed-time progress in [0, 1] — used to ramp difficulty.
    const getProgress = () => {
        const elapsed = playedMs() / 1000;
        return Math.min(1, Math.max(0, elapsed / Math.max(1, gameDurationRef.current)));
    };

    // Phase banners, each shown once per round.
    const announceBugPhase = () => {
        if (bugPhaseStartedRef.current) return;
        bugPhaseStartedRef.current = true;
        setBugPhaseAlert(true);
        setTimeout(() => setBugPhaseAlert(false), 2500);
    };
    const announceLinePhase = () => {
        if (linePhaseStartedRef.current) return;
        linePhaseStartedRef.current = true;
        setLinePhaseAlert(true);
        setTimeout(() => setLinePhaseAlert(false), 2500);
    };
    const announceSeqPhase = () => {
        if (seqPhaseStartedRef.current) return;
        seqPhaseStartedRef.current = true;
        setSeqPhaseAlert(true);
        setTimeout(() => setSeqPhaseAlert(false), 3000);
    };

    const trySpawn = () => {
        const pools = wordPoolsRef.current;
        if ((pools.correct.length + pools.wrong.length) === 0) return;

        const caught = wordsCaughtRef.current;
        const bugPhaseUnlocked = caught >= BUG_PHASE_THRESHOLD;
        const wrongChance = bugInjectionChance(caught);

        if (bugPhaseUnlocked && pools.wrong.length > 0) announceBugPhase();

        const progress = getProgress();
        const linesAvailable = (pools.lines || []).length > 0;
        // Any line (solo or grouped) already in flight?
        const anyLineInFlight = fallingWordsRef.current.some((w) => w.isLine);

        if (linesAvailable && progress >= LINE_PHASE_START) announceLinePhase();

        const lineChance = (linesAvailable && progress >= LINE_PHASE_START && !anyLineInFlight)
            ? Math.min(LINE_CHANCE_MAX, (progress - LINE_PHASE_START) * LINE_CHANCE_GROWTH)
            : 0;

        if (Math.random() < lineChance) {
            // ── Line / sequence block spawn ───────────────────────────────────
            const seqAvailable = (pools.sequenceBlocks || []).length > 0;
            const seqChance = seqAvailable && progress >= SEQ_PHASE_START
                ? Math.min(SEQ_CHANCE_MAX, ((progress - SEQ_PHASE_START) / (1 - SEQ_PHASE_START)) * SEQ_CHANCE_MAX)
                : 0;

            if (Math.random() < seqChance) {
                // ── Sequence block ────────────────────────────────────────────
                const tooClose = fallingWordsRef.current.some((w) => w.y < 6);
                if (tooClose) return;

                const block = pools.sequenceBlocks[
                    Math.floor(Math.random() * pools.sequenceBlocks.length)
                ];
                const n = Math.min(block.length, 3);
                const xPos = n === 2 ? [28, 72] : [18, 50, 82];
                const groupId = `g${wordIdCounter.current}`;

                const newLines = block.slice(0, n).map((line, i) => ({
                    id:       wordIdCounter.current++,
                    text:     typeof line === "string" ? line : line.buggy,
                    expected: typeof line === "string" ? line : line.correct,
                    x:        xPos[i],
                    y:        0,
                    isCorrect: typeof line === "string",
                    bugCategory: typeof line === "string" ? null : bugCategoryOf(line),
                    isLine:   true,
                    groupId,
                    seqOrder: i,
                    seqTotal: n,
                }));

                sequenceProgressRef.current[groupId] = 0;
                announceSeqPhase();

                fallingWordsRef.current = [...fallingWordsRef.current, ...newLines];
                return;
            }

            // ── Single line (possibly buggy) ──────────────────────────────────
            const useBuggyLine = bugPhaseUnlocked &&
                (pools.buggyLines || []).length > 0 &&
                Math.random() < BUGGY_LINE_CHANCE;

            let lineText, lineExpected, lineIsCorrect, lineCategory = null;
            if (useBuggyLine) {
                const entry = pools.buggyLines[Math.floor(Math.random() * pools.buggyLines.length)];
                lineText = entry.buggy; lineExpected = entry.correct; lineIsCorrect = false;
                lineCategory = bugCategoryOf(entry);
            } else {
                const ln = pools.lines[Math.floor(Math.random() * pools.lines.length)];
                lineText = ln; lineExpected = ln; lineIsCorrect = true;
            }

            const tooCloseLine = fallingWordsRef.current.some(
                (w) => w.y < 6 && Math.abs(w.x - 50) < 30
            );
            if (tooCloseLine) return;

            fallingWordsRef.current = [
                ...fallingWordsRef.current,
                { id: wordIdCounter.current++, text: lineText, expected: lineExpected,
                  x: 50, y: 0, isCorrect: lineIsCorrect, bugCategory: lineCategory, isLine: true },
            ];
            return;
        }

        // ── Keyword / bug-word spawn ──────────────────────────────────────────
        // During the line phase, progressively suppress keyword spawns so the
        // screen stays readable while lines and sequence blocks are active.
        if (progress >= LINE_PHASE_START) {
            const linePhaseProgress = (progress - LINE_PHASE_START) / (1 - LINE_PHASE_START);
            if (Math.random() < linePhaseProgress * MAX_KEYWORD_SUPPRESSION) return;
        }

        const useWrong = pools.wrong.length > 0 && Math.random() < wrongChance;
        const pool = useWrong ? pools.wrong : pools.correct;
        if (pool.length === 0) return;
        const entry = pool[Math.floor(Math.random() * pool.length)];
        const display  = useWrong ? entry.buggy : entry;
        const expected = useWrong ? entry.correct : entry;

        let x;
        for (let attempt = 0; attempt < 6; attempt++) {
            const candidate = Math.random() * 80 + 5;
            const tooClose = fallingWordsRef.current.some(
                (w) => w.y < 18 && Math.abs(w.x - candidate) < 14
            );
            if (!tooClose) { x = candidate; break; }
        }
        if (x === undefined) return;

        fallingWordsRef.current = [
            ...fallingWordsRef.current,
            {
                id: wordIdCounter.current++, text: display, expected, x, y: 0, isCorrect: !useWrong,
                bugCategory: useWrong ? bugCategoryOf(entry, MISSPELLING_CATEGORY) : null,
            },
        ];
    };

    // Pre/Post-Test: drop every scheduled item whose time has come. The clock is
    // the round's own (pause-aware), so the same item appears at the same moment
    // of the round for every student, whatever they have typed.
    const spawnScheduled = () => {
        const schedule = scheduleRef.current;
        const elapsed = playedMs() / 1000;
        while (scheduleIdxRef.current < schedule.length && schedule[scheduleIdxRef.current].at <= elapsed) {
            const ev = schedule[scheduleIdxRef.current++];
            if (ev.kind === "sequence") {
                const groupId = `g${wordIdCounter.current}`;
                const newLines = ev.lines.map((line, i) => ({
                    id: wordIdCounter.current++,
                    text: line.text,
                    expected: line.expected,
                    x: ev.xs[i],
                    y: 0,
                    isCorrect: line.isCorrect,
                    bugCategory: line.category ?? null,
                    isLine: true,
                    groupId,
                    seqOrder: i,
                    seqTotal: ev.lines.length,
                }));
                sequenceProgressRef.current[groupId] = 0;
                announceLinePhase();
                announceSeqPhase();
                fallingWordsRef.current = [...fallingWordsRef.current, ...newLines];
                continue;
            }
            if (ev.kind === "line") announceLinePhase();
            if (!ev.isCorrect) announceBugPhase();
            fallingWordsRef.current = [
                ...fallingWordsRef.current,
                {
                    id: wordIdCounter.current++, text: ev.text, expected: ev.expected,
                    x: ev.x, y: 0, isCorrect: ev.isCorrect, isLine: ev.kind === "line",
                    bugCategory: ev.category ?? null,
                },
            ];
        }
    };

    // ─── Catch / penalize ─────────────────────────────────────────────────────
    const catchWord = (word) => {
        // Both correct words and squashed bugs award score; bugs get a bonus
        // because the player typed the FIX, not a copy. Full lines scale with
        // length so they meaningfully reward the extra typing.
        const mult = streakMultiplier(streakRef.current);
        let basePoints;
        if (word.isLine) {
            basePoints = basePointsPerWord * 3 + Math.round(word.text.length * 0.8);
        } else if (word.isCorrect) {
            basePoints = basePointsPerWord;
        } else {
            basePoints = basePointsPerWord * 2;
        }
        const points = basePoints * mult;
        setScore((s) => s + points);
        wordsCaughtRef.current += 1;
        if (word.isLine) linesCaughtRef.current += 1;
        if (!word.isCorrect) bugsFixedRef.current += 1;
        // Advance this group's sequence so the next line becomes interactive.
        if (word.groupId != null) {
            const next = (sequenceProgressRef.current[word.groupId] ?? 0) + 1;
            if (next >= word.seqTotal) delete sequenceProgressRef.current[word.groupId];
            else sequenceProgressRef.current[word.groupId] = next;
        }
        streakRef.current += 1;
        setStreak(streakRef.current);
        if (streakRef.current > bestStreakRef.current) {
            bestStreakRef.current = streakRef.current;
            setBestStreak(bestStreakRef.current);
        }
        let popupText;
        let popupColor;
        if (word.isLine) {
            popupText = `📜 LINE CLEAR +${points}${mult > 1 ? ` ×${mult}` : ""}`;
            popupColor = "#A78BFA";
        } else if (word.isCorrect) {
            popupText = `+${points}${mult > 1 ? ` ×${mult}` : ""}`;
            popupColor = "#7BE093";
        } else {
            popupText = `🐛 SQUASHED +${points}`;
            popupColor = "#FFC700";
        }
        pushPopup({ x: word.x, y: word.y, text: popupText, color: popupColor });
        triggerFlash(word.isLine ? "#A78BFA" : word.isCorrect ? "#7BE093" : "#FFC700");
        removeWord(word.id);
    };

    const removeWord = (id) => {
        fallingWordsRef.current = fallingWordsRef.current.filter((w) => w.id !== id);
    };

    const pushPopup = ({ x, y, text, color }) => {
        const p = {
            id: popupIdCounter.current++,
            x,
            y,
            text,
            color,
            createdAt: performance.now(),
        };
        setPopups((arr) => [...arr, p]);
        setTimeout(() => {
            setPopups((arr) => arr.filter((pp) => pp.id !== p.id));
        }, 900);
    };

    const triggerFlash = (color) => {
        setFlash({ color, expiresAt: performance.now() + 250 });
    };

    // ─── Input handling ───────────────────────────────────────────────────────
    // Takes the new typed text, whether the textarea changed, a key arrived
    // while focus was elsewhere, or Backspace erased. A longer text is one
    // keystroke; a shorter one only re-aims the highlight.
    const applyInput = (value) => {
        if (gameOverRef.current || isPausedRef.current) return;
        const prevLen = inputRef.current.length;
        inputRef.current = value;
        setCurrentInput(value);

        const match = value ? matchingWord(fallingWordsRef.current, value, sequenceProgressRef.current) : undefined;
        if (value.length <= prevLen) {
            setActiveWordId(match?.id ?? null);
            return;
        }
        totalCharsRef.current += 1;
        if (!match) {
            setActiveWordId(null);
            return;
        }
        const target = match.expected || match.text;
        if (value[value.length - 1] === target[value.length - 1]) correctCharsRef.current += 1;
        setActiveWordId(match.id);
        if (value === target) {
            catchWord(match);
            inputRef.current = "";
            setCurrentInput("");
            setActiveWordId(null);
        }
    };

    const handleInputChange = (e) => applyInput(e.target.value);

    const flipPause = () => {
        setIsPaused((p) => {
            const next = !p;
            isPausedRef.current = next;
            if (next) pauseStartRef.current = performance.now();
            else if (pauseStartRef.current) {
                pausedAccumRef.current += performance.now() - pauseStartRef.current;
                pauseStartRef.current = 0;
            }
            return next;
        });
    };

    // Keys on the typing input, and, with `stray`, keys pressed while focus
    // was somewhere else on the page, which the textarea never saw and which
    // are typed here instead. Backspace is handled here rather than left to
    // the browser (SDD 10.3), so it erases the same way wherever focus is.
    const handleKeyDown = (e, stray = false) => {
        const { key } = e;
        if (key === "Escape") {
            e.preventDefault();
            flipPause();
        } else if (key === "Backspace") {
            e.preventDefault();
            applyInput(eraseTyped(inputRef.current, e));
        } else if (SWALLOWED_KEYS.has(key)) {
            e.preventDefault();
        } else if (key.length === 1 && (e.ctrlKey || e.metaKey || e.altKey)) {
            e.preventDefault();
        } else if (key.length === 1 && stray) {
            e.preventDefault();
            applyInput(inputRef.current + key);
        }
    };

    useKeystrokeFocusGuard(hiddenInputRef, {
        active: view === "playing" && !!selectedChallenge && !isPaused,
        onFocusLoss: () => { focusLossesRef.current += 1; },
        onStrayKey: (e) => handleKeyDown(e, true),
    });

    // A click in the round (the falling code, the typed-text box, the buttons)
    // still clicks, but leaves focus on the typing input.
    const keepTypingFocus = (e) => e.preventDefault();

    const togglePause = () => {
        flipPause();
        focusInput();
    };

    // Every way back into a round — Play Again, Pick another, the challenge
    // list — is held to the same limits as the mode picker, Practice included
    // now that it has a cap. `mode` is null for an unassessed play, which has
    // no limits.
    const canPlayAnotherRound = () => !mode || canStartMode(GAME.FALLING, mode);

    const handleRestart = () => {
        if (!selectedChallenge || !canPlayAnotherRound()) return;
        startChallenge(selectedChallenge);
    };

    const handleBackToPicker = () => {
        if (animationRef.current) cancelAnimationFrame(animationRef.current);
        setView("picker");
        setSelectedChallenge(null);
    };

    // ─── Animation loop ───────────────────────────────────────────────────────
    useEffect(() => {
        if (view !== "playing") return;
        lastFrameRef.current = performance.now();
        lastSpawnRef.current = performance.now();

        const loop = (now) => {
            if (gameOverRef.current) return;
            const dt = Math.min((now - lastFrameRef.current) / 1000, 0.1);
            lastFrameRef.current = now;

            if (!isPausedRef.current) {
                // Progress-based difficulty ramp: spawns get tighter and the fall
                // rate scales modestly as the round wears on.
                const progress = getProgress();
                const difficultyMul = 1 + progress * DIFFICULTY_FALL_RAMP;

                // Spawn: Pre/Post-Test from the fixed schedule, Practice live.
                const spawnIntervalMs = (SPAWN_INTERVAL_MS / speedRef.current) / difficultyMul;
                if (scheduleRef.current) {
                    spawnScheduled();
                } else if (now - lastSpawnRef.current > spawnIntervalMs) {
                    trySpawn();
                    lastSpawnRef.current = now;
                }

                // Fall + cleanup
                const fallRate = BASE_FALL_RATE * speedRef.current * difficultyMul; // % per second
                const updated = [];
                let livesLostThisFrame = 0;
                for (const w of fallingWordsRef.current) {
                    const wordFallRate = w.isLine ? fallRate * LINE_FALL_MUL : fallRate;
                    const newY = w.y + wordFallRate * dt;
                    if (newY > 100) {
                        // Missed — words and bugs cost a life. Lines also cost a life
                        // because letting a whole line slip is a bigger deal.
                        wordsMissedRef.current += 1;
                        if (w.isLine) linesMissedRef.current += 1;
                        if (!w.isCorrect) {
                            const misses = bugMissesRef.current;
                            const category = w.bugCategory ?? OTHER_BUG;
                            misses[category] = (misses[category] ?? 0) + 1;
                        }
                        streakRef.current = 0;
                        if (useLivesRef.current) {
                            livesLostThisFrame += w.isLine ? 2 : 1;
                        }
                        continue;
                    }
                    updated.push({ ...w, y: newY });
                }
                // Remove sequence-progress entries whose groups are no longer in flight.
                const activeGroups = new Set(updated.filter(w => w.groupId).map(w => w.groupId));
                Object.keys(sequenceProgressRef.current).forEach(gid => {
                    if (!activeGroups.has(gid)) delete sequenceProgressRef.current[gid];
                });

                fallingWordsRef.current = updated;
                setFallingWords(updated);
                if (livesLostThisFrame > 0) {
                    livesRef.current = Math.max(0, livesRef.current - livesLostThisFrame);
                    setLives(livesRef.current);
                    setStreak(0);
                    triggerFlash("#FF6B6B");
                    // A test runs the full timer so every student sees the
                    // whole schedule; only Practice ends when the lives do.
                    if (livesRef.current <= 0 && !scheduleRef.current) {
                        endGame();
                        return;
                    }
                }
            }

            animationRef.current = requestAnimationFrame(loop);
        };
        animationRef.current = requestAnimationFrame(loop);

        return () => {
            if (animationRef.current) cancelAnimationFrame(animationRef.current);
        };
    }, [view, endGame]);

    // ─── Timer countdown (real-time, pause-aware) ────────────────────────────
    useEffect(() => {
        if (view !== "playing") return;
        const interval = setInterval(() => {
            if (gameOverRef.current) return;
            if (isPausedRef.current) return;
            const remaining = Math.max(0, Math.ceil(gameDurationRef.current - playedMs() / 1000));
            setTimeLeft(remaining);
            if (remaining <= 0) {
                endGame();
            }
        }, 200);
        return () => clearInterval(interval);
    }, [view, endGame]);

    // ─── Flash decay ──────────────────────────────────────────────────────────
    useEffect(() => {
        if (!flash) return;
        const t = setTimeout(() => setFlash(null), 250);
        return () => clearTimeout(t);
    }, [flash]);

    // ─── Render: word in game area ────────────────────────────────────────────
    const SEQ_BADGES = ["①", "②", "③"];

    const renderWord = (w) => {
        const isActive = w.id === activeWordId;

        // For sequenced lines, determine locked state by reading the progress ref.
        const isLocked = w.groupId != null &&
            w.seqOrder !== (sequenceProgressRef.current[w.groupId] ?? 0);

        // Color logic:
        //   locked sequence line  → dimmed gray
        //   buggy line            → red (like buggy keywords)
        //   active sequence line  → gold
        //   normal line           → purple
        //   correct keyword       → gold
        //   buggy keyword         → red
        let baseColor;
        if (isLocked) {
            baseColor = "rgba(150,150,160,0.45)";
        } else if (w.isLine && !w.isCorrect) {
            baseColor = "#FF6B6B";
        } else if (w.isLine && w.groupId) {
            baseColor = "#FFD166";
        } else if (w.isLine) {
            baseColor = "#A78BFA";
        } else if (w.isCorrect) {
            baseColor = "#FFC700";
        } else {
            baseColor = "#FF6B6B";
        }

        return (
            <Box
                key={w.id}
                sx={{
                    position: "absolute",
                    left: `${w.x}%`,
                    top: `${w.y}%`,
                    transform: "translate(-50%, -50%)",
                    fontFamily: '"JetBrains Mono", monospace',
                    fontSize: w.isLine
                        ? { xs: "0.82rem", md: "0.97rem" }
                        : { xs: "1rem", md: "1.2rem" },
                    fontWeight: w.isLine ? 700 : w.isCorrect ? 600 : 800,
                    color: baseColor,
                    opacity: isLocked ? 0.55 : 1,
                    textShadow: isLocked
                        ? "none"
                        : w.isLine && !w.isCorrect
                            ? "0 0 12px rgba(255,107,107,0.7), 0 2px 6px rgba(0,0,0,0.7)"
                            : w.isLine
                                ? "0 0 14px rgba(167,139,250,0.6), 0 2px 6px rgba(0,0,0,0.7)"
                                : w.isCorrect
                                    ? "0 2px 8px rgba(0,0,0,0.7)"
                                    : "0 0 12px rgba(255,107,107,0.8), 0 2px 6px rgba(0,0,0,0.7)",
                    whiteSpace: "nowrap",
                    pointerEvents: "none",
                    transition: "opacity 200ms, color 200ms",
                    ...(w.isLine && {
                        position: "absolute",
                        bgcolor: isLocked
                            ? "rgba(80,80,90,0.18)"
                            : w.isCorrect
                                ? (w.groupId ? "rgba(255,209,102,0.1)" : "rgba(167,139,250,0.12)")
                                : "rgba(255,107,107,0.12)",
                        border: isLocked
                            ? "1.5px dashed rgba(150,150,160,0.3)"
                            : w.isCorrect
                                ? (w.groupId ? "1.5px solid rgba(255,209,102,0.55)" : "1.5px dashed rgba(167,139,250,0.55)")
                                : "1.5px dashed rgba(255,107,107,0.6)",
                        borderRadius: 1,
                        px: 1,
                        py: 0.5,
                        maxWidth: "92%",
                    }),
                    ...(isActive && {
                        bgcolor: "rgba(200,69,109,0.25)",
                        border: "2px solid #C8456D",
                        borderRadius: 1,
                        px: 0.75,
                        py: 0.25,
                    }),
                }}
            >
                {/* Sequence order badge */}
                {w.seqTotal != null && (
                    <Box
                        component="span"
                        sx={{
                            position: "absolute",
                            top: -10,
                            right: -4,
                            fontSize: "0.72rem",
                            fontFamily: "sans-serif",
                            color: isLocked ? "rgba(150,150,160,0.5)" : "#FFD166",
                            textShadow: "none",
                            userSelect: "none",
                        }}
                    >
                        {SEQ_BADGES[w.seqOrder] ?? `(${w.seqOrder + 1})`}
                    </Box>
                )}

                {/* Character-by-character highlight when this word is active */}
                {isActive
                    ? (w.expected || w.text).split("").map((ch, i) => (
                          <Box
                              component="span"
                              key={i}
                              sx={{
                                  color:
                                      currentInput[i] === ch ? "#7BE093"
                                          : currentInput[i] !== undefined ? "#FF6B6B"
                                              : baseColor,
                              }}
                          >
                              {ch}
                          </Box>
                      ))
                    : w.text}
            </Box>
        );
    };

    // ─── Render: picker view ─────────────────────────────────────────────────
    const renderPicker = () => (
        <Stack spacing={3}>
            <Card>
                <CardContent sx={{ p: { xs: 3, md: 4 } }}>
                    <Stack spacing={2}>
                        <Box sx={{ color: "primary.main", display: "flex", alignItems: "center", gap: 1 }}>
                            <CloudDownloadIcon fontSize="large" />
                        </Box>
                        <Typography variant="h4" sx={{ color: "text.primary" }}>
                            Falling <Box component="span" sx={gradientText}>Code</Box>
                        </Typography>
                        <Typography variant="body1" sx={{ color: "text.secondary" }}>
                            Type the keywords before they hit the ground. Some words are traps — don't type those, or you'll lose a life.
                        </Typography>
                    </Stack>
                </CardContent>
            </Card>

            <Card>
                <CardContent sx={{ p: { xs: 2, md: 3 } }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                        <Typography variant="h6" sx={{ color: "text.primary" }}>
                            Choose a challenge
                        </Typography>
                        <Button size="small" onClick={backToModePicker}>Change mode</Button>
                    </Stack>
                    {challengesLoading && (
                        <Box sx={{ textAlign: "center", py: 4 }}>
                            <CircularProgress color="primary" />
                        </Box>
                    )}
                    {challengesError && <Alert severity="error">{challengesError}</Alert>}
                    {!challengesLoading && !challengesError && availableChallenges.length === 0 && (
                        <Typography sx={{ color: "text.secondary", textAlign: "center", py: 4 }}>
                            No challenges available yet. Ask your teacher to create one.
                        </Typography>
                    )}
                    <Stack spacing={1}>
                        {availableChallenges.map((c) => {
                            const id = c.challengeId || c.id;
                            const pb = loadPB(id);
                            return (
                                <Box
                                    key={id}
                                    onClick={() => { if (canPlayAnotherRound()) startChallenge(c); }}
                                    sx={{
                                        p: 2,
                                        borderRadius: 2,
                                        border: "1.5px solid",
                                        borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
                                        cursor: "pointer",
                                        transition: "all 150ms",
                                        "&:hover": {
                                            borderColor: "primary.main",
                                            bgcolor: "rgba(200,69,109,0.06)",
                                            transform: "translateX(4px)",
                                        },
                                    }}
                                >
                                    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                                        <Box>
                                            <Typography sx={{ color: "text.primary", fontWeight: 700 }}>
                                                {c.title || c.name || `Challenge #${id}`}
                                            </Typography>
                                            <Typography variant="body2" sx={{ color: "text.secondary" }}>
                                                {(c.words?.length || 0)} words · {(c.testTimer || c.duration || 60)}s · speed {c.speed || 1}×
                                                {c.maxLives ? ` · ${c.maxLives} ❤` : " · no lives"}
                                            </Typography>
                                        </Box>
                                        {pb && (
                                            <Chip
                                                icon={<EmojiEventsIcon sx={{ fontSize: 14, color: "#FFC700 !important" }} />}
                                                label={pb.score}
                                                size="small"
                                                sx={{
                                                    bgcolor: "rgba(255,199,0,0.15)",
                                                    color: "warning.main",
                                                    border: "1.5px solid",
                                                    borderColor: "warning.main",
                                                    fontWeight: 700,
                                                }}
                                            />
                                        )}
                                    </Stack>
                                </Box>
                            );
                        })}
                    </Stack>
                </CardContent>
            </Card>
        </Stack>
    );

    // ─── Render: playing view ────────────────────────────────────────────────
    const renderPlaying = () => (
        <Stack spacing={3} onMouseDown={keepTypingFocus}>
            {/* Top stat bar */}
            <Box
                sx={{
                    display: "grid",
                    gap: 2,
                    gridTemplateColumns: { xs: "repeat(3, 1fr)", md: "repeat(5, 1fr)" },
                }}
            >
                <Card>
                    <CardContent sx={{ p: 1.5, textAlign: "center" }}>
                        <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700 }}>Time</Typography>
                        <Typography variant="h5" sx={{ color: timeLeft <= 10 ? "#FF6B6B" : "#C8456D", lineHeight: 1, mt: 0.5 }}>
                            {timeLeft}s
                        </Typography>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent sx={{ p: 1.5, textAlign: "center" }}>
                        <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700 }}>Score</Typography>
                        <Typography variant="h5" sx={{ color: "#FFC700", lineHeight: 1, mt: 0.5 }}>{score}</Typography>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent sx={{ p: 1.5, textAlign: "center" }}>
                        <Stack direction="row" alignItems="center" justifyContent="center" spacing={0.5}>
                            <LocalFireDepartmentIcon sx={{ color: streak > 0 ? "#FF6B35" : "text.secondary", fontSize: 18 }} />
                            <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700 }}>Streak</Typography>
                        </Stack>
                        <Typography variant="h5" sx={{ color: streak > 0 ? "#FF6B35" : "text.primary", lineHeight: 1, mt: 0.5 }}>
                            {streak} {streakMultiplier(streak) > 1 && <Box component="span" sx={{ fontSize: "0.7em", color: "warning.main" }}>×{streakMultiplier(streak)}</Box>}
                        </Typography>
                    </CardContent>
                </Card>
                {useLives && (
                    <Card>
                        <CardContent sx={{ p: 1.5, textAlign: "center" }}>
                            <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700 }}>Lives</Typography>
                            <Stack direction="row" justifyContent="center" spacing={0.25} sx={{ mt: 0.5 }}>
                                {Array.from({ length: maxLives }, (_, i) =>
                                    i < lives ? (
                                        <FavoriteIcon key={i} sx={{ color: "#FF6B6B", fontSize: 22 }} />
                                    ) : (
                                        <FavoriteBorderIcon key={i} sx={{ color: "text.secondary", fontSize: 22 }} />
                                    )
                                )}
                            </Stack>
                            {fixedTest && lives <= 0 && (
                                <Typography variant="caption" sx={{ display: "block", mt: 0.5, color: "text.secondary" }}>
                                    Out of lives — the test keeps going until time runs out.
                                </Typography>
                            )}
                        </CardContent>
                    </Card>
                )}
                <Card sx={{ display: { xs: useLives ? "none" : "block", md: "block" } }}>
                    <CardContent sx={{ p: 1.5, textAlign: "center" }}>
                        <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700 }}>Best</Typography>
                        <Typography variant="h5" sx={{ color: "warning.main", lineHeight: 1, mt: 0.5 }}>
                            {personalBest ? personalBest.score : "—"}
                        </Typography>
                    </CardContent>
                </Card>
            </Box>

            {/* Game area */}
            <Box
                onClick={focusInput}
                sx={{
                    position: "relative",
                    width: "100%",
                    height: { xs: 480, md: GAME_HEIGHT_BASE },
                    overflow: "hidden",
                    borderRadius: 3,
                    border: "2px solid",
                    borderColor: "primary.main",
                    background: isDark
                        ? "radial-gradient(ellipse at top, #1A1A2E 0%, #0A0A14 100%)"
                        : "radial-gradient(ellipse at top, #2A1A3E 0%, #0F0820 100%)",
                    boxShadow: flash
                        ? `inset 0 0 60px ${flash.color}66`
                        : "inset 0 0 40px rgba(0,0,0,0.4)",
                    transition: "box-shadow 150ms",
                    cursor: "text",
                }}
            >
                {/* Decorative grid lines */}
                <Box
                    sx={{
                        position: "absolute",
                        inset: 0,
                        backgroundImage:
                            "linear-gradient(rgba(200,69,109,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,199,0,0.04) 1px, transparent 1px)",
                        backgroundSize: "32px 32px",
                        pointerEvents: "none",
                    }}
                />

                {/* Pause overlay */}
                {isPaused && (
                    <Box
                        sx={{
                            position: "absolute",
                            inset: 0,
                            bgcolor: "rgba(0,0,0,0.75)",
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            zIndex: 10,
                            gap: 2,
                        }}
                    >
                        <Typography variant="h2" sx={{ color: "#FFC700" }}>
                            <Box component="span" sx={gradientText}>PAUSED</Box>
                        </Typography>
                        <Typography variant="body2" sx={{ color: "text.secondary" }}>
                            Press Esc or click Resume to continue
                        </Typography>
                        <Button variant="contained" color="primary" startIcon={<PlayArrowIcon />} onClick={togglePause}>
                            Resume
                        </Button>
                    </Box>
                )}

                {/* Falling words */}
                {fallingWords.map(renderWord)}

                {/* Bug Bash phase activation alert */}
                {bugPhaseAlert && (
                    <Box
                        sx={{
                            position: "absolute",
                            top: "30%",
                            left: "50%",
                            transform: "translate(-50%, -50%)",
                            px: 4,
                            py: 2,
                            borderRadius: 2,
                            bgcolor: "rgba(239,68,68,0.92)",
                            color: "#fff",
                            fontFamily: '"Pixelify Sans", sans-serif',
                            fontSize: "2rem",
                            fontWeight: 800,
                            textAlign: "center",
                            boxShadow: "0 0 24px rgba(239,68,68,0.6)",
                            pointerEvents: "none",
                            animation: "fp-bug-warn 2500ms ease-out forwards",
                            "@keyframes fp-bug-warn": {
                                "0%": { opacity: 0, transform: "translate(-50%, -50%) scale(0.6)" },
                                "15%": { opacity: 1, transform: "translate(-50%, -50%) scale(1.1)" },
                                "30%": { transform: "translate(-50%, -50%) scale(1)" },
                                "85%": { opacity: 1 },
                                "100%": { opacity: 0 },
                            },
                            zIndex: 10,
                        }}
                    >
                        🐛 BUGS INCOMING!
                        <Box sx={{ fontSize: "0.9rem", fontWeight: 400, mt: 0.5 }}>
                            Red words are bugs — type the CORRECT syntax to squash them
                        </Box>
                    </Box>
                )}

                {/* Line phase activation alert — difficulty ramps up, full lines drop now */}
                {linePhaseAlert && (
                    <Box
                        sx={{
                            position: "absolute",
                            top: "30%",
                            left: "50%",
                            transform: "translate(-50%, -50%)",
                            px: 4,
                            py: 2,
                            borderRadius: 2,
                            bgcolor: "rgba(167,139,250,0.92)",
                            color: "#fff",
                            fontFamily: '"Pixelify Sans", sans-serif',
                            fontSize: "2rem",
                            fontWeight: 800,
                            textAlign: "center",
                            boxShadow: "0 0 24px rgba(167,139,250,0.6)",
                            pointerEvents: "none",
                            animation: "fp-line-warn 2500ms ease-out forwards",
                            "@keyframes fp-line-warn": {
                                "0%": { opacity: 0, transform: "translate(-50%, -50%) scale(0.6)" },
                                "15%": { opacity: 1, transform: "translate(-50%, -50%) scale(1.1)" },
                                "30%": { transform: "translate(-50%, -50%) scale(1)" },
                                "85%": { opacity: 1 },
                                "100%": { opacity: 0 },
                            },
                            zIndex: 10,
                        }}
                    >
                        📜 LINES INCOMING!
                        <Box sx={{ fontSize: "0.9rem", fontWeight: 400, mt: 0.5 }}>
                            Full lines of code now drop — type them all to clear, double life cost if missed
                        </Box>
                    </Box>
                )}

                {/* Sequence block phase alert */}
                {seqPhaseAlert && (
                    <Box
                        sx={{
                            position: "absolute",
                            top: "30%",
                            left: "50%",
                            transform: "translate(-50%, -50%)",
                            px: 4,
                            py: 2,
                            borderRadius: 2,
                            bgcolor: "rgba(255,209,102,0.92)",
                            color: "#1a1a2e",
                            fontFamily: '"Pixelify Sans", sans-serif',
                            fontSize: "2rem",
                            fontWeight: 800,
                            textAlign: "center",
                            boxShadow: "0 0 24px rgba(255,209,102,0.7)",
                            pointerEvents: "none",
                            animation: "fp-seq-warn 3000ms ease-out forwards",
                            "@keyframes fp-seq-warn": {
                                "0%":   { opacity: 0, transform: "translate(-50%, -50%) scale(0.6)" },
                                "15%":  { opacity: 1, transform: "translate(-50%, -50%) scale(1.1)" },
                                "30%":  { transform: "translate(-50%, -50%) scale(1)" },
                                "85%":  { opacity: 1 },
                                "100%": { opacity: 0 },
                            },
                            zIndex: 10,
                        }}
                    >
                        ①②③ SEQUENCE DROP!
                        <Box sx={{ fontSize: "0.9rem", fontWeight: 400, mt: 0.5 }}>
                            Multiple lines — type them in order ①②③ to clear
                        </Box>
                    </Box>
                )}

                {/* Popups */}
                {popups.map((p) => (
                    <Box
                        key={p.id}
                        sx={{
                            position: "absolute",
                            left: `${p.x}%`,
                            top: `${p.y}%`,
                            transform: "translate(-50%, -50%)",
                            color: p.color,
                            fontFamily: '"Pixelify Sans", sans-serif',
                            fontWeight: 800,
                            fontSize: "1.4rem",
                            pointerEvents: "none",
                            textShadow: "0 2px 8px rgba(0,0,0,0.8)",
                            animation: "fp-rise 900ms ease-out forwards",
                            "@keyframes fp-rise": {
                                "0%": { opacity: 1, transform: "translate(-50%, -50%) scale(1)" },
                                "100%": { opacity: 0, transform: "translate(-50%, -180%) scale(1.3)" },
                            },
                        }}
                    >
                        {p.text}
                    </Box>
                ))}
            </Box>

            {/* Hidden input */}
            <textarea
                ref={hiddenInputRef}
                value={currentInput}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Typing input"
                style={{
                    position: "absolute",
                    opacity: 0,
                    pointerEvents: "none",
                    width: 1,
                    height: 1,
                    border: 0,
                    padding: 0,
                    resize: "none",
                }}
            />

            {/* Visible input indicator + controls */}
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems="center" justifyContent="space-between">
                {/* Looks like a text field, so players click it to start typing.
                    It only displays currentInput — the real input is the hidden
                    textarea — so without this handler a click landed on a dead
                    element and blurred the textarea, leaving the player unable
                    to type at all. */}
                <Box
                    onClick={focusInput}
                    sx={{
                        flexGrow: 1,
                        minHeight: 48,
                        bgcolor: isDark ? "#1A1A2E" : "#FFF",
                        border: "2px solid",
                        borderColor: currentInput ? "primary.main" : isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
                        borderRadius: 2,
                        px: 2,
                        py: 1.5,
                        fontFamily: '"JetBrains Mono", monospace',
                        fontSize: "1.1rem",
                        color: "text.primary",
                        width: "100%",
                        cursor: "text",
                    }}
                >
                    {currentInput || (
                        <Box component="span" sx={{ color: "text.secondary", fontStyle: "italic" }}>
                            Start typing…
                        </Box>
                    )}
                </Box>
                <Stack direction="row" spacing={1}>
                    <Tooltip title={isPaused ? "Resume (Esc)" : "Pause (Esc)"}>
                        <IconButton onClick={togglePause} color="primary" sx={{ border: "1.5px solid", borderColor: "primary.main" }}>
                            {isPaused ? <PlayArrowIcon /> : <PauseIcon />}
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Restart">
                        <IconButton onClick={handleRestart} color="primary" sx={{ border: "1.5px solid", borderColor: "primary.main" }}>
                            <RestartAltIcon />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Back to picker">
                        <IconButton onClick={handleBackToPicker} sx={{ border: "1.5px solid", borderColor: "text.secondary", color: "text.secondary" }}>
                            <ArrowBackIcon />
                        </IconButton>
                    </Tooltip>
                </Stack>
            </Stack>
        </Stack>
    );

    // ─── Render: game over view ──────────────────────────────────────────────
    const renderGameOver = () => {
        if (!finalStats) return null;
        const stars = finalStats.score >= 200 ? 3 : finalStats.score >= 100 ? 2 : 1;
        return (
            <Card>
                <CardContent sx={{ p: { xs: 3, md: 4 } }}>
                    <Stack spacing={3} alignItems="center" textAlign="center">
                        <Typography variant="h2" sx={{ color: "warning.main", fontSize: { xs: "2.5rem", md: "3.5rem" }, letterSpacing: 8 }}>
                            {"★".repeat(stars)}{"☆".repeat(3 - stars)}
                        </Typography>
                        <Typography variant="h4" sx={{ color: "text.primary" }}>
                            {finalStats.score >= 200 ? (
                                <>Out<Box component="span" sx={gradientText}>standing!</Box></>
                            ) : finalStats.score >= 100 ? (
                                <>Nice <Box component="span" sx={gradientText}>run!</Box></>
                            ) : (
                                <>Keep <Box component="span" sx={gradientText}>training!</Box></>
                            )}
                        </Typography>

                        {(() => {
                            if (!mode) return null;
                            const totalSeen = finalStats.wordsCaught + finalStats.wordsMissed;
                            const percent = totalSeen === 0 ? 0 : Math.round((finalStats.wordsCaught / totalSeen) * 100);
                            const remark = getRemark(percent);
                            return (
                                <Alert
                                    severity={remark.tone}
                                    icon={false}
                                    sx={{
                                        mx: "auto", maxWidth: 520,
                                        "& .MuiAlert-message": { fontWeight: 700, fontSize: "1.05rem" },
                                    }}
                                >
                                    {remark.text}
                                </Alert>
                            );
                        })()}

                        {(() => {
                            if (!mode) return null;
                            const hl = getHighLow(GAME.FALLING, mode);
                            if (hl.count < 2) return null;
                            return (
                                <Stack direction="row" spacing={1.5} justifyContent="center" sx={{ flexWrap: "wrap" }}>
                                    <Chip
                                        icon={<EmojiEventsIcon sx={{ color: "#FFC700 !important" }} />}
                                        label={`Highest ${hl.highest}`}
                                        variant="outlined" color="primary"
                                    />
                                    <Chip label={`Lowest ${hl.lowest}`} variant="outlined" />
                                    <Chip label={`Attempt ${hl.count}`} variant="outlined" />
                                </Stack>
                            );
                        })()}

                        {finalStats.isNewBest && (
                            <Chip
                                icon={<EmojiEventsIcon sx={{ color: "#FFC700 !important" }} />}
                                label="NEW PERSONAL BEST"
                                sx={{
                                    bgcolor: "rgba(255,199,0,0.15)",
                                    color: "warning.main",
                                    border: "1.5px solid",
                                    borderColor: "warning.main",
                                    fontWeight: 700,
                                }}
                            />
                        )}

                        <Box
                            sx={{
                                display: "grid",
                                gap: 2,
                                width: "100%",
                                gridTemplateColumns: { xs: "repeat(2, 1fr)", md: "repeat(4, 1fr)" },
                            }}
                        >
                            {[
                                { label: "Score", value: finalStats.score, color: "#C8456D" },
                                { label: "WPM", value: finalStats.wpm, color: "#FFC700" },
                                { label: "Accuracy", value: `${finalStats.accuracy}%`, color: "#E78AAC" },
                                { label: "Best Streak", value: finalStats.bestStreak, color: "#FF6B35" },
                                { label: "Caught", value: finalStats.wordsCaught, color: "#7BE093" },
                                { label: "Missed", value: finalStats.wordsMissed, color: "#9B2E54" },
                                { label: "Lines Cleared", value: finalStats.linesCaught, color: "#A78BFA" },
                                { label: "Bugs Fixed", value: finalStats.bugsFixed, color: "#FFC700" },
                                { label: "Prev Best", value: personalBest?.score ?? "—", color: "#7C2D54" },
                            ].map((s) => (
                                <Box key={s.label} sx={{ textAlign: "center" }}>
                                    <Typography variant="overline" sx={{ color: "text.secondary", fontWeight: 700 }}>
                                        {s.label}
                                    </Typography>
                                    <Typography variant="h5" sx={{ color: s.color, lineHeight: 1, mt: 0.5 }}>
                                        {s.value}
                                    </Typography>
                                </Box>
                            ))}
                        </Box>

                        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                            <Button
                                variant="outlined" color="primary" size="large"
                                startIcon={<RestartAltIcon />}
                                onClick={handleRestart}
                                disabled={!canPlayAnotherRound()}
                            >
                                Play Again
                            </Button>
                            {/* Choosing a different challenge (difficulty) is Practice-only;
                                Pre/Post-Tests use a sealed, standardized challenge. */}
                            {mode === MODE.PRACTICE && canPlayAnotherRound() && (
                                <Button variant="text" color="primary" size="large" onClick={handleBackToPicker}>
                                    Pick another
                                </Button>
                            )}
                            <Button variant="text" color="primary" size="large" onClick={backToModePicker}>
                                Change mode
                            </Button>
                            <Button
                                variant="outlined"
                                color="success"
                                size="large"
                                startIcon={<BoltIcon />}
                                onClick={() => navigate("/my-stats")}
                            >
                                View My Stats
                            </Button>
                        </Stack>
                        {nextStepMessage(GAME.FALLING, mode) && (
                            <Typography variant="caption" sx={{ display: "block", color: "text.secondary" }}>
                                {nextStepMessage(GAME.FALLING, mode)}
                            </Typography>
                        )}
                    </Stack>
                </CardContent>
            </Card>
        );
    };

    return (
        <Box sx={{ bgcolor: "background.default", minHeight: "100vh", position: "relative", overflow: "hidden" }}>
            <Box
                sx={{
                    position: "absolute",
                    top: -160,
                    right: -160,
                    width: 420,
                    height: 420,
                    borderRadius: "50%",
                    background: "radial-gradient(circle, #C8456D 0%, transparent 70%)",
                    opacity: isDark ? 0.22 : 0.14,
                    filter: "blur(28px)",
                    pointerEvents: "none",
                }}
            />
            <Box
                sx={{
                    position: "absolute",
                    bottom: -200,
                    left: -200,
                    width: 480,
                    height: 480,
                    borderRadius: "50%",
                    background: "radial-gradient(circle, #FFC700 0%, transparent 70%)",
                    opacity: isDark ? 0.16 : 0.10,
                    filter: "blur(32px)",
                    pointerEvents: "none",
                }}
            />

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

            <Box sx={{ position: "relative", zIndex: 1, maxWidth: 1100, mx: "auto", px: { xs: 2, md: 4 }, py: { xs: 4, md: 6 } }}>
                <Stack spacing={1} sx={{ mb: 4 }}>
                    <Stack direction="row" spacing={1.5} alignItems="center">
                        <Typography variant="overline" sx={{ color: "primary.main", fontWeight: 700, letterSpacing: 2 }}>
                            Falling Code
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
                    <Typography variant="h3" sx={{ color: "text.primary" }}>
                        Catch the <Box component="span" sx={gradientText}>keywords</Box>
                    </Typography>
                </Stack>

                {view === "mode" && (
                    <ModePickerCard
                        game={GAME.FALLING}
                        onPick={onPickMode}
                        title="Falling Code — pick a mode"
                        subtitle="Practice has a wider, easier word pool and 5 lives. Pre/Post-Test use a sealed bank, 3 lives and a 60-second timer, and drop the same items at the same moments for everyone. A test always runs the full 60 seconds, even if your lives run out."
                        ready={!bugTemplates.loading}
                    />
                )}
                {view === "picker" && renderPicker()}
                {view === "playing" && selectedChallenge && renderPlaying()}
                {view === "gameover" && renderGameOver()}
            </Box>
        </Box>
    );
};

export default FallingTypingTest;
