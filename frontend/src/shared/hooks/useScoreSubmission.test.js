import { act, renderHook } from '@testing-library/react';
import { QUEUED_MESSAGE, RETRYING_MESSAGE, useScoreSubmission } from './useScoreSubmission';
import { OUTCOME, WAITING_FOR, scoreOutbox } from '../api/scoreOutbox';
import { getAuthToken } from '../auth/AuthUtils';

jest.mock('../api/client', () => ({ API_BASE: '' }));
jest.mock('../auth/AuthUtils', () => ({ getAuthToken: jest.fn() }));
jest.mock('../auth/JwtUtils', () => ({ getUserId: () => 1 }));
jest.mock('../api/scoreOutbox', () => ({
    ...jest.requireActual('../api/scoreOutbox'),
    scoreOutbox: { submit: jest.fn() },
}));

const PAYLOAD = { score: 120, modeType: 'PRE_TEST' };

beforeEach(() => {
    scoreOutbox.submit.mockReset();
    getAuthToken.mockReturnValue('token');
});

const submitWith = async (outcome) => {
    scoreOutbox.submit.mockImplementation(async () => {
        if (outcome instanceof Error) throw outcome;
        return outcome;
    });
    const { result } = renderHook(() => useScoreSubmission());
    let returned;
    await act(async () => {
        returned = await result.current.submitScore('SYNTAX_SAVER', PAYLOAD);
    });
    return { state: result.current, returned };
};

test('asks the student to sign in, and sends nothing, without a token', async () => {
    getAuthToken.mockReturnValue(null);

    const { state, returned } = await submitWith({ status: OUTCOME.SAVED, data: {} });

    expect(returned).toBe(false);
    expect(scoreOutbox.submit).not.toHaveBeenCalled();
    expect(state).toMatchObject({ submitMessage: 'Please login to save your score', submitSeverity: 'error' });
});

test("a saved score returns the server's result with the usual message", async () => {
    const data = { success: true, isNewBest: true, rank: 2, awardedBadges: ['Sharpshooter'] };

    const { state, returned } = await submitWith({ status: OUTCOME.SAVED, data });

    expect(returned).toEqual(data);
    expect(scoreOutbox.submit).toHaveBeenCalledWith('SYNTAX_SAVER', PAYLOAD, { onRetry: expect.any(Function) });
    expect(state).toMatchObject({
        submitSuccess: true,
        submitQueued: false,
        submitSeverity: 'success',
        snackbarOpen: true,
        isSubmitting: false,
        submitMessage: 'New best score! Rank #2. Badge unlocked: Sharpshooter!',
    });
});

test('a score another tab already sent still reads as saved', async () => {
    const { state, returned } = await submitWith({ status: OUTCOME.SAVED, data: null });

    expect(returned).toBe(true);
    expect(state).toMatchObject({ submitSuccess: true, submitMessage: 'Score submitted!' });
});

test.each([WAITING_FOR.SERVER, WAITING_FOR.SIGN_IN])(
    'a score waiting for the %s is a warning that says it will be sent',
    async (waitingFor) => {
        const { state, returned } = await submitWith({ status: OUTCOME.QUEUED, waitingFor });

        expect(returned).toBe(false);
        expect(state).toMatchObject({
            submitSuccess: false,
            submitQueued: true,
            submitSeverity: 'warning',
            submitMessage: QUEUED_MESSAGE[waitingFor],
        });
    },
);

test("a refused score shows the server's reason as an error", async () => {
    const { state, returned } = await submitWith({
        status: OUTCOME.REJECTED, message: "You have already taken this game's Pre-Test.",
    });

    expect(returned).toBe(false);
    expect(state).toMatchObject({
        submitSuccess: false,
        submitQueued: false,
        submitSeverity: 'error',
        submitMessage: "Score not saved: You have already taken this game's Pre-Test.",
    });
});

test.each([
    ['failed', { status: OUTCOME.FAILED }],
    ['threw', new Error('boom')],
])('a submission that %s shows the plain error', async (_, outcome) => {
    const { state, returned } = await submitWith(outcome);

    expect(returned).toBe(false);
    expect(state).toMatchObject({
        submitSuccess: false, submitQueued: false, submitSeverity: 'error', submitMessage: 'Failed to submit score',
    });
});

test('while the server wakes up, the student is told the score is still being saved', async () => {
    let finish;
    scoreOutbox.submit.mockImplementation((category, payload, { onRetry }) => new Promise((resolve) => {
        onRetry(1);
        finish = resolve;
    }));
    const { result } = renderHook(() => useScoreSubmission());

    let pending;
    act(() => {
        pending = result.current.submitScore('SYNTAX_SAVER', PAYLOAD);
    });
    expect(result.current).toMatchObject({
        isSubmitting: true, submitMessage: RETRYING_MESSAGE, submitSeverity: 'info', snackbarOpen: true,
    });

    await act(async () => {
        finish({ status: OUTCOME.SAVED, data: { success: true } });
        await pending;
    });
    expect(result.current).toMatchObject({ isSubmitting: false, submitSuccess: true, submitSeverity: 'success' });
});
