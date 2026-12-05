// Plays a Translation class challenge against the server (SRS T3.1): read the
// English, type the C. The page never holds the teacher's answers. The server
// times each question from when it is first shown and checks each answer, so a
// reload picks the round up where it was, with that question's clock still running.
// Copy and paste are blocked as in the game, so the answer is typed.

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, LinearProgress, Stack, Typography, useTheme } from '@mui/material';
import AnswerFeedback from '../../translation-terminal/components/AnswerFeedback';
import { challengeRoundsApi } from '../data/challengeRoundsApi';

// The server refuses anything longer.
export const MAX_ANSWER_LENGTH = 500;
const TICK_MS = 100;

const resultOf = (reply) => ({ correct: reply.isCorrect, timedOut: reply.timedOut, points: reply.points ?? 0 });

function RoundProblem({ problem }) {
    return (
        <Alert
            severity="error"
            sx={{ mt: 2 }}
            action={problem.retry && <Button color="inherit" size="small" onClick={problem.retry}>Try again</Button>}
        >
            {problem.message}
        </Alert>
    );
}

/** onFinish({ summary, results, questions }) once the server has checked the last answer. */
export default function TranslationRound({ challengeId, onFinish, api = challengeRoundsApi }) {
    const theme = useTheme();
    const isDark = theme.palette.mode === 'dark';

    const [round, setRound] = useState(null);
    const [position, setPosition] = useState(0);
    const [score, setScore] = useState(0);
    // starting → showing (the server notes the question) → answering → checking
    // → feedback (after a wrong answer) → the next question, or done.
    const [phase, setPhase] = useState('starting');
    const [timeLeft, setTimeLeft] = useState(0);
    const [answer, setAnswer] = useState('');
    const [lastRight, setLastRight] = useState(null);
    const [feedback, setFeedback] = useState(null);
    const [problem, setProblem] = useState(null);
    const [pasteBlocked, setPasteBlocked] = useState(false);

    const phaseRef = useRef('starting');
    const roundRef = useRef(null);
    const resultsRef = useRef([]);
    const answerRef = useRef('');
    const deadlineRef = useRef(0);
    const afterFeedbackRef = useRef(null);
    const submitRef = useRef(null);
    const alive = useRef(true);
    const inputRef = useRef(null);
    const pasteHint = useRef(null);

    const moveTo = (next) => {
        phaseRef.current = next;
        setPhase(next);
    };
    const fail = (error, retry) => setProblem({ message: error.message, retry: error.retryable ? retry : null });
    const typeAnswer = (text) => {
        answerRef.current = text;
        setAnswer(text);
    };

    // Puts a question on screen once the server has noted it, so the server's
    // clock starts no later than the student's.
    const present = async (pos) => {
        const question = roundRef.current.questions[pos];
        if (!question) {
            setProblem({ message: 'This round is out of step. Reload the page to pick it up again.', retry: null });
            return;
        }
        setPosition(pos);
        typeAnswer('');
        setFeedback(null);
        setProblem(null);
        setTimeLeft(question.timeLimitSeconds);
        moveTo('showing');
        let shown;
        try {
            shown = await api.showQuestion(challengeId, roundRef.current.attemptId, pos);
        } catch (e) {
            if (alive.current) fail(e, () => present(pos));
            return;
        }
        if (!alive.current) return;
        const millisLeft = Math.max(0, shown.millisLeft ?? 0);
        deadlineRef.current = Date.now() + millisLeft;
        setTimeLeft(millisLeft / 1000);
        moveTo('answering');
    };

    // Starts a round, or picks up the unfinished one at the first unanswered question.
    const begin = async () => {
        setProblem(null);
        let started;
        try {
            started = await api.startRound(challengeId);
        } catch (e) {
            if (alive.current) fail(e, begin);
            return;
        }
        // In development React mounts twice; the server hands both calls the same round.
        if (!alive.current || roundRef.current) return;
        roundRef.current = started;
        // In order of position, as the server lists them.
        const answered = started.answered || [];
        resultsRef.current = answered.map((a) => ({ correct: a.isCorrect, timedOut: a.timedOut, points: a.points ?? 0 }));
        setScore(started.score ?? 0);
        setRound(started);
        present(answered.length);
    };

    useEffect(() => {
        alive.current = true;
        begin();
        return () => {
            alive.current = false;
            clearTimeout(pasteHint.current);
        };
        // Runs once per round: the page remounts this component for the next one.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (phase === 'answering') inputRef.current?.focus();
    }, [phase, position]);

    // Counts down to a deadline rather than by ticks, so a tab the browser slows
    // down can't stretch the time. Runs only while the student can type.
    useEffect(() => {
        if (phase !== 'answering') return undefined;
        const timer = setInterval(() => {
            const left = Math.max(0, deadlineRef.current - Date.now());
            setTimeLeft(left / 1000);
            if (left <= 0) submitRef.current(true);
        }, TICK_MS);
        return () => clearInterval(timer);
    }, [phase]);

    const settle = (pos, typed, reply) => {
        const results = [...resultsRef.current];
        results[pos] = resultOf(reply);
        resultsRef.current = results;
        setScore((s) => s + (reply.points ?? 0));
        const next = reply.finished
            ? () => {
                moveTo('done');
                onFinish({ summary: reply.summary, results: resultsRef.current, questions: roundRef.current.questions });
            }
            : () => present(pos + 1);
        if (reply.isCorrect) {
            setLastRight({ seq: pos + 1, points: reply.points ?? 0 });
            next();
            return;
        }
        setLastRight(null);
        afterFeedbackRef.current = next;
        setFeedback({
            answer: typed,
            text: reply.feedbackText || (reply.timedOut ? "Time's up." : 'Not quite.'),
            token: reply.mismatchedTokens?.[0] || null,
        });
        moveTo('feedback');
    };

    // Sends the answer on screen, or what was typed when the time ran out.
    const submit = async (timedOut = false) => {
        if (phaseRef.current !== 'answering') return;
        const typed = answerRef.current;
        if (!timedOut && !typed.trim()) return;
        moveTo('checking');
        const pos = position;
        const { attemptId } = roundRef.current;
        const send = async () => {
            setProblem(null);
            let reply;
            try {
                reply = await api.checkAnswer(challengeId, attemptId, pos, typed, timedOut);
            } catch (e) {
                if (alive.current) fail(e, send);
                return;
            }
            if (alive.current) settle(pos, typed, reply);
        };
        await send();
    };
    submitRef.current = submit;

    const continueAfterFeedback = () => {
        const next = afterFeedbackRef.current;
        afterFeedbackRef.current = null;
        next?.();
    };

    const blockClipboard = (e) => {
        e.preventDefault();
        setPasteBlocked(true);
        clearTimeout(pasteHint.current);
        pasteHint.current = setTimeout(() => setPasteBlocked(false), 2500);
    };

    const onKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit(false);
        }
    };

    if (!round) {
        return problem ? <RoundProblem problem={problem} /> : (
            <Box>
                <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>Starting your round…</Typography>
                <LinearProgress />
            </Box>
        );
    }

    const question = round.questions[position];
    const limit = question?.timeLimitSeconds || 1;
    const canType = phase === 'answering';

    return (
        <Card>
            <CardContent>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1} sx={{ mb: 2 }}>
                    <Typography variant="overline" sx={{ color: 'text.secondary' }}>
                        Question {position + 1} / {round.questions.length}
                    </Typography>
                    <Stack direction="row" spacing={1} alignItems="center">
                        {lastRight && (
                            <Typography key={lastRight.seq} role="status" variant="body2" sx={{ color: '#3ecf6a', fontWeight: 700 }}>
                                Question {lastRight.seq}: Correct! +{lastRight.points}
                            </Typography>
                        )}
                        <Chip size="small" label={`Score ${score}`} color="primary" />
                        <Chip size="small" label={`Time ${timeLeft.toFixed(1)}s`} color="warning" />
                    </Stack>
                </Stack>
                <LinearProgress
                    variant="determinate"
                    value={Math.min(100, (timeLeft / limit) * 100)}
                    color={timeLeft < 4 ? 'error' : 'primary'}
                    sx={{ mb: 2, height: 4, borderRadius: 2 }}
                />
                <Typography variant="overline" sx={{ color: 'text.secondary' }}>Write this in C</Typography>
                {phase === 'showing' ? (
                    <Typography variant="h6" sx={{ mb: 2, color: 'text.secondary' }}>Loading the question…</Typography>
                ) : (
                    <Typography variant="h6" sx={{ mb: 2, whiteSpace: 'pre-wrap' }}>{question?.prompt}</Typography>
                )}
                <Box
                    component="textarea"
                    ref={inputRef}
                    aria-label="Your C code"
                    value={answer}
                    disabled={!canType}
                    maxLength={MAX_ANSWER_LENGTH}
                    onChange={(e) => typeAnswer(e.target.value)}
                    onKeyDown={onKeyDown}
                    onPaste={blockClipboard}
                    onDrop={blockClipboard}
                    onCopy={blockClipboard}
                    onCut={blockClipboard}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="Type the C code here, then press Enter…"
                    sx={{
                        width: '100%', minHeight: 80, p: 1.5, boxSizing: 'border-box',
                        fontFamily: "'JetBrains Mono', monospace", fontSize: 15, lineHeight: 1.5,
                        border: '2px solid', borderColor: isDark ? '#2a2a3e' : '#d0d0e0', borderRadius: 1.5,
                        bgcolor: isDark ? '#0F0F1E' : '#fff', color: isDark ? '#fff' : '#1a1a2e',
                        outline: 'none', resize: 'vertical', opacity: canType ? 1 : 0.7,
                        '&:focus': { borderColor: 'primary.main' },
                    }}
                />
                {feedback ? (
                    <AnswerFeedback
                        answer={feedback.answer} text={feedback.text} token={feedback.token}
                        onContinue={continueAfterFeedback}
                    />
                ) : (
                    <Stack direction="row" spacing={2} justifyContent="space-between" alignItems="center" sx={{ mt: 2 }}>
                        <Typography variant="caption" sx={{ color: pasteBlocked ? 'error.main' : 'text.secondary' }}>
                            {pasteBlocked
                                ? 'Copy and paste are turned off. Type your answer.'
                                : phase === 'checking'
                                    ? 'Checking your answer…'
                                    : 'Spacing and line breaks don\'t matter. Shift+Enter starts a new line.'}
                        </Typography>
                        <Button variant="contained" onClick={() => submit(false)} disabled={!canType || !answer.trim()} sx={{ flexShrink: 0 }}>
                            Submit
                        </Button>
                    </Stack>
                )}
                {problem && <RoundProblem problem={problem} />}
            </CardContent>
        </Card>
    );
}
