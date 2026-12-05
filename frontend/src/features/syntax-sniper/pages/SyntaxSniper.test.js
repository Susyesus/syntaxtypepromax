import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SyntaxSniper from './SyntaxSniper';
import { practiceBank, testBank } from '../data/syntaxSniperDrills';
import { tierDrills } from '../data/sniperTiers';
import { TOKEN_LABEL, tokenCategory } from '../data/sniperMetrics';
import { authFetch } from '../../../shared/api/authFetch';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../../shared/auth/AuthUtils', () => ({ getAuthToken: () => 'token' }));
jest.mock('../../../shared/auth/JwtUtils', () => ({ getUserId: () => 7, getUserRole: () => 'STUDENT' }));
jest.mock('../../../shared/api/authFetch', () => ({ authFetch: jest.fn() }));
jest.mock('../../../shared/api/useGameBanks', () => {
    const drills = jest.requireActual('../data/syntaxSniperDrills');
    return { useGameBanks: () => ({ practice: drills.practiceBank, test: drills.testBank, loading: false }) };
});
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
        default: ({ onPick, ready }) => mockReact.createElement('div', null,
            mockReact.createElement('button', { disabled: !ready, onClick: () => onPick('PRACTICE') }, 'Start Practice'),
            mockReact.createElement('button', { disabled: !ready, onClick: () => onPick('PRE_TEST') }, 'Start Pre-Test')),
    };
});

const PROGRESS = {
    tier: 2, topTier: 4, roundsAtTier: 1, averageAccuracy: 95, averageKpm: 41.5,
    next: { tier: 3, rounds: 2, accuracy: 90, kpm: 40 },
};

const allDrills = [...practiceBank, ...testBank];
// The drill on screen, by the title in its header ("Drill 1 / 6 — Title"),
// leaving out the difficulty chip inside the same element.
const currentDrill = () => {
    const header = screen.getByText(/^Drill \d+ \/ \d+ — /);
    const ownText = Array.from(header.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent)
        .join('');
    return allDrills.find((d) => d.title === ownText.replace(/^Drill \d+ \/ \d+ — /, ''));
};
const press = (key) => fireEvent.keyDown(window, { key });
// The picker opens once the banks and the tier have loaded.
const start = async (label) => {
    await waitFor(() => expect(screen.getByText(label)).toBeEnabled());
    fireEvent.click(screen.getByText(label));
};
const wrongKeyFor = (expected) => (expected === 'x' ? 'y' : 'x');
const lastPayload = () => mockSubmitScore.mock.calls[mockSubmitScore.mock.calls.length - 1][1];

beforeEach(() => {
    localStorage.clear();
    mockSubmitScore.mockReset().mockResolvedValue({ success: true, sniperTier: 3, tierPromoted: true });
    authFetch.mockReset().mockResolvedValue({ ok: true, json: async () => PROGRESS });
});

test('shows the tier and what the next one needs', async () => {
    render(<SyntaxSniper />);

    expect(await screen.findByText('Practice tier 2 of 4')).toBeInTheDocument();
    expect(screen.getByText(/To reach Tier 3: at least 2 rounds at this tier averaging 90% accuracy and 40 keys per minute/))
        .toBeInTheDocument();
    expect(screen.getByText(/So far at this tier: 1 round, 95% accuracy, 41.5 keys per minute/)).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith('/api/scores/me/sniper-tier');
});

test('a Practice round plays the tier, sends each drill\'s counts, and shows a promotion', async () => {
    render(<SyntaxSniper />);
    await start('Start Practice');
    expect(screen.getByText('Tier 2')).toBeInTheDocument();

    const played = [];
    for (let i = 0; i < 6; i++) {
        const drill = currentDrill();
        played.push(drill);
        if (i === 0) press(wrongKeyFor(drill.answers[0]));
        drill.answers.forEach((key) => press(key));
    }

    expect(mockSubmitScore).toHaveBeenCalledTimes(1);
    const payload = lastPayload();
    const tier2 = new Set(tierDrills(practiceBank, 2).map((d) => d.id));
    expect(played.filter((d) => tier2.has(d.id))).toHaveLength(5);
    expect(payload.tier).toBe(2);
    expect(payload.modeType).toBe('PRACTICE');

    const blanks = played.reduce((n, d) => n + d.answers.length, 0);
    expect(payload.correctCount).toBe(blanks);
    expect(payload.errorCount).toBe(1);
    expect(payload.accuracy).toBe(Math.round((blanks * 100) / (blanks + 1)));
    payload.drills.forEach((d, i) => {
        expect(d.itemId).toBe(played[i].id);
        expect(d.cleared).toBe(true);
        expect(d.blanks).toBe(played[i].answers.length);
        expect(d.hits).toBe(played[i].answers.length);
    });
    expect(payload.drills[0].misses).toBe(1);
    expect(payload.drills[0].tokenMisses).toEqual({ [tokenCategory(played[0].answers[0])]: 1 });
    expect(payload.drills[1].tokenMisses).toEqual({});

    expect(await screen.findByText(/Promoted to Tier 3!/)).toBeInTheDocument();
    expect(screen.getByText('Keys / min')).toBeInTheDocument();
    expect(screen.getByText(`${TOKEN_LABEL[tokenCategory(played[0].answers[0])]} misses: 1`)).toBeInTheDocument();
    // The save's tier goes in at once, then a refresh fetches the rest and keeps it.
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('sniperTier:u7'))).toEqual(PROGRESS));
});

test('a drill that runs out of time counts the blanks filled and the token it stopped on', async () => {
    mockSubmitScore.mockResolvedValue({ success: true });
    jest.useFakeTimers();
    try {
        render(<SyntaxSniper />);
        await start('Start Practice');

        const first = currentDrill();
        const filled = first.answers.length - 1;
        first.answers.slice(0, filled).forEach((key) => press(key));
        act(() => { jest.advanceTimersByTime(26000); });

        for (let i = 1; i < 6; i++) currentDrill().answers.forEach((key) => press(key));

        const drill = lastPayload().drills[0];
        expect(drill.cleared).toBe(false);
        expect(drill.hits).toBe(filled);
        expect(drill.blanks).toBe(first.answers.length);
        expect(drill.errorCategory).toBe(tokenCategory(first.answers[filled]));
    } finally {
        jest.useRealTimers();
    }
});

test('a Pre-Test plays the fixed 20 drills and sends no tier', async () => {
    mockSubmitScore.mockResolvedValue({ success: true });
    render(<SyntaxSniper />);
    await start('Start Pre-Test');
    expect(screen.queryByText('Tier 2')).not.toBeInTheDocument();

    for (let i = 0; i < 20; i++) currentDrill().answers.forEach((key) => press(key));

    const payload = lastPayload();
    expect(payload.modeType).toBe('PRE_TEST');
    expect(payload.tier).toBeNull();
    expect(payload.drills).toHaveLength(20);
    expect(payload.accuracy).toBe(100);
    expect(await screen.findByText('Session complete')).toBeInTheDocument();
    expect(screen.queryByText(/Promoted/)).not.toBeInTheDocument();
});

test('with the server out of reach, Practice starts at the tier kept on this device', async () => {
    localStorage.setItem('sniperTier:u7', JSON.stringify({ ...PROGRESS, tier: 4, next: null }));
    authFetch.mockRejectedValue(new Error('offline'));

    render(<SyntaxSniper />);
    expect(await screen.findByText('Practice tier 4 of 4')).toBeInTheDocument();
    expect(screen.getByText(/Top tier/)).toBeInTheDocument();
    await start('Start Practice');
    expect(screen.getByText('Tier 4')).toBeInTheDocument();
});
