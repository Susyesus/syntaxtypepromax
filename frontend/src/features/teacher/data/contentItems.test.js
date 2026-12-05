import { BUG_CATEGORY_LABELS } from '../../falling-code/data/bugCategories';
import { BUG_KINDS, FORM, bugKindOf, checkDraft, formFor, payloadObject } from './contentItems';

const draft = (game, itemType, payload, extra = {}) => ({
    contentId: null, game, bank: 'PRACTICE', itemType, externalId: 'X-1', topic: '', difficulty: 'easy',
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload), active: true, position: null, ...extra,
});
const savedPayload = (result) => JSON.parse(result.dto.payload);

describe('formFor', () => {
    test.each([
        ['FALLING', 'BUGGY_LINE', {}, FORM.BUG],
        ['FALLING', 'WRONG_WORD', {}, FORM.BUG],
        ['FALLING', 'WORD', {}, FORM.JSON],
        ['FALLING', 'SEQUENCE', {}, FORM.JSON],
        ['TRANSLATION', 'PROMPT', {}, FORM.PROMPT],
        ['SNIPER', 'DRILL', {}, FORM.JSON],
        ['TRANSLATION', 'PROMPT', '{"prompt": ', FORM.JSON],
        ['FALLING', 'BUGGY_LINE', '["a"]', FORM.JSON],
    ])('%s %s with %j gets the %s editor', (game, type, payload, form) => {
        expect(formFor(draft(game, type, payload))).toBe(form);
    });
});

test('payloadObject takes only a JSON object', () => {
    expect(payloadObject('{"a":1}')).toEqual({ a: 1 });
    expect(payloadObject('null')).toBeNull();
    expect(payloadObject('[1]')).toBeNull();
    expect(payloadObject('{')).toBeNull();
});

test('every kind of bug has a label', () => {
    expect(BUG_KINDS).toEqual([
        'missing-terminator', 'mismatched-delimiter', 'incorrect-keyword', 'malformed-declaration', 'wrong-operator', 'other',
    ]);
    BUG_KINDS.forEach((kind) => expect(BUG_CATEGORY_LABELS[kind]).toEqual(expect.any(String)));
});

describe('bugKindOf, as the game counts a miss', () => {
    test("the item's own tag", () => {
        expect(bugKindOf(draft('FALLING', 'BUGGY_LINE', {}, { topic: 'Wrong operator' }), { category: 'missing-terminator' }))
            .toBe('missing-terminator');
    });
    test('else the topic older items carried it in, spelled loosely', () => {
        expect(bugKindOf(draft('FALLING', 'BUGGY_LINE', {}, { topic: 'Wrong Operator' }), {})).toBe('wrong-operator');
        expect(bugKindOf(draft('FALLING', 'BUGGY_LINE', {}, { topic: 'missing semicolon' }), {})).toBe('other');
    });
    test("else its pool's: misspelled words are incorrect keywords", () => {
        expect(bugKindOf(draft('FALLING', 'BUGGY_LINE', {}), {})).toBe('other');
        expect(bugKindOf(draft('FALLING', 'WRONG_WORD', {}), {})).toBe('incorrect-keyword');
    });
});

describe('checkDraft for a bug', () => {
    test('saves the lines trimmed and the kind in the payload, keeps other keys, and clears the topic', () => {
        const result = checkDraft(draft('FALLING', 'BUGGY_LINE',
            { buggy: ' if (x = 10) ', correct: 'if (x == 10)', hint: 'compare' }, { topic: 'Wrong operator' }));

        expect(savedPayload(result)).toEqual({ buggy: 'if (x = 10)', correct: 'if (x == 10)', hint: 'compare', category: 'wrong-operator' });
        expect(result.dto).toMatchObject({ game: 'FALLING', itemType: 'BUGGY_LINE', externalId: 'X-1', topic: null, difficulty: 'easy' });
    });

    test('a picked kind wins over the topic', () => {
        const result = checkDraft(draft('FALLING', 'BUGGY_LINE',
            { buggy: 'int x 5;', correct: 'int x = 5;', category: 'malformed-declaration' }, { topic: 'wrong-operator' }));
        expect(savedPayload(result).category).toBe('malformed-declaration');
    });

    test('needs both lines, and a fix that differs', () => {
        expect(checkDraft(draft('FALLING', 'BUGGY_LINE', { buggy: '', correct: 7 })).errors)
            .toEqual({ buggy: 'Required.', correct: 'Required.' });
        expect(checkDraft(draft('FALLING', 'WRONG_WORD', { buggy: 'retrun', correct: ' retrun' })).errors)
            .toEqual({ correct: 'The fix must differ from the buggy line.' });
    });
});

describe('checkDraft for a Translation prompt', () => {
    const prompt = (fields) => draft('TRANSLATION', 'PROMPT', { prompt: 'Decrease lives by one.', solution: 'lives--;', ...fields });

    test('keeps the other answers trimmed, without blanks, repeats or the solution', () => {
        const result = checkDraft(prompt({ acceptedVariants: [' --lives; ', '', 'lives -= 1;', '--lives;', 'lives--;'], damage: 15 }));
        expect(savedPayload(result)).toEqual({
            prompt: 'Decrease lives by one.', solution: 'lives--;', acceptedVariants: ['--lives;', 'lives -= 1;'], damage: 15,
        });
    });

    test('leaves acceptedVariants out when there are none, and keeps keys the form does not show', () => {
        const result = checkDraft(prompt({ acceptedVariants: ['', '  '], id: 'P-9', topic: 'operators' }));
        expect(savedPayload(result)).toEqual({ prompt: 'Decrease lives by one.', solution: 'lives--;', id: 'P-9', topic: 'operators' });
    });

    test('needs a prompt and an expected answer', () => {
        expect(checkDraft(prompt({ prompt: ' ', solution: undefined })).errors)
            .toEqual({ prompt: 'Required.', solution: 'Required.' });
    });

    test('takes at most 10 other answers of 300 characters each', () => {
        const eleven = Array.from({ length: 11 }, (_, i) => `lives -= ${i + 1};`);
        expect(checkDraft(prompt({ acceptedVariants: eleven })).errors)
            .toEqual({ acceptedVariants: 'At most 10 other answers.' });
        expect(checkDraft(prompt({ acceptedVariants: ['x'.repeat(301)] })).errors)
            .toEqual({ acceptedVariants: 'Each answer must be at most 300 characters.' });
    });

    test.each([0, 101, 2.5, '10'])('refuses a damage of %j', (damage) => {
        expect(checkDraft(prompt({ damage })).errors).toEqual({ damage: 'A whole number from 1 to 100.' });
    });
});

test('checkDraft for any other item only checks that the JSON parses', () => {
    expect(checkDraft(draft('SNIPER', 'DRILL', '{"code": "int x')).errors).toEqual({ payload: 'Payload is not valid JSON.' });
    const result = checkDraft(draft('SNIPER', 'DRILL', '{"code":"int x = 5_","answers":[";"]}', { topic: '', difficulty: '' }));
    expect(result.dto).toMatchObject({ payload: '{"code":"int x = 5_","answers":[";"]}', topic: null, difficulty: null });
});
