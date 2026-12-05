import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { authFetch } from '../../../shared/api/authFetch';
import AdminManageUsers from './AdminManageUsers';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn() }));
jest.mock('../../../shared/api/client', () => ({ API_BASE: 'https://api.example.test' }));
jest.mock('../../../shared/auth/AuthUtils', () => ({ getAuthToken: () => 'token' }));
// View and Edit load and save through authFetch, which adds API_BASE itself.
jest.mock('../../../shared/api/authFetch', () => ({ authFetch: jest.fn() }));

const API = 'https://api.example.test';
const SESSIONS_REFUSAL = 'This account has saved game sessions, so deleting it would delete study data.';

// The shape GET /api/users returns: the flag is tempPassword, not isTempPassword.
const users = [
    { userId: 1, username: 'admin', email: 'admin@example.invalid', userRole: 'ADMIN', tempPassword: false, createdAt: '2026-12-01T09:00:00' },
    { userId: 2, username: 'new-teacher', email: 'teacher@example.invalid', userRole: 'TEACHER', tempPassword: true, createdAt: '2026-12-02T09:00:00' },
    { userId: 3, username: 'played', email: 'student@example.invalid', userRole: 'STUDENT', tempPassword: false, createdAt: '2026-12-03T09:00:00' },
];

const rowOf = (username) => screen.getByRole('row', { name: new RegExp(`\\b${username}\\b`) });

const studentProfile = {
    studentId: 3, firstName: 'Ana', lastName: 'Reyes', universityEmail: 'ana@uni.example.invalid',
    course: 'BSIT', yearLevel: '2', className: 'IT 2', section: 'BSIT-2A',
};

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

// Answers authFetch by request, e.g. 'GET /api/users/id/3' or 'POST /api/students?userId=3'.
const backend = (table) => authFetch.mockImplementation(async (path, options = {}) => {
    const key = `${options.method || 'GET'} ${path}`;
    if (!(key in table)) throw new Error(`unexpected request ${key}`);
    return table[key];
});

const savedStudent = {
    'GET /api/users/id/3': reply(200, users[2]),
    'GET /api/students/user/3': reply(200, studentProfile),
};

const openFor = async (username, action, title) => {
    userEvent.click(within(rowOf(username)).getByRole('button', { name: action }));
    return screen.findByRole('dialog', { name: title });
};

const posts = () => authFetch.mock.calls.filter(([, options]) => options?.method === 'POST');

const openDeleteDialog = async (username) => {
    userEvent.click(within(rowOf(username)).getByRole('button', { name: 'Delete' }));
    return screen.findByRole('dialog');
};

beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: users });
});

afterEach(() => jest.restoreAllMocks());

test('loads the accounts from the backend, not from the page host', async () => {
    render(<AdminManageUsers />);

    await screen.findByText('new-teacher');
    expect(axios.get).toHaveBeenCalledWith(`${API}/api/users`, expect.anything());
    expect(screen.getByRole('button', { name: 'All Users' })).toBeInTheDocument();
});

test('shows which accounts still have a temporary password', async () => {
    render(<AdminManageUsers />);

    await screen.findByText('new-teacher');
    expect(within(rowOf('new-teacher')).getByText('Yes')).toBeInTheDocument();
    expect(within(rowOf('played')).getByText('No')).toBeInTheDocument();
});

test('a refused delete shows the reason in the dialog and keeps the list', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    axios.delete.mockRejectedValue({ response: { status: 409, data: { status: 409, message: SESSIONS_REFUSAL } } });
    render(<AdminManageUsers />);
    await screen.findByText('played');

    const dialog = await openDeleteDialog('played');
    expect(dialog).toHaveTextContent('delete the account "played"?');
    userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(await within(dialog).findByText(SESSIONS_REFUSAL)).toBeInTheDocument();
    expect(axios.delete).toHaveBeenCalledWith(`${API}/api/users/3`, expect.anything());
    // A closing dialog stays in the DOM during its ~200 ms exit transition, so
    // only checking it is still there a second later shows it stayed open.
    await expect(waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 1000 }))
        .rejects.toThrow();
    expect(screen.getByText('played')).toBeInTheDocument();
});

test('a delete that succeeds closes the dialog and reloads the list', async () => {
    axios.delete.mockResolvedValue({ status: 204 });
    render(<AdminManageUsers />);
    await screen.findByText('played');
    axios.get.mockResolvedValue({ data: users.filter((u) => u.userId !== 3) });

    const dialog = await openDeleteDialog('played');
    userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText('played')).not.toBeInTheDocument());
    expect(screen.getByText('new-teacher')).toBeInTheDocument();
});

