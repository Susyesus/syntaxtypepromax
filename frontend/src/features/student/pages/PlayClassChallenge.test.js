import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PlayClassChallenge from './PlayClassChallenge';
import { getMyChallenge, submitAttempt } from '../data/classChallenges';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn(), useParams: () => ({ challengeId: '12' }) }));
jest.mock('../data/classChallenges', () => ({
    ...jest.requireActual('../data/classChallenges'),
    getMyChallenge: jest.fn(),
    submitAttempt: jest.fn(),
}));

const mockFinish = {
    summary: { score: 145, correctCount: 1, totalCount: 2, accuracy: 50, durationSeconds: 30, attemptsUsed: 2, attemptsRemaining: 1 },
    results: [{ correct: true, timedOut: false, points: 145 }, { correct: false, timedOut: true, points: 0 }],
    questions: [
        { position: 0, prompt: 'Declare an int x set to 1.', timeLimitSeconds: 20 },
        { position: 1, prompt: 'Add 2 to x.', timeLimitSeconds: 20 },
    ],
};

jest.mock('../components/TranslationRound', () => function MockTranslationRound({ challengeId, onFinish }) {
    return <button type="button" onClick={() => onFinish(mockFinish)}>finish round {challengeId}</button>;
});

const translation = (extra = {}) => ({
    challengeId: 12, classroomId: 3, classroomName: 'BSIT 1-A', game: 'TRANSLATION', title: 'Week 3',
    instructions: '', itemCount: 2, maxAttempts: 3, attemptsUsed: 1, openRound: false,
    items: [
        { prompt: 'Declare an int x set to 1.', topic: null, difficulty: 'easy' },
        { prompt: 'Add 2 to x.', topic: null, difficulty: 'easy' },
    ],
    ...extra,
});

const open = (challenge) => {
    getMyChallenge.mockResolvedValue({ ok: true, data: challenge });
    render(<PlayClassChallenge />);
};

beforeEach(() => jest.clearAllMocks());

test('an unfinished round is resumed, at no extra attempt', async () => {
    open(translation({ attemptsUsed: 2, openRound: true }));

    expect(await screen.findByRole('button', { name: 'Resume' })).toBeEnabled();
    expect(screen.getByText(/You have a round in progress/)).toBeInTheDocument();
    expect(screen.getByText(/Attempt 2 of 3, in progress/)).toBeInTheDocument();
});

test('a round in progress can be resumed even with every attempt used', async () => {
    open(translation({ maxAttempts: 2, attemptsUsed: 2, openRound: true }));

    expect(await screen.findByRole('button', { name: 'Resume' })).toBeEnabled();
});

test("a finished Translation round shows the server's summary, already saved", async () => {
    open(translation());
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'finish round 12' }));

    expect(await screen.findByText('Round complete')).toBeInTheDocument();
    expect(screen.getByText('145')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('1. Declare an int x set to 1.')).toBeInTheDocument();
    expect(screen.getByText('2. Add 2 to x.')).toBeInTheDocument();
    expect(screen.getByTitle('Correct')).toBeInTheDocument();
    expect(screen.getByTitle('Missed')).toBeInTheDocument();
    expect(screen.getByText(/Saved to your class\. 1 attempt left\./)).toBeInTheDocument();
    expect(submitAttempt).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeEnabled();
});

test('Play again is off once the last attempt is used', async () => {
    open(translation({ maxAttempts: 2 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'finish round 12' }));

    expect(await screen.findByText(/That was your last attempt\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeDisabled();
});

test('a Bug Smasher challenge still cannot be started', async () => {
    open(translation({ game: 'FALLING', items: [] }));

    expect(await screen.findByRole('button', { name: 'Start' })).toBeDisabled();
    expect(screen.getByText('Bug Smasher challenges open soon.')).toBeInTheDocument();
});
