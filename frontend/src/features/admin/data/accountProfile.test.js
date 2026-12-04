import { authFetch } from '../../../shared/api/authFetch';
import {
    canEditProfile, formFromProfile, loadAccount, profileFields, profilePayload, saveProfile, validateProfile,
} from './accountProfile';

jest.mock('../../../shared/api/authFetch', () => ({ authFetch: jest.fn() }));

// json() rejects for a body that isn't JSON, like the index.html a wrong host sends.
const reply = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
        if (body === undefined || typeof body === 'string') throw new SyntaxError('Unexpected token');
        return body;
    },
});
const routes = (table) => authFetch.mockImplementation(async (path) => {
    if (!(path in table)) throw new Error(`unexpected request ${path}`);
    return table[path];
});

const account = { userId: 7, username: 'ana', email: 'ana@example.invalid', userRole: 'STUDENT', tempPassword: false };
const student = {
    studentId: 7, user: account, firstName: 'Ana', lastName: 'Reyes', universityEmail: 'ana@uni.example.invalid',
    course: 'BSIT', yearLevel: '2', className: 'IT 2', section: 'BSIT-2A',
};

beforeEach(() => jest.clearAllMocks());

describe('which accounts have a profile', () => {
    test('students and teachers have editable profiles', () => {
        expect(canEditProfile('STUDENT')).toBe(true);
        expect(canEditProfile('TEACHER')).toBe(true);
    });

    test.each(['ADMIN', 'USER', undefined])('a %p account has none to edit', (role) => {
        expect(canEditProfile(role)).toBe(false);
    });

    test('the student fields match the details form, in order', () => {
        expect(profileFields('STUDENT').map((f) => f.name))
            .toEqual(['firstName', 'lastName', 'universityEmail', 'course', 'yearLevel', 'className', 'section']);
        expect(profileFields('TEACHER').map((f) => f.name)).toEqual(['firstName', 'lastName', 'institution', 'subject']);
        expect(profileFields('USER')).toEqual([]);
    });
});

describe('the edit form', () => {
    test('starts from the saved profile, as text', () => {
        expect(formFromProfile('STUDENT', { ...student, yearLevel: 2 })).toEqual({
            firstName: 'Ana', lastName: 'Reyes', universityEmail: 'ana@uni.example.invalid',
            course: 'BSIT', yearLevel: '2', className: 'IT 2', section: 'BSIT-2A',
        });
    });

    test('starts empty for a profile that was never filled in or never created', () => {
        expect(formFromProfile('TEACHER', { firstName: null, lastName: '' }))
            .toEqual({ firstName: '', lastName: '', institution: '', subject: '' });
        expect(formFromProfile('TEACHER', null)).toEqual({ firstName: '', lastName: '', institution: '', subject: '' });
    });

    test('names every blank field, the way the server does', () => {
        const form = { ...formFromProfile('STUDENT', student), lastName: '  ', section: '' };
        expect(validateProfile('STUDENT', form)).toEqual({
            lastName: 'Last name is required.',
            section: 'Section is required.',
        });
    });

    test('a complete form has no errors', () => {
        expect(validateProfile('STUDENT', formFromProfile('STUDENT', student))).toEqual({});
    });

    test('sends only the profile fields, trimmed', () => {
        const form = { ...formFromProfile('TEACHER', {}), firstName: ' Myra ', lastName: 'Santos', institution: 'EU', subject: ' P1 ', userId: 99 };
        expect(profilePayload('TEACHER', form)).toEqual({ firstName: 'Myra', lastName: 'Santos', institution: 'EU', subject: 'P1' });
    });
});

