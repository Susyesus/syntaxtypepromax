import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import AdminManageUsers from './AdminManageUsers';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), delete: jest.fn() }));
jest.mock('../../../shared/api/client', () => ({ API_BASE: 'https://api.example.test' }));
jest.mock('../../../shared/auth/AuthUtils', () => ({ getAuthToken: () => 'token' }));

const API = 'https://api.example.test';
const SESSIONS_REFUSAL = 'This account has saved game sessions, so deleting it would delete study data.';

// The shape GET /api/users returns: the flag is tempPassword, not isTempPassword.
const users = [
    { userId: 1, username: 'admin', email: 'admin@example.invalid', userRole: 'ADMIN', tempPassword: false, createdAt: '2026-12-01T09:00:00' },
    { userId: 2, username: 'new-teacher', email: 'teacher@example.invalid', userRole: 'TEACHER', tempPassword: true, createdAt: '2026-12-02T09:00:00' },
    { userId: 3, username: 'played', email: 'student@example.invalid', userRole: 'STUDENT', tempPassword: false, createdAt: '2026-12-03T09:00:00' },
];

const rowOf = (username) => screen.getByRole('row', { name: new RegExp(`\\b${username}\\b`) });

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
