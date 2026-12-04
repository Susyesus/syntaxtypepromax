// shared/auth/newPasswordGate.js
//
// After a reset, the account signs in with a temporary password and has to
// choose its own before it can use anything else. A brand-new teacher also
// starts with a temporary password, but sets the real one on the account setup
// page along with a username, so a teacher without a finished profile is left
// to that page.

export const NEW_PASSWORD_PATH = '/account/new-password';

export const mustChooseNewPassword = ({ userRole, isTempPassword, isTeacherProfileComplete }) =>
    Boolean(isTempPassword) && !(userRole === 'TEACHER' && !isTeacherProfileComplete);

// What the route guard does on this path: { redirectTo } to send them
// elsewhere, { showPage: true } to show the new-password page without the
// other checks, or {} to carry on with them.
export function newPasswordGate(status, pathname) {
    if (mustChooseNewPassword(status)) {
        return pathname === NEW_PASSWORD_PATH ? { showPage: true } : { redirectTo: NEW_PASSWORD_PATH };
    }
    return pathname === NEW_PASSWORD_PATH ? { redirectTo: '/dashboard' } : {};
}
