import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ClassChallengeResultsPage from './ClassChallengeResultsPage';
import { getAnswersCsv, getResults } from '../data/classChallenges';

jest.mock('react-router-dom', () => ({
    useNavigate: () => jest.fn(),
    useParams: () => ({ classroomId: '7', challengeId: '3' }),
}));
jest.mock('../data/classChallenges', () => ({
    ...jest.requireActual('../data/classChallenges'),
    getResults: jest.fn(),
    getAnswersCsv: jest.fn(),
}));

const challenge = (extra = {}) => ({
    challengeId: 3, classroomName: 'BSIT 1-A', game: 'TRANSLATION', title: 'Week 3: Pointers',
    itemCount: 2, maxAttempts: null, visible: true, ...extra,
});
const attempt = (score, extra = {}) => ({
    score, correctCount: 1, totalCount: 2, accuracy: 50, durationSeconds: 30,
    submittedAt: '2026-12-01T09:00:00Z', finished: true, ...extra,
});
const results = (students, extra) => ({ challenge: challenge(extra), students });
const student = (name, attempts) => ({ studentId: name.length, name, username: name.toLowerCase(), enrolled: true, attempts });

const open = async (data) => {
    getResults.mockResolvedValue({ ok: true, data });
    render(<ClassChallengeResultsPage />);
    await screen.findByText('Week 3: Pointers');
};

let saved;
let downloadedAs;
beforeEach(() => {
    jest.clearAllMocks();
    saved = [];
    downloadedAs = null;
    global.URL.createObjectURL = jest.fn((blob) => { saved.push(blob); return 'blob:x'; });
    global.URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { downloadedAs = this.download; });
});
afterEach(() => jest.restoreAllMocks());

test('a student whose only round is unfinished shows it in progress, with no best yet', async () => {
    await open(results([
        student('Ann', [attempt(0, { finished: false, correctCount: 0, totalCount: 1, accuracy: 0 })]),
        student('Bo', [attempt(120)]),
    ]));

    const rowOf = (name) => screen.getAllByRole('row').find((row) => within(row).queryByText(name));
    const ann = rowOf('Ann');
    expect(within(ann).getByText('Round in progress')).toBeInTheDocument();
    expect(within(ann).getByText('—')).toBeInTheDocument();
    expect(within(ann).getByText('Not finished yet')).toBeInTheDocument();
    expect(within(rowOf('Bo')).getByText('120')).toBeInTheDocument();
    expect(screen.getByText('1 in progress')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show every attempt by Ann' }));
    expect(await screen.findByText(/^In progress · started/)).toBeInTheDocument();
});

test('a Translation challenge offers every answer as a CSV', async () => {
    getAnswersCsv.mockResolvedValue({ ok: true, text: 'Name,Username\nAnn,ann\n' });
    await open(results([student('Ann', [attempt(90)])]));

    fireEvent.click(screen.getByRole('button', { name: 'Download answers CSV' }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(getAnswersCsv).toHaveBeenCalledWith('7', '3');
    expect(downloadedAs).toBe('week-3-pointers-answers.csv');
    expect(saved[0].type).toBe('text/csv;charset=utf-8');
});

test("a failed answers download says why, and can be dismissed", async () => {
    getAnswersCsv.mockResolvedValue({ ok: false, message: "Couldn't reach the server. Check your connection and try again." });
    await open(results([student('Ann', [attempt(90)])]));

    fireEvent.click(screen.getByRole('button', { name: 'Download answers CSV' }));

    expect(await screen.findByText(/Couldn't download the answers\. Couldn't reach the server/)).toBeInTheDocument();
    expect(saved).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't download the answers/)).not.toBeInTheDocument());
});

test('the answers download waits for someone to play, and is only for Translation', async () => {
    await open(results([student('Ann', [])]));
    expect(screen.getByRole('button', { name: 'Download answers CSV' })).toBeDisabled();
});

test('a Syntax Sniper challenge has no answers CSV', async () => {
    await open(results([student('Ann', [attempt(90)])], { game: 'SNIPER' }));
    expect(screen.queryByRole('button', { name: 'Download answers CSV' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeEnabled();
});
