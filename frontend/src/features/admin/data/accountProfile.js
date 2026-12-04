// What Manage Users shows and edits about an account. An admin can edit the
// profile of a student or a teacher; login details are never edited here. The
// backend applies the same rules: every field required, spaces trimmed, and a
// profile only for the matching kind of account.

import { authFetch } from '../../../shared/api/authFetch';
import { isFilled } from '../../../shared/auth/profileCompleteness';

const NAME_FIELDS = [
    { name: 'firstName', label: 'First name' },
    { name: 'lastName', label: 'Last name' },
];

const PROFILES = {
    STUDENT: {
        read: (userId) => `/api/students/user/${userId}`,
        save: (userId) => `/api/students?userId=${userId}`,
        fields: [
            ...NAME_FIELDS,
            { name: 'universityEmail', label: 'University email' },
            { name: 'course', label: 'Course' },
            { name: 'yearLevel', label: 'Year level' },
            { name: 'className', label: 'Class name' },
            { name: 'section', label: 'Section' },
        ],
    },
    TEACHER: {
        read: (userId) => `/api/teachers/user/${userId}`,
        save: (userId) => `/api/teachers?userId=${userId}`,
        fields: [
            ...NAME_FIELDS,
            { name: 'institution', label: 'Institution' },
            { name: 'subject', label: 'Subject' },
        ],
    },
    // Admins rarely have a profile and it can't be edited here, but View shows one.
    ADMIN: {
        read: (userId) => `/api/admins/user/${userId}`,
        fields: NAME_FIELDS,
    },
};

const LOAD_ERROR = "Couldn't load this account. Please try again.";
const SAVE_ERROR = "Couldn't save the profile. Please try again.";
const FORBIDDEN = 'You do not have permission to do this.';
const GONE = 'This account no longer exists.';

export const profileFields = (role) => PROFILES[role]?.fields || [];

export const canEditProfile = (role) => Boolean(PROFILES[role]?.save);

export const formFromProfile = (role, profile) => Object.fromEntries(
    profileFields(role).map(({ name }) => [name, profile?.[name] == null ? '' : String(profile[name])]),
);

export const validateProfile = (role, form) => Object.fromEntries(
    profileFields(role)
        .filter(({ name }) => !isFilled(form?.[name]))
        .map(({ name, label }) => [name, `${label} is required.`]),
);

export const profilePayload = (role, form) => Object.fromEntries(
    profileFields(role).map(({ name }) => [name, String(form?.[name] ?? '').trim()]),
);

// undefined when the body isn't JSON (an HTML page, or nothing at all), which
// is a failure; null is a real answer: the account or profile doesn't exist.
const bodyOf = (res) => res.json().catch(() => undefined);

const failure = (status, body, fallback) => {
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    return { ok: false, status, message: status === 403 ? FORBIDDEN : message || fallback };
};

async function get(path) {
    const res = await authFetch(path);
    return { res, body: await bodyOf(res) };
}

/** The account and, if its kind has one, its profile (null when not created yet). */
export async function loadAccount(userId, role) {
    const profile = PROFILES[role];
    let account;
    let found;
    try {
        [account, found] = await Promise.all([
            get(`/api/users/id/${userId}`),
            profile ? get(profile.read(userId)) : null,
        ]);
    } catch {
        return { ok: false, message: LOAD_ERROR };
    }
    for (const reply of [account, found]) {
        if (reply && !reply.res.ok) return failure(reply.res.status, reply.body, LOAD_ERROR);
        if (reply && reply.body === undefined) return { ok: false, message: LOAD_ERROR };
    }
    if (account.body === null) return { ok: false, status: 404, message: GONE };
    return { ok: true, account: account.body, profile: found ? found.body : null };
}

export async function saveProfile(userId, role, form) {
    const profile = PROFILES[role];
    if (!profile?.save) return { ok: false, message: 'This account has no profile to edit.' };
    let res;
    try {
        res = await authFetch(profile.save(userId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(profilePayload(role, form)),
        });
    } catch {
        return { ok: false, message: SAVE_ERROR };
    }
    const body = await bodyOf(res);
    return res.ok ? { ok: true, profile: body ?? null } : failure(res.status, body, SAVE_ERROR);
}
