import { useEffect, useRef } from "react";

// Focus the guard never takes back: another text field, or anything inside a
// dialog or a menu, whose own focus trap would fight it frame after frame.
const KEEPS_ITS_FOCUS = [
    "input", "select", "textarea", "[contenteditable='true']",
    "[role='dialog']", "[role='alertdialog']", "[aria-modal='true']",
    "[role='menu']", "[role='listbox']", "[role='presentation']",
].join(",");

const keepsItsFocus = (el, input) =>
    el instanceof Element && el !== input && el.closest(KEEPS_ITS_FOCUS) !== null;

/**
 * Keeps a game's typing input receiving every keystroke (SRS 3.4 Reliability,
 * Keystroke Capture; SDD 10.3). While `active`:
 *  - the input has focus; a blur gives it back on the next frame, or when the
 *    tab is shown again (the browser itself restores it when the window is);
 *  - a key pressed while focus is elsewhere on the page goes to
 *    `onStrayKey(event)` instead of being lost, and the input takes focus back;
 *  - each blur calls `onFocusLoss()`, so the game can count them.
 */
export function useKeystrokeFocusGuard(inputRef, { active, onFocusLoss, onStrayKey }) {
    // Read at event time, not when the listeners were added: the round can
    // end, and unmount the input, before the effect below cleans up.
    const activeRef = useRef(active);
    activeRef.current = active;
    const handlersRef = useRef({ onFocusLoss, onStrayKey });
    handlersRef.current = { onFocusLoss, onStrayKey };

    useEffect(() => {
        const input = inputRef.current;
        if (!active || !input) return undefined;

        let frame = 0;
        const refocus = () => {
            const focused = document.activeElement;
            if (!activeRef.current || focused === input || keepsItsFocus(focused, input)) return;
            input.focus({ preventScroll: true });
        };
        const onBlur = (e) => {
            if (!activeRef.current) return;
            handlersRef.current.onFocusLoss?.();
            if (keepsItsFocus(e.relatedTarget, input)) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(refocus);
        };
        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") refocus();
        };
        const onKeyDown = (e) => {
            if (!activeRef.current || e.target === input || e.isComposing) return;
            if (keepsItsFocus(e.target, input)) return;
            handlersRef.current.onStrayKey?.(e);
            refocus();
        };

        refocus();
        input.addEventListener("blur", onBlur);
        document.addEventListener("visibilitychange", onVisibilityChange);
        document.addEventListener("keydown", onKeyDown, true);
        return () => {
            cancelAnimationFrame(frame);
            input.removeEventListener("blur", onBlur);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            document.removeEventListener("keydown", onKeyDown, true);
        };
    }, [active, inputRef]);
}
