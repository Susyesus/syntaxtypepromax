import { eraseTyped, matchingWord, SWALLOWED_KEYS } from './typedInput';

describe('eraseTyped', () => {
    test.each([
        ['printf(', {}, 'printf'],
        ['a', {}, ''],
        ['', {}, ''],
        ['int main', { ctrlKey: true }, 'int '],
        ['int main  ', { ctrlKey: true }, 'int '],
        ['printf(', { ctrlKey: true }, 'printf'],
        ['x == ', { altKey: true }, 'x '],
        ['for (int i', { metaKey: true }, ''],
        ['', { ctrlKey: true }, ''],
    ])('%j with %j leaves %j', (typed, keys, left) => {
        expect(eraseTyped(typed, keys)).toBe(left);
    });
});

describe('matchingWord', () => {
    const words = [
        { id: 1, text: 'pritnf', expected: 'printf' },
        { id: 2, text: 'int x;', groupId: 'g', seqOrder: 1 },
        { id: 3, text: 'int y;', groupId: 'g', seqOrder: 0 },
        { id: 4, text: 'return' },
    ];

    test('matches the answer, not the text that fell', () => {
        expect(matchingWord(words, 'prin', {})?.id).toBe(1);
        expect(matchingWord(words, 'prit', {})).toBeUndefined();
    });

    test('a line of a sequence matches only on its turn', () => {
        expect(matchingWord(words, 'int ', {})?.id).toBe(3);
        expect(matchingWord(words, 'int ', { g: 1 })?.id).toBe(2);
    });
});

test('Enter, Tab, Delete and the caret keys are swallowed; Backspace is not', () => {
    ['Enter', 'Tab', 'Delete', 'ArrowLeft', 'Home', 'End'].forEach((key) => expect(SWALLOWED_KEYS.has(key)).toBe(true));
    expect(SWALLOWED_KEYS.has('Backspace')).toBe(false);
});
