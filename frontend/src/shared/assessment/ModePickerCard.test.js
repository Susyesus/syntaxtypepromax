import { render, screen } from '@testing-library/react';
import ModePickerCard from './ModePickerCard';
import { syncAttemptsFromServer } from './modes';
import { scoreOutbox } from '../api/scoreOutbox';

jest.mock('../api/client', () => ({ API_BASE: '' }));
jest.mock('../api/authFetch', () => ({ authFetch: jest.fn() }));
jest.mock('../auth/AuthUtils', () => ({ getAuthToken: () => 'token' }));
jest.mock('../auth/JwtUtils', () => ({ getUserId: () => 7, getUserRole: () => 'STUDENT' }));
jest.mock('../api/scoreOutbox', () => ({ scoreOutbox: { flush: jest.fn() } }));
jest.mock('./modes', () => ({ ...jest.requireActual('./modes'), syncAttemptsFromServer: jest.fn() }));

beforeEach(() => {
    localStorage.clear();
    scoreOutbox.flush.mockReset().mockResolvedValue({ waitingFor: null });
    syncAttemptsFromServer.mockReset().mockResolvedValue(true);
});

test('opening a game sends the scores this device kept, then checks attempts', async () => {
    render(<ModePickerCard game="sniper" onPick={() => {}} />);

    expect(await screen.findByRole('button', { name: 'Start' })).toBeEnabled();
    expect(scoreOutbox.flush).toHaveBeenCalledTimes(1);
    expect(syncAttemptsFromServer).toHaveBeenCalledTimes(1);
});

test("the picker still opens when the kept scores can't be sent", async () => {
    scoreOutbox.flush.mockRejectedValue(new Error('offline'));

    render(<ModePickerCard game="sniper" onPick={() => {}} />);

    expect(await screen.findByRole('button', { name: 'Start' })).toBeEnabled();
});
