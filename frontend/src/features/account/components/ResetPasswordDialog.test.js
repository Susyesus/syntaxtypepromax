import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ResetPasswordDialog from './ResetPasswordDialog';
import { resetPassword } from '../data/passwordReset';

jest.mock('../data/passwordReset', () => ({ resetPassword: jest.fn() }));

const ana = { userId: 7, username: 'ana', name: 'Ana Reyes' };
const ben = { userId: 8, username: 'ben' };
const PASSWORD = 'k7m2p9q4rs';
const NOT_YOUR_STUDENT = 'You can only reset passwords for students in your classes.';

function Page({ onReset = () => {} }) {
    const [account, setAccount] = useState(null);
    return (
        <>
            <button type="button" onClick={() => setAccount(ana)}>Open Ana</button>
            <button type="button" onClick={() => setAccount(ben)}>Open Ben</button>
            <ResetPasswordDialog account={account} onClose={() => setAccount(null)} onReset={onReset} />
        </>
    );
}

const open = async (name = 'Open Ana') => {
    userEvent.click(screen.getByRole('button', { name }));
    return screen.findByRole('dialog', { name: 'Reset password' });
};

const resetIn = (dialog) => userEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }));

const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

// A closing dialog stays in the DOM for its ~200 ms exit, so only a dialog that
// is still there a second later stayed open.
const staysOpen = () => expect(gone()).rejects.toThrow();

const deferred = () => {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
};

let clipboard;

beforeEach(() => {
    jest.clearAllMocks();
    clipboard = { writeText: jest.fn().mockResolvedValue(undefined) };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
});

afterEach(() => {
    delete navigator.clipboard;
});

test('asks first, saying who and what a reset does', async () => {
    render(<Page />);

    const dialog = await open();

    expect(dialog).toHaveTextContent('Give Ana Reyes (ana) a temporary password?');
    expect(dialog).toHaveTextContent('signed out everywhere');
    expect(dialog).toHaveTextContent('choose a new password');
    expect(resetPassword).not.toHaveBeenCalled();
});

test('Cancel closes it without resetting anything', async () => {
    render(<Page />);
    const dialog = await open();

    userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await gone();
    expect(resetPassword).not.toHaveBeenCalled();
});

test('shows the temporary password once it is reset, and tells the page', async () => {
    resetPassword.mockResolvedValue({ ok: true, temporaryPassword: PASSWORD });
    const onReset = jest.fn();
    render(<Page onReset={onReset} />);
    const dialog = await open();

    resetIn(dialog);

    expect(await within(dialog).findByLabelText('Temporary password')).toHaveValue(PASSWORD);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The password for Ana Reyes (ana) was reset.');
    expect(dialog).toHaveTextContent("It won't be shown again.");
    expect(resetPassword).toHaveBeenCalledTimes(1);
    expect(resetPassword).toHaveBeenCalledWith(7);
    expect(onReset).toHaveBeenCalledWith(ana);
    expect(within(dialog).queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Copy' })).toHaveFocus();
});

test("can't be closed while the reset is under way", async () => {
    const pending = deferred();
    resetPassword.mockReturnValue(pending.promise);
    render(<Page />);
    const dialog = await open();

    resetIn(dialog);

    expect(within(dialog).getByRole('button', { name: 'Resetting…' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await staysOpen();

    pending.resolve({ ok: true, temporaryPassword: PASSWORD });
    expect(await within(dialog).findByLabelText('Temporary password')).toHaveValue(PASSWORD);
});

test("a click outside doesn't lose the password; Done closes the dialog", async () => {
    resetPassword.mockResolvedValue({ ok: true, temporaryPassword: PASSWORD });
    render(<Page />);
    const dialog = await open();
    resetIn(dialog);
    await within(dialog).findByLabelText('Temporary password');

    // A click outside lands on the dialog's container, which has no role or name to find it by.
    // eslint-disable-next-line testing-library/no-node-access
    userEvent.click(document.querySelector('.MuiDialog-container'));
    await staysOpen();
    expect(within(dialog).getByLabelText('Temporary password')).toHaveValue(PASSWORD);

    userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await gone();
});

test("a refused reset shows the server's reason and can be tried again", async () => {
    resetPassword
        .mockResolvedValueOnce({ ok: false, status: 403, message: NOT_YOUR_STUDENT })
        .mockResolvedValueOnce({ ok: true, temporaryPassword: PASSWORD });
    const onReset = jest.fn();
    render(<Page onReset={onReset} />);
    const dialog = await open();

    resetIn(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NOT_YOUR_STUDENT);
    expect(onReset).not.toHaveBeenCalled();
    expect(within(dialog).queryByLabelText('Temporary password')).not.toBeInTheDocument();

    resetIn(dialog);

    expect(await within(dialog).findByLabelText('Temporary password')).toHaveValue(PASSWORD);
    expect(within(dialog).queryByText(NOT_YOUR_STUDENT)).not.toBeInTheDocument();
    expect(onReset).toHaveBeenCalledTimes(1);
});

test('Copy puts the password on the clipboard', async () => {
    resetPassword.mockResolvedValue({ ok: true, temporaryPassword: PASSWORD });
    render(<Page />);
    const dialog = await open();
    resetIn(dialog);
    await within(dialog).findByLabelText('Temporary password');

    userEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));

    expect(await within(dialog).findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(clipboard.writeText).toHaveBeenCalledWith(PASSWORD);
});

test('says to copy it by hand when the clipboard refuses', async () => {
    clipboard.writeText.mockRejectedValue(new Error('Write permission denied.'));
    resetPassword.mockResolvedValue({ ok: true, temporaryPassword: PASSWORD });
    render(<Page />);
    const dialog = await open();
    resetIn(dialog);
    await within(dialog).findByLabelText('Temporary password');

    userEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));

    expect(await within(dialog).findByText(/Select the password and copy it yourself/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Copy' })).toBeInTheDocument();
});

test('opening it again asks again and never shows the last password', async () => {
    resetPassword.mockResolvedValue({ ok: true, temporaryPassword: PASSWORD });
    render(<Page />);
    let dialog = await open();
    resetIn(dialog);
    await within(dialog).findByLabelText('Temporary password');
    userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await gone();

    dialog = await open('Open Ben');

    expect(dialog).toHaveTextContent('Give ben a temporary password?');
    expect(within(dialog).queryByLabelText('Temporary password')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue(PASSWORD)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Reset password' })).toBeEnabled();
});

test("reopened for someone else while it's still closing, it starts over", async () => {
    resetPassword.mockResolvedValue({ ok: true, temporaryPassword: PASSWORD });
    render(<Page />);
    const dialog = await open();
    resetIn(dialog);
    await within(dialog).findByLabelText('Temporary password');

    userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    userEvent.click(screen.getByRole('button', { name: 'Open Ben', hidden: true }));

    const reopened = await screen.findByRole('dialog', { name: 'Reset password' });
    expect(reopened).toHaveTextContent('Give ben a temporary password?');
    expect(reopened).not.toHaveTextContent('was reset');
    expect(screen.queryByDisplayValue(PASSWORD)).not.toBeInTheDocument();
});
