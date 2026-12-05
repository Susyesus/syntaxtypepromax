import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FallingTypingTest from './FallingTypingTest';
import { authFetch } from '../../../shared/api/authFetch';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../../shared/api/authFetch', () => ({ authFetch: jest.fn() }));
jest.mock('../../../shared/api/useGameBanks', () => ({
    useGameBanks: (_game, _kind, practice, test) => ({ practice, test, loading: false }),
}));
const mockSubmitScore = jest.fn();
jest.mock('../../../shared/hooks/useScoreSubmission', () => ({
    useScoreSubmission: () => ({
        submitScore: mockSubmitScore,
        submitSeverity: 'success',
        submitMessage: '',
        snackbarOpen: false,
        setSnackbarOpen: () => {},
    }),
}));
jest.mock('../../../shared/assessment/modes', () => ({
    ...jest.requireActual('../../../shared/assessment/modes'),
    canStartMode: () => true,
    recordAttempt: () => {},
}));
jest.mock('../../../shared/assessment/ModePickerCard', () => {
    const mockReact = require('react');
    return {
        __esModule: true,
        default: ({ onPick }) => mockReact.createElement('button', { onClick: () => onPick('PRACTICE') }, 'Start Practice'),
    };
});

// Nothing falls: the game loop's frames are held, and run only on request,
// so the typed text below matches nothing and stays in the box. No C token
// starts with "q".
let frames;
const runFrames = () => {
    const due = frames;
    frames = [];
    act(() => due.forEach((callback) => callback(performance.now())));
};
let clockSkew;
const ROUND_OVER = 10 * 60_000;

beforeEach(() => {
    localStorage.clear();
    frames = [];
    clockSkew = 0;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const now = performance.now.bind(performance);
    jest.spyOn(performance, 'now').mockImplementation(() => now() + clockSkew);
    mockSubmitScore.mockReset().mockResolvedValue({ success: true });
    authFetch.mockReset().mockResolvedValue({ ok: true, json: async () => [] });
});

afterEach(() => jest.restoreAllMocks());

const startRound = () => {
    render(<FallingTypingTest />);
    fireEvent.click(screen.getByText('Start Practice'));
    const input = screen.getByLabelText('Typing input');
    expect(input).toHaveFocus();
    return input;
};
const typeInto = (input, text) => text.split('').forEach((ch) =>
    fireEvent.change(input, { target: { value: input.value + ch } }));
// The textarea mirrors its value as text, so only the box is looked at.
const shown = (text) => expect(screen.getByText(text, { ignore: 'textarea' })).toBeInTheDocument();

test('no keystroke is lost, Backspace included, when focus leaves the input mid-round', () => {
    const input = startRound();

    typeInto(input, 'qu');
    input.blur();
    fireEvent.keyDown(document.body, { key: 'e' });
    fireEvent.keyDown(document.body, { key: 'u' });
    shown('queu');
    expect(input).toHaveFocus();

    const restart = screen.getByRole('button', { name: 'Restart' });
    restart.focus();
    fireEvent.keyDown(restart, { key: 'Backspace' });
    shown('que');
    runFrames();
    expect(input).toHaveFocus();

    fireEvent.keyDown(input, { key: 'Backspace' });
    fireEvent.keyDown(input, { key: 'Backspace', ctrlKey: true });
    expect(screen.getByText('Start typing…')).toBeInTheDocument();
});

test('Enter and the caret keys never reach the input', () => {
    const input = startRound();

    ['Enter', 'ArrowLeft', 'Home', 'Delete', 'Tab'].forEach((key) =>
        expect(fireEvent.keyDown(input, { key })).toBe(false));
});

test('a click in the round leaves focus on the input', () => {
    const input = startRound();

    expect(fireEvent.mouseDown(screen.getByText('Start typing…'))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Restart' }))).toBe(false);
    expect(input).toHaveFocus();
});

test('the focus losses of the round are sent with its score', async () => {
    const input = startRound();

    input.blur();
    runFrames();
    expect(input).toHaveFocus();
    input.blur();
    fireEvent.keyDown(document.body, { key: 'q' });

    clockSkew = ROUND_OVER;
    await waitFor(() => expect(mockSubmitScore).toHaveBeenCalledTimes(1));
    expect(mockSubmitScore).toHaveBeenCalledWith('BUG_SMASHER', expect.objectContaining({
        modeType: 'PRACTICE',
        focusLosses: 2,
    }));
});

test('each round counts its own focus losses', async () => {
    const input = startRound();
    input.blur();
    clockSkew = ROUND_OVER;
    await waitFor(() => expect(mockSubmitScore).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Play Again' }));
    expect(screen.getByLabelText('Typing input')).toHaveFocus();
    clockSkew = 2 * ROUND_OVER;
    await waitFor(() => expect(mockSubmitScore).toHaveBeenCalledTimes(2));

    expect(mockSubmitScore.mock.calls.map(([, payload]) => payload.focusLosses)).toEqual([1, 0]);
});

test('a paused round does not count the input losing focus', async () => {
    const input = startRound();

    fireEvent.keyDown(input, { key: 'Escape' });
    input.blur();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(input).toHaveFocus();

    clockSkew = ROUND_OVER;
    await waitFor(() => expect(mockSubmitScore).toHaveBeenCalledTimes(1));
    expect(mockSubmitScore.mock.calls[0][1].focusLosses).toBe(0);
});
