import { isFilled, isStudentProfileComplete, isTeacherProfileComplete } from './profileCompleteness';

const student = {
    studentId: 7,
    user: { userId: 7, username: 'ana' },
    firstName: 'Ana',
    lastName: 'Reyes',
    universityEmail: 'ana@example.invalid',
    course: 'BSIT',
    yearLevel: '2',
    className: 'IT 2',
    section: 'BSIT-2A',
};

// What registration saves: every field empty except the sign-up email.
const registrationRow = {
    ...student,
    firstName: '',
    lastName: '',
    course: '',
    yearLevel: '',
    className: '',
    section: '',
};

const teacher = {
    teacherId: 3,
    firstName: 'Myra',
    lastName: 'Santos',
    institution: 'Example University',
    subject: 'Programming 1',
};

describe('isFilled', () => {
    test.each(['', '   ', '\t\n', null, undefined])('%p is not filled', (value) => {
        expect(isFilled(value)).toBe(false);
    });

    test.each(['a', ' Ana ', 2, '0'])('%p is filled', (value) => {
        expect(isFilled(value)).toBe(true);
    });
});

describe('isStudentProfileComplete', () => {
    test('a filled-in profile is complete', () => {
        expect(isStudentProfileComplete(student)).toBe(true);
    });

    test('the empty row registration creates is not', () => {
        expect(isStudentProfileComplete(registrationRow)).toBe(false);
    });

    test.each(['firstName', 'lastName', 'universityEmail', 'course', 'yearLevel', 'className', 'section'])(
        'a profile with a blank %s is not',
        (field) => {
            expect(isStudentProfileComplete({ ...student, [field]: '  ' })).toBe(false);
            expect(isStudentProfileComplete({ ...student, [field]: null })).toBe(false);
            const { [field]: _omitted, ...missing } = student;
            expect(isStudentProfileComplete(missing)).toBe(false);
        },
    );

    test('a year level sent as a number still counts', () => {
        expect(isStudentProfileComplete({ ...student, yearLevel: 2 })).toBe(true);
    });

    test.each([null, undefined, '', {}, []])('no profile (%p) is not complete', (profile) => {
        expect(isStudentProfileComplete(profile)).toBe(false);
    });
});

describe('isTeacherProfileComplete', () => {
    test('a filled-in profile is complete', () => {
        expect(isTeacherProfileComplete(teacher)).toBe(true);
    });

    test('the empty row account creation makes is not', () => {
        expect(isTeacherProfileComplete({ teacherId: 3, firstName: '', lastName: '', institution: '', subject: '' })).toBe(false);
    });

    test.each(['firstName', 'lastName', 'institution', 'subject'])('a profile with a blank %s is not', (field) => {
        expect(isTeacherProfileComplete({ ...teacher, [field]: ' ' })).toBe(false);
    });

    test('a student profile does not pass as a teacher one', () => {
        expect(isTeacherProfileComplete(student)).toBe(false);
    });
});