describe('loadAccount', () => {
    test('loads the account and the matching profile', async () => {
        routes({ '/api/users/id/7': reply(200, account), '/api/students/user/7': reply(200, student) });

        await expect(loadAccount(7, 'STUDENT')).resolves.toEqual({ ok: true, account, profile: student });
    });

    test('a profile that was never created comes back as null', async () => {
        const admin = { ...account, userId: 1, userRole: 'ADMIN' };
        routes({ '/api/users/id/1': reply(200, admin), '/api/admins/user/1': reply(200, null) });

        await expect(loadAccount(1, 'ADMIN')).resolves.toEqual({ ok: true, account: admin, profile: null });
    });

    test("an admin's profile is read too, so View can show the name", async () => {
        const admin = { ...account, userId: 1, userRole: 'ADMIN' };
        const profile = { adminId: 1, userId: 1, firstName: 'Ada', lastName: 'Lim' };
        routes({ '/api/users/id/1': reply(200, admin), '/api/admins/user/1': reply(200, profile) });

        await expect(loadAccount(1, 'ADMIN')).resolves.toEqual({ ok: true, account: admin, profile });
        expect(profileFields('ADMIN').map((f) => f.name)).toEqual(['firstName', 'lastName']);
    });

    test('an account kind without a profile only loads the account', async () => {
        const user = { ...account, userRole: 'USER' };
        routes({ '/api/users/id/7': reply(200, user) });

        await expect(loadAccount(7, 'USER')).resolves.toEqual({ ok: true, account: user, profile: null });
        expect(authFetch).toHaveBeenCalledTimes(1);
    });

    test('says so when the account was deleted in the meantime', async () => {
        routes({ '/api/users/id/7': reply(200, null), '/api/students/user/7': reply(200, null) });

        await expect(loadAccount(7, 'STUDENT')).resolves.toMatchObject({ ok: false, message: 'This account no longer exists.' });
    });

    test('a page that is not JSON is a failure, not an empty account', async () => {
        routes({ '/api/users/id/7': reply(200, '<!doctype html>'), '/api/students/user/7': reply(200, '<!doctype html>') });

        await expect(loadAccount(7, 'STUDENT')).resolves.toMatchObject({ ok: false, message: "Couldn't load this account. Please try again." });
    });

    test('a 403 says the admin lacks permission', async () => {
        routes({ '/api/users/id/7': reply(403, { message: 'Forbidden' }), '/api/students/user/7': reply(403, undefined) });

        await expect(loadAccount(7, 'STUDENT')).resolves.toMatchObject({ ok: false, message: 'You do not have permission to do this.' });
    });

    test('a network error gets the generic message', async () => {
        authFetch.mockRejectedValue(new TypeError('Failed to fetch'));

        await expect(loadAccount(7, 'STUDENT')).resolves.toMatchObject({ ok: false, message: "Couldn't load this account. Please try again." });
    });
});

describe('saveProfile', () => {
    test("posts the trimmed profile for that account's user id", async () => {
        authFetch.mockResolvedValue(reply(200, student));

        const form = { ...formFromProfile('STUDENT', student), firstName: '  Ana ' };
        await expect(saveProfile(7, 'STUDENT', form)).resolves.toEqual({ ok: true, profile: student });

        const [path, options] = authFetch.mock.calls[0];
        expect(path).toBe('/api/students?userId=7');
        expect(options.method).toBe('POST');
        expect(JSON.parse(options.body)).toEqual({ ...formFromProfile('STUDENT', student), firstName: 'Ana' });
    });

    test("shows the server's reason when it refuses", async () => {
        authFetch.mockResolvedValue(reply(400, { status: 400, message: 'Only teacher accounts have a teacher profile.' }));

        await expect(saveProfile(7, 'TEACHER', {})).resolves
            .toMatchObject({ ok: false, status: 400, message: 'Only teacher accounts have a teacher profile.' });
    });

    test.each([
        ['a body without a message', reply(500, { status: 500 })],
        ['an empty body', reply(400, undefined)],
    ])('%s gets the generic message', async (_label, res) => {
        authFetch.mockResolvedValue(res);

        await expect(saveProfile(7, 'STUDENT', {})).resolves.toMatchObject({ ok: false, message: "Couldn't save the profile. Please try again." });
    });

    test('a network error gets the generic message instead of throwing', async () => {
        authFetch.mockRejectedValue(new TypeError('Failed to fetch'));

        await expect(saveProfile(7, 'STUDENT', {})).resolves.toEqual({ ok: false, message: "Couldn't save the profile. Please try again." });
    });

    test('never sends anything for an account without an editable profile', async () => {
        await expect(saveProfile(1, 'ADMIN', { firstName: 'X' })).resolves.toMatchObject({ ok: false });
        expect(authFetch).not.toHaveBeenCalled();
    });
});
