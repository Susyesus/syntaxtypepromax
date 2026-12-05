import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import TranslationRound, { MAX_ANSWER_LENGTH } from './TranslationRound';
import { RoundError } from '../data/challengeRoundsApi';

const questions = [
    { position: 0, prompt: 'Declare an int x set to 1.', topic: 'variables', difficulty: 'easy', timeLimitSeconds: 20 },
    { position: 1, prompt: 'Add 2 to x.', topic: null, difficulty: 'medium', timeLimitSeconds: 20 },
];
const newRound = (over = {}) => ({
    attemptId: 9, challengeId: 12, resumed: false, questions, answered: [], score: 0,
    attemptsUsed: 1, attemptsRemaining: 2, ...over,
});
const summary = { score: 145, correctCount: 1, totalCount: 2, accuracy: 50, durationSeconds: 12, attemptsUsed: 1, attemptsRemaining: 2 };
const right = (points, over = {}) => ({
    isCorrect: true, timedOut: false, feedbackText: null, mismatchedTokens: [], points, finished: false, summary: null, ...over,
});
const wrong = (over = {}) => ({
    isCorrect: false, timedOut: false, feedbackText: "Expected ';' here.",
    mismatchedTokens: [{ index: 3, start: 9, end: 9, found: '', expected: ';' }],
    points: 0, finished: false, summary: null, ...over,
});

function fakeApi({ start = newRound(), millisLeft = 20000, checks = [] } = {}) {
    const api = {
        startRound: jest.fn().mockResolvedValue(start),
        showQuestion: jest.fn((challengeId, attemptId, position) => Promise.resolve({ position, millisLeft })),
        checkAnswer: jest.fn(),
    };
    checks.forEach((c) => (c instanceof Error
        ? api.checkAnswer.mockRejectedValueOnce(c)
        : api.checkAnswer.mockResolvedValueOnce(c)));
    return api;
}

const play = (api) => {
    const onFinish = jest.fn();
    render(<TranslationRound challengeId={12} api={api} onFinish={onFinish} />);
    return onFinish;
};
const box = () => screen.getByLabelText('Your C code');
const type = (text) => fireEvent.change(box(), { target: { value: text } });
const enter = () => fireEvent.keyDown(box(), { key: 'Enter' });
const onScreen = async (question) => {
    expect(await screen.findByText(question.prompt)).toBeInTheDocument();
    await waitFor(() => expect(box()).toBeEnabled());
};

test('starts a round, and shows each question once the server has noted it', async () => {
    let release;
    const api = fakeApi();
    api.showQuestion.mockImplementationOnce((c, a, position) => new Promise((resolve) => {
        release = () => resolve({ position, millisLeft: 20000 });
    }));
    play(api);

    expect(await screen.findByText('Loading the question…')).toBeInTheDocument();
    expect(api.startRound).toHaveBeenCalledWith(12);
    expect(api.showQuestion).toHaveBeenCalledWith(12, 9, 0);
    expect(screen.queryByText(questions[0].prompt)).not.toBeInTheDocument();
    expect(box()).toBeDisabled();

    await act(async () => release());
    await onScreen(questions[0]);
    expect(screen.getByText('Question 1 / 2')).toBeInTheDocument();
    expect(box()).toHaveAttribute('maxLength', String(MAX_ANSWER_LENGTH));
});

test('a double mount in development plays the one round the server hands back', async () => {
    const api = fakeApi();
    render(
        <React.StrictMode>
            <TranslationRound challengeId={12} api={api} onFinish={jest.fn()} />
        </React.StrictMode>,
    );

    await onScreen(questions[0]);
    expect(api.startRound).toHaveBeenCalledTimes(2);
    expect(api.showQuestion).toHaveBeenCalledTimes(1);
});

test('a right answer scores and moves straight on', async () => {
    const api = fakeApi({ checks: [right(145)] });
    play(api);
    await onScreen(questions[0]);

    type('int x = 1;');
    enter();

    await onScreen(questions[1]);
    expect(api.checkAnswer).toHaveBeenCalledWith(12, 9, 0, 'int x = 1;', false);
    expect(screen.getByRole('status')).toHaveTextContent('Question 1: Correct! +145');
    expect(screen.getByText('Score 145')).toBeInTheDocument();
    expect(api.showQuestion).toHaveBeenLastCalledWith(12, 9, 1);
    expect(box()).toHaveValue('');
});

test('a wrong answer shows where it went wrong, and Continue goes on', async () => {
    const api = fakeApi({ checks: [wrong()] });
    play(api);
    await onScreen(questions[0]);

    type('int x = 1');
    enter();

    const panel = await screen.findByTestId('answer-feedback');
    expect(panel).toHaveTextContent('int x = 1');
    expect(panel).toHaveTextContent("Expected ';' here.");
    expect(panel).toHaveTextContent('(missing here)');
    expect(box()).toBeDisabled();
    expect(api.showQuestion).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await onScreen(questions[1]);
    expect(screen.queryByTestId('answer-feedback')).not.toBeInTheDocument();
    expect(screen.getByText('Score 0')).toBeInTheDocument();
});

test("the last answer ends the round with the server's summary", async () => {
    const api = fakeApi({ checks: [wrong(), right(145, { finished: true, summary })] });
    const onFinish = play(api);
    await onScreen(questions[0]);
    type('int x = 1');
    enter();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await onScreen(questions[1]);

    type('x += 2;');
    enter();

    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish).toHaveBeenCalledWith({
        summary,
        results: [
            { correct: false, timedOut: false, points: 0 },
            { correct: true, timedOut: false, points: 145 },
        ],
        questions,
    });
});

