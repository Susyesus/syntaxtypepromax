import { act, renderHook, waitFor } from '@testing-library/react';
import { DEFAULT_PROGRESS, tierCacheKey, useSniperTier } from './useSniperTier';
import { authFetch } from '../../../shared/api/authFetch';

let mockUserId = 7;
jest.mock('../../../shared/auth/AuthUtils', () => ({ getAuthToken: () => 'token' }));
jest.mock('../../../shared/auth/JwtUtils', () => ({ getUserId: () => mockUserId }));
jest.mock('../../../shared/api/authFetch', () => ({ authFetch: jest.fn() }));

const answer = (body, ok = true) => authFetch.mockResolvedValue({ ok, json: async () => body });
const PROGRESS = { tier: 3, topTier: 4, roundsAtTier: 1, averageAccuracy: 92, averageKpm: 44, next: { tier: 4, rounds: 2, accuracy: 90, kpm: 50 } };

const loaded = async () => {
    const { result } = renderHook(() => useSniperTier());
    await waitFor(() => expect(result.current.loading).toBe(false));
    return { result };
};

beforeEach(() => {
    localStorage.clear();
    mockUserId = 7;
    authFetch.mockReset();
});

test('takes the tier from the server and keeps it for this account', async () => {
    answer(PROGRESS);
    const { result } = await loaded();

    expect(result.current.progress).toEqual(PROGRESS);
    expect(JSON.parse(localStorage.getItem(tierCacheKey(7)))).toEqual(PROGRESS);
});

test('starts at Tier 1 with nothing kept and no server', async () => {
    authFetch.mockRejectedValue(new Error('offline'));
    const { result } = await loaded();

    expect(result.current.progress).toEqual(DEFAULT_PROGRESS);
});

test('another account on this device does not get the kept tier', async () => {
    localStorage.setItem(tierCacheKey(7), JSON.stringify(PROGRESS));
    mockUserId = 8;
    authFetch.mockRejectedValue(new Error('offline'));
    const { result } = await loaded();

    expect(result.current.progress.tier).toBe(1);
});

test.each([
    ['a tier out of range', { ...PROGRESS, tier: 7 }],
    ['no tier', { roundsAtTier: 0 }],
    ['an error page', null],
])('ignores an answer with %s', async (_, body) => {
    localStorage.setItem(tierCacheKey(7), JSON.stringify({ ...PROGRESS, tier: 2 }));
    answer(body);
    const { result } = await loaded();

    expect(result.current.progress.tier).toBe(2);
});

test('ignores a refused request', async () => {
    answer(PROGRESS, false);
    const { result } = await loaded();

    expect(result.current.progress.tier).toBe(1);
});

test('a saved round\'s tier applies at once, then a refresh fills in the rest', async () => {
    answer({ ...PROGRESS, tier: 1, next: { tier: 2, rounds: 2, accuracy: 90, kpm: 30 } });
    const { result } = await loaded();

    let release;
    authFetch.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    act(() => result.current.applySaved({ success: true, sniperTier: 2, tierPromoted: true }));
    expect(result.current.progress).toEqual({ ...DEFAULT_PROGRESS, tier: 2 });
    expect(JSON.parse(localStorage.getItem(tierCacheKey(7))).tier).toBe(2);

    await act(async () => release({ ok: true, json: async () => ({ ...PROGRESS, tier: 2 }) }));
    expect(result.current.progress).toEqual({ ...PROGRESS, tier: 2 });
});

test('a save without a tier changes nothing', async () => {
    answer(PROGRESS);
    const { result } = await loaded();
    authFetch.mockClear();

    [true, false, null, { success: true }, { sniperTier: 9 }].forEach((saved) => {
        act(() => result.current.applySaved(saved));
    });
    expect(result.current.progress).toEqual(PROGRESS);
    expect(authFetch).not.toHaveBeenCalled();
});
