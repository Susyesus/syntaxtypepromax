import { NEW_PASSWORD_PATH, mustChooseNewPassword, newPasswordGate } from './newPasswordGate';

const resetStudent = { userRole: 'STUDENT', isTempPassword: true, isTeacherProfileComplete: true };
const resetTeacher = { userRole: 'TEACHER', isTempPassword: true, isTeacherProfileComplete: true };
const newTeacher = { userRole: 'TEACHER', isTempPassword: true, isTeacherProfileComplete: false };
const student = { ...resetStudent, isTempPassword: false };
const teacher = { ...resetTeacher, isTempPassword: false };

describe('mustChooseNewPassword', () => {
    test.each([
        ['a student whose password was reset', resetStudent, true],
        ['a teacher whose password was reset', resetTeacher, true],
        ['an admin with a temporary password', { userRole: 'ADMIN', isTempPassword: true }, true],
        ['a brand-new teacher, who uses the setup page instead', newTeacher, false],
        ['a student with their own password', student, false],
        ['a teacher with their own password', teacher, false],
        ['a teacher with their own password and no profile', { ...newTeacher, isTempPassword: false }, false],
        ['a token without the flag', { userRole: 'STUDENT' }, false],
    ])('%s: %p', (_, status, expected) => {
        expect(mustChooseNewPassword(status)).toBe(expected);
    });
});

describe('newPasswordGate', () => {
    test.each(['/dashboard', '/profile', '/account/password', '/teacher-setup-account', '/student-details-form'])(
        'sends a reset account from %s to the new-password page',
        (pathname) => {
            expect(newPasswordGate(resetStudent, pathname)).toEqual({ redirectTo: NEW_PASSWORD_PATH });
            expect(newPasswordGate(resetTeacher, pathname)).toEqual({ redirectTo: NEW_PASSWORD_PATH });
        },
    );

    test('shows the page to a reset account without the other checks', () => {
        expect(newPasswordGate(resetStudent, NEW_PASSWORD_PATH)).toEqual({ showPage: true });
        expect(newPasswordGate(resetTeacher, NEW_PASSWORD_PATH)).toEqual({ showPage: true });
    });

    test('sends anyone else away from the page', () => {
        expect(newPasswordGate(student, NEW_PASSWORD_PATH)).toEqual({ redirectTo: '/dashboard' });
        expect(newPasswordGate(newTeacher, NEW_PASSWORD_PATH)).toEqual({ redirectTo: '/dashboard' });
    });

    test('leaves every other page to the other checks', () => {
        expect(newPasswordGate(student, '/profile')).toEqual({});
        expect(newPasswordGate(newTeacher, '/teacher-setup-account')).toEqual({});
        expect(newPasswordGate(newTeacher, '/dashboard')).toEqual({});
    });
});
