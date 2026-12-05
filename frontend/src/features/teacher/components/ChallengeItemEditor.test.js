import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ChallengeItemEditor from './ChallengeItemEditor';
import { blankItem } from '../data/classChallenges';

const edit = (item, errors = {}) => {
    const onChange = jest.fn();
    render(
        <ChallengeItemEditor
            game="TRANSLATION" item={{ ...blankItem('TRANSLATION'), ...item }} index={0} count={1}
            errors={errors} showErrors onChange={onChange} onMove={jest.fn()} onRemove={jest.fn()}
        />,
    );
    return onChange;
};

test("a Translation question's other accepted answers are one per line", () => {
    const onChange = edit({ prompt: 'Add one to x.', solution: 'x++;', acceptedVariants: ['x += 1;', '++x;'] });
    const field = screen.getByLabelText('Also accept (optional)');

    expect(field).toHaveValue('x += 1;\n++x;');

    fireEvent.change(field, { target: { value: 'x += 1;\n++x;\nx = x + 1;' } });
    expect(onChange).toHaveBeenLastCalledWith({ acceptedVariants: ['x += 1;', '++x;', 'x = x + 1;'] });
});

test('a new question starts with the field empty, and its error shows under it', () => {
    edit({}, { acceptedVariants: 'At most 10 other answers.' });

    expect(screen.getByLabelText('Also accept (optional)')).toHaveValue('');
    expect(screen.getByText('At most 10 other answers.')).toBeInTheDocument();
});
