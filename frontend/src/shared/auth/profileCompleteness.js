// shared/auth/profileCompleteness.js
//
// Creating an account also creates an empty profile row for it, so a profile
// that exists is not necessarily filled in. A profile is complete when every
// field its details form asks for has a value. The login page and the route
// guard send anyone whose profile is incomplete to that form.

const STUDENT_FIELDS = ['firstName', 'lastName', 'universityEmail', 'course', 'yearLevel', 'className', 'section'];
const TEACHER_FIELDS = ['firstName', 'lastName', 'institution', 'subject'];

// The forms validate with this too, so a value the form accepts always
// counts as filled here, and a saved form can never send its user back to it.
export const isFilled = (value) => value != null && String(value).trim() !== '';

const hasEvery = (profile, fields) =>
    profile != null && typeof profile === 'object' && fields.every((field) => isFilled(profile[field]));

export const isStudentProfileComplete = (profile) => hasEvery(profile, STUDENT_FIELDS);

export const isTeacherProfileComplete = (profile) => hasEvery(profile, TEACHER_FIELDS);
