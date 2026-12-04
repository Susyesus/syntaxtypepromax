// Text for the Manage Users delete dialog. The server decides what can be
// deleted, and when it refuses it says why, so that reason is shown as is.

const GENERIC_ERROR = 'Failed to delete the account. Please try again.';
const FORBIDDEN = 'You do not have permission to delete accounts.';

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

// Every tab's rows carry a username; only the Students and Teachers tabs have names.
export const accountLabel = (user) => {
    if (!user) return '';
    const username = trimmed(user.username) || `user #${user.userId}`;
    const name = [user.firstName, user.lastName].map(trimmed).filter(Boolean).join(' ');
    return name ? `${username} (${name})` : username;
};

export const deleteFailureMessage = (err) => {
    if (err?.response?.status === 403) return FORBIDDEN;
    return trimmed(err?.response?.data?.message) || GENERIC_ERROR;
};