describe('View', () => {
    test("shows the account and the profile as they're saved now", async () => {
        backend(savedStudent);
        render(<AdminManageUsers />);
        await screen.findByText('played');

        const dialog = await openFor('played', 'View', 'Account details');

        expect(await within(dialog).findByText('BSIT-2A')).toBeInTheDocument();
        expect(within(dialog).getByText('student@example.invalid')).toBeInTheDocument();
        expect(within(dialog).getByText('Ana')).toBeInTheDocument();
        expect(within(dialog).queryByText("The profile hasn't been filled in yet.")).not.toBeInTheDocument();
    });

    test('says when a student has not filled in the profile', async () => {
        backend({ ...savedStudent, 'GET /api/students/user/3': reply(200, { ...studentProfile, firstName: '', section: '' }) });
        render(<AdminManageUsers />);
        await screen.findByText('played');

        const dialog = await openFor('played', 'View', 'Account details');

        expect(await within(dialog).findByText("The profile hasn't been filled in yet.")).toBeInTheDocument();
    });

    test('an admin account has no profile, and that is not an error', async () => {
        backend({ 'GET /api/users/id/1': reply(200, users[0]), 'GET /api/admins/user/1': reply(200, null) });
        render(<AdminManageUsers />);
        await screen.findByText('admin');

        const dialog = await openFor('admin', 'View', 'Account details');

        expect(await within(dialog).findByText('This account has no profile.')).toBeInTheDocument();
        expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    });

    test("another account never shows the last one's details while it loads", async () => {
        const pending = new Promise(() => {});
        backend({ ...savedStudent, 'GET /api/users/id/2': pending, 'GET /api/teachers/user/2': pending });
        render(<AdminManageUsers />);
        await screen.findByText('played');

        let dialog = await openFor('played', 'View', 'Account details');
        await within(dialog).findByText('BSIT-2A');
        userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        dialog = await openFor('new-teacher', 'View', 'Account details');
        expect(within(dialog).getByRole('progressbar')).toBeInTheDocument();
        expect(within(dialog).queryByText('student@example.invalid')).not.toBeInTheDocument();
    });
});

describe('Edit', () => {
    test('is offered for students and teachers only', async () => {
        render(<AdminManageUsers />);
        await screen.findByText('played');

        expect(within(rowOf('admin')).getByRole('button', { name: 'Edit' })).toBeDisabled();
        expect(within(rowOf('new-teacher')).getByRole('button', { name: 'Edit' })).toBeEnabled();
        expect(within(rowOf('played')).getByRole('button', { name: 'Edit' })).toBeEnabled();
    });

    test('starts from the saved profile and refuses a blank field without sending anything', async () => {
        backend(savedStudent);
        render(<AdminManageUsers />);
        await screen.findByText('played');

        const dialog = await openFor('played', 'Edit', 'Edit profile: played');
        const section = await within(dialog).findByLabelText('Section');
        expect(section).toHaveValue('BSIT-2A');
        expect(within(dialog).getByLabelText('First name')).toHaveValue('Ana');

        userEvent.clear(section);
        userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

        expect(await within(dialog).findByText('Section is required.')).toBeInTheDocument();
        expect(posts()).toHaveLength(0);
    });

    test('saves the trimmed profile for that account, then closes and reloads the list', async () => {
        backend({ ...savedStudent, 'POST /api/students?userId=3': reply(200, { ...studentProfile, firstName: 'Ann' }) });
        render(<AdminManageUsers />);
        await screen.findByText('played');

        const dialog = await openFor('played', 'Edit', 'Edit profile: played');
        const firstName = await within(dialog).findByLabelText('First name');
        userEvent.clear(firstName);
        userEvent.type(firstName, '  Ann ');
        userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

        expect(await screen.findByText('Saved the profile for played.')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(posts()).toHaveLength(1);
        expect(JSON.parse(posts()[0][1].body)).toEqual({
            firstName: 'Ann', lastName: 'Reyes', universityEmail: 'ana@uni.example.invalid',
            course: 'BSIT', yearLevel: '2', className: 'IT 2', section: 'BSIT-2A',
        });
        await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));

        axios.get.mockResolvedValue({ data: [] });
        userEvent.click(screen.getByRole('button', { name: 'Students' }));
        expect(await screen.findByText('No student data found.')).toBeInTheDocument();
        expect(screen.queryByText('Saved the profile for played.')).not.toBeInTheDocument();
    });

    test("keeps the dialog open with the server's reason when the save is refused", async () => {
        const refusal = 'Only student accounts have a student profile.';
        backend({ ...savedStudent, 'POST /api/students?userId=3': reply(400, { status: 400, message: refusal }) });
        render(<AdminManageUsers />);
        await screen.findByText('played');

        const dialog = await openFor('played', 'Edit', 'Edit profile: played');
        await within(dialog).findByLabelText('Section');
        userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

        expect(await within(dialog).findByText(refusal)).toBeInTheDocument();
        await expect(waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 1000 }))
            .rejects.toThrow();
        expect(screen.queryByText(/Saved the profile/)).not.toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled();
        expect(within(dialog).getByLabelText('Section')).toBeEnabled();
    });

    test("typing clears a field's error; Cancel drops the change, and reopening starts clean", async () => {
        backend(savedStudent);
        render(<AdminManageUsers />);
        await screen.findByText('played');

        let dialog = await openFor('played', 'Edit', 'Edit profile: played');
        const section = await within(dialog).findByLabelText('Section');
        userEvent.clear(section);
        userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
        await within(dialog).findByText('Section is required.');
        userEvent.type(section, 'X');
        expect(within(dialog).queryByText('Section is required.')).not.toBeInTheDocument();
        userEvent.clear(section);
        userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
        await within(dialog).findByText('Section is required.');
        userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        dialog = await openFor('played', 'Edit', 'Edit profile: played');
        expect(await within(dialog).findByDisplayValue('BSIT-2A')).toBeInTheDocument();
        expect(within(dialog).queryByText('Section is required.')).not.toBeInTheDocument();
    });

    test("another account's form never shows the last one's values while it loads", async () => {
        const pending = new Promise(() => {});
        backend({ ...savedStudent, 'GET /api/users/id/2': pending, 'GET /api/teachers/user/2': pending });
        render(<AdminManageUsers />);
        await screen.findByText('played');

        let dialog = await openFor('played', 'Edit', 'Edit profile: played');
        await within(dialog).findByDisplayValue('Ana');
        userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        dialog = await openFor('new-teacher', 'Edit', 'Edit profile: new-teacher');
        expect(within(dialog).getByRole('progressbar')).toBeInTheDocument();
        expect(within(dialog).queryByDisplayValue('Ana')).not.toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    });
});