test('a wrong last answer shows its feedback before the round ends', async () => {
    const api = fakeApi({
        start: newRound({ answered: [{ position: 0, isCorrect: true, timedOut: false, points: 120 }], score: 120 }),
        checks: [wrong({ finished: true, summary })],
    });
    const onFinish = play(api);
    await onScreen(questions[1]);
    type('x = 2');
    enter();

    await screen.findByTestId('answer-feedback');
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onFinish).toHaveBeenCalledTimes(1);
});

test('resuming picks up at the first unanswered question, with the score and time left', async () => {
    const api = fakeApi({
        start: newRound({ resumed: true, answered: [{ position: 0, isCorrect: true, timedOut: false, points: 120 }], score: 120 }),
        millisLeft: 7000,
        checks: [right(110, { finished: true, summary })],
    });
    const onFinish = play(api);

    await onScreen(questions[1]);
    expect(api.showQuestion).toHaveBeenCalledTimes(1);
    expect(api.showQuestion).toHaveBeenCalledWith(12, 9, 1);
    expect(screen.getByText('Question 2 / 2')).toBeInTheDocument();
    expect(screen.getByText('Score 120')).toBeInTheDocument();
    expect(screen.getByText(/^Time [67]\.\ds$/)).toBeInTheDocument();

    type('x += 2;');
    enter();
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0].results).toEqual([
        { correct: true, timedOut: false, points: 120 },
        { correct: true, timedOut: false, points: 110 },
    ]);
});

describe('the timer', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test('when it runs out, what was typed is sent as timed out', async () => {
        const api = fakeApi({ millisLeft: 1000, checks: [wrong({ timedOut: true, feedbackText: "Time's up. Expected ';' here." })] });
        play(api);
        await onScreen(questions[0]);
        type('int x');

        await act(async () => { jest.advanceTimersByTime(800); });
        expect(api.checkAnswer).not.toHaveBeenCalled();
        await act(async () => { jest.advanceTimersByTime(300); });
        await waitFor(() => expect(api.checkAnswer).toHaveBeenCalledTimes(1));
        expect(api.checkAnswer).toHaveBeenCalledWith(12, 9, 0, 'int x', true);
        expect(await screen.findByTestId('answer-feedback')).toHaveTextContent("Time's up.");
    });

    test('a question whose time ran out while the student was away is sent at once', async () => {
        const api = fakeApi({ millisLeft: 0, checks: [wrong({ timedOut: true })] });
        play(api);
        await screen.findByText(questions[0].prompt);

        await act(async () => { jest.advanceTimersByTime(100); });
        await waitFor(() => expect(api.checkAnswer).toHaveBeenCalledWith(12, 9, 0, '', true));
        expect(api.checkAnswer).toHaveBeenCalledTimes(1);
    });
});

test("a blank answer isn't sent", async () => {
    const api = fakeApi();
    play(api);
    await onScreen(questions[0]);

    type('   ');
    enter();

    expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled();
    expect(api.checkAnswer).not.toHaveBeenCalled();
});

test('pressing Enter twice sends the answer once', async () => {
    let release;
    const api = fakeApi();
    api.checkAnswer.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(right(140)); }));
    play(api);
    await onScreen(questions[0]);

    type('int x = 1;');
    enter();
    enter();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('Checking your answer…')).toBeInTheDocument();

    await act(async () => release());
    await onScreen(questions[1]);
    expect(api.checkAnswer).toHaveBeenCalledTimes(1);
});

test('a dropped connection offers Try again, which sends the same answer again', async () => {
    const api = fakeApi({
        checks: [new RoundError("Couldn't reach the server. Check your connection and try again.", { retryable: true }), right(140)],
    });
    play(api);
    await onScreen(questions[0]);
    type('int x = 1;');
    enter();

    expect(await screen.findByText(/Couldn't reach the server/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await onScreen(questions[1]);
    expect(api.checkAnswer).toHaveBeenCalledTimes(2);
    expect(api.checkAnswer.mock.calls[1]).toEqual(api.checkAnswer.mock.calls[0]);
    expect(screen.queryByText(/Couldn't reach the server/)).not.toBeInTheDocument();
});

test('a failed start can be tried again', async () => {
    const api = fakeApi();
    api.startRound.mockRejectedValueOnce(new RoundError("Couldn't reach the server.", { retryable: true }));
    play(api);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await onScreen(questions[0]);
    expect(api.startRound).toHaveBeenCalledTimes(2);
});

test("a refusal says why, and doesn't offer to try again", async () => {
    const api = fakeApi();
    api.startRound.mockRejectedValueOnce(new RoundError('You have used all your attempts for this challenge.', { status: 409 }));
    play(api);

    expect(await screen.findByText('You have used all your attempts for this challenge.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(api.showQuestion).not.toHaveBeenCalled();
});

test('a lost question is shown again on Try again', async () => {
    const api = fakeApi();
    api.showQuestion.mockRejectedValueOnce(new RoundError("Couldn't reach the server.", { retryable: true }));
    play(api);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await onScreen(questions[0]);
    expect(api.showQuestion.mock.calls).toEqual([[12, 9, 0], [12, 9, 0]]);
});

test('copy and paste are turned off', async () => {
    play(fakeApi());
    await onScreen(questions[0]);

    const pasted = fireEvent.paste(box());

    expect(pasted).toBe(false);
    expect(screen.getByText('Copy and paste are turned off. Type your answer.')).toBeInTheDocument();
});
