import { accountLabel, deleteFailureMessage } from './accountDeletion';

const GENERIC_ERROR = 'Failed to delete the account. Please try again.';
const refusal = (status, data) => ({ response: { status, data } });

describe('accountLabel', () => {
    test('a row from the All Users tab shows the username', () => {
        expect(accountLabel({ userId: 4, username: 'ana' })).toBe('ana');
    });

    test('a row from the Students or Teachers tab adds the name', () => {
        expect(accountLabel({ userId: 4, username: 'ana', firstName: 'Ana', lastName: 'Reyes' }))
            .toBe('ana (Ana Reyes)');
    });

    test('a profile that was never filled in shows only the username', () => {
        expect(accountLabel({ userId: 4, username: 'ana', firstName: '', lastName: '  ' })).toBe('ana');
        expect(accountLabel({ userId: 4, username: 'ana', firstName: null, lastName: undefined })).toBe('ana');
    });

    test('falls back to the id when there is no username', () => {
        expect(accountLabel({ userId: 4 })).toBe('user #4');
        expect(accountLabel({ userId: 4, username: ' ' })).toBe('user #4');
    });

    test.each([null, undefined])('no row (%p) gives an empty label', (user) => {
        expect(accountLabel(user)).toBe('');
    });
});

describe('deleteFailureMessage', () => {
    test('shows the reason the server gave', () => {
        const reason = 'This account has saved game sessions, so deleting it would delete study data.';
        expect(deleteFailureMessage(refusal(409, { status: 409, message: reason }))).toBe(reason);
    });

    test('a 403 says the account lacks permission', () => {
        expect(deleteFailureMessage(refusal(403, { message: 'Forbidden' })))
            .toBe('You do not have permission to delete accounts.');
    });

    test.each([
        ['a network error', new Error('Network Error')],
        ['a body without a message', refusal(500, { status: 500 })],
        ['a blank message', refusal(409, { message: '  ' })],
        ['a message that is not text', refusal(409, { message: { detail: 'x' } })],
        ['an HTML page instead of JSON', refusal(502, '<!doctype html><html></html>')],
        ['nothing', undefined],
    ])('%s gets the generic message', (_label, err) => {
        expect(deleteFailureMessage(err)).toBe(GENERIC_ERROR);
    });
});
