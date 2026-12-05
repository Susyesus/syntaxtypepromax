import React, { useRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { useKeystrokeFocusGuard } from './useKeystrokeFocusGuard';

function Round({ active, onFocusLoss, onStrayKey }) {
    const inputRef = useRef(null);
    useKeystrokeFocusGuard(inputRef, { active, onFocusLoss, onStrayKey });
    return (
        <div>
            <textarea ref={inputRef} aria-label="typing" />
            <button>Menu</button>
            <input aria-label="search" />
            <div role="dialog"><button>OK</button></div>
        </div>
    );
}

let frames;
const runFrames = () => {
    const due = frames;
    frames = new Map();
    due.forEach((callback) => callback());
};

let onFocusLoss;
let onStrayKey;
const renderRound = (active = true) =>
    render(<Round active={active} onFocusLoss={onFocusLoss} onStrayKey={onStrayKey} />);
const typing = () => screen.getByLabelText('typing');

beforeEach(() => {
    frames = new Map();
    let nextFrame = 1;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        frames.set(nextFrame, callback);
        return nextFrame++;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => frames.delete(id));
    onFocusLoss = jest.fn();
    onStrayKey = jest.fn();
});

afterEach(() => jest.restoreAllMocks());

test('focuses the input when the round starts', () => {
    renderRound();

    expect(typing()).toHaveFocus();
});

test('a blur is counted and the input takes focus back on the next frame', () => {
    renderRound();

    typing().blur();
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
    expect(typing()).not.toHaveFocus();

    runFrames();
    expect(typing()).toHaveFocus();
});

test('a button that took focus gives it back', () => {
    renderRound();

    screen.getByText('Menu').focus();
    runFrames();

    expect(onFocusLoss).toHaveBeenCalledTimes(1);
    expect(typing()).toHaveFocus();
});

test('another text field, or a dialog, keeps the focus it took, though the loss is counted', () => {
    renderRound();

    screen.getByLabelText('search').focus();
    runFrames();
    expect(screen.getByLabelText('search')).toHaveFocus();

    typing().focus();
    screen.getByText('OK').focus();
    runFrames();
    expect(screen.getByText('OK')).toHaveFocus();
    expect(onFocusLoss).toHaveBeenCalledTimes(2);
});

test('the tab being shown again gives the input focus', () => {
    renderRound();

    typing().blur();
    jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(typing()).toHaveFocus();
});

test('a key pressed while focus is elsewhere is handed over, and focus comes back', () => {
    renderRound();
    typing().blur();

    fireEvent.keyDown(document.body, { key: 'x' });

    expect(onStrayKey).toHaveBeenCalledTimes(1);
    expect(onStrayKey.mock.calls[0][0].key).toBe('x');
    expect(typing()).toHaveFocus();
});

test('keys on the input itself, another text field, a dialog, or mid-composition are not handed over', () => {
    renderRound();

    fireEvent.keyDown(typing(), { key: 'a' });
    fireEvent.keyDown(screen.getByLabelText('search'), { key: 'b' });
    fireEvent.keyDown(screen.getByText('OK'), { key: 'c' });
    fireEvent.keyDown(document.body, { key: 'd', isComposing: true });

    expect(onStrayKey).not.toHaveBeenCalled();
});

test('a paused or finished round neither counts, refocuses nor takes keys', () => {
    const { rerender } = renderRound();
    typing().blur();
    rerender(<Round active={false} onFocusLoss={onFocusLoss} onStrayKey={onStrayKey} />);
    runFrames();
    expect(typing()).not.toHaveFocus();

    screen.getByText('Menu').focus();
    typing().focus();
    typing().blur();
    fireEvent.keyDown(document.body, { key: 'x' });
    fireEvent(document, new Event('visibilitychange'));

    expect(onFocusLoss).toHaveBeenCalledTimes(1);
    expect(onStrayKey).not.toHaveBeenCalled();
    expect(typing()).not.toHaveFocus();
});