describe('Reset password', () => {
    test('is offered for students and teachers, not admins', async () => {
        render(<AdminManageUsers />);
        await screen.findByText('played');

        expect(within(rowOf('admin')).getByRole('button', { name: 'Reset password' })).toBeDisabled();
        expect(within(rowOf('new-teacher')).getByRole('button', { name: 'Reset password' })).toBeEnabled();
        expect(within(rowOf('played')).getByRole('button', { name: 'Reset password' })).toBeEnabled();
    });

    test('shows the temporary password, then marks the account without reloading the list', async () => {
        backend({ 'POST /api/users/3/password-reset': reply(200, { temporaryPassword: 'k7m2p9q4rs' }) });
        render(<AdminManageUsers />);
        await screen.findByText('played');
        expect(within(rowOf('played')).getByText('No')).toBeInTheDocument();

        const dialog = await openFor('played', 'Reset password', 'Reset password');
        expect(dialog).toHaveTextContent('Give played a temporary password?');
        userEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }));

        expect(await within(dialog).findByLabelText('Temporary password')).toHaveValue('k7m2p9q4rs');
        userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(within(rowOf('played')).getByText('Yes')).toBeInTheDocument();
        expect(posts()).toHaveLength(1);
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    test("names the person on the Students tab, and a refusal leaves the row as it was", async () => {
        const refusal = 'Account not found.';
        const studentRows = [{ studentId: 3, user: users[2], ...studentProfile }];
        axios.get.mockImplementation(async (url) => ({ data: url.endsWith('/api/students') ? studentRows : users }));
        backend({ 'POST /api/users/3/password-reset': reply(404, { status: 404, message: refusal }) });
        render(<AdminManageUsers />);
        userEvent.click(await screen.findByRole('button', { name: 'Students' }));
        await screen.findByText('BSIT-2A');

        const dialog = await openFor('Ana', 'Reset password', 'Reset password');
        expect(dialog).toHaveTextContent('Give Ana Reyes (played) a temporary password?');
        userEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }));

        expect(await within(dialog).findByText(refusal)).toBeInTheDocument();
        userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        userEvent.click(within(rowOf('Ana')).getByRole('button', { name: 'expand row' }));
        expect(await screen.findByText((_, line) => line?.textContent === 'Temp Password: No')).toBeInTheDocument();
    });
});
