import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AnswerFeedback, { markedAnswer } from "./AnswerFeedback";

describe("markedAnswer", () => {
    test("marks the wrong token between what comes before and after it", () => {
        expect(markedAnswer("if (a = b)", { start: 6, end: 7 })).toEqual([
            { text: "if (a ", mark: false },
            { text: "=", mark: true },
            { text: " b)", mark: false },
        ]);
    });

    test("marks an empty place where a token is missing, even at the very end", () => {
        expect(markedAnswer("x = 1", { start: 5, end: 5 })).toEqual([
            { text: "x = 1", mark: false },
            { text: "", mark: true },
        ]);
    });

    test("marks nothing when the offsets don't fit the answer", () => {
        const plain = [{ text: "x = 1;", mark: false }];
        expect(markedAnswer("x = 1;", null)).toEqual(plain);
        expect(markedAnswer("x = 1;", { start: 2, end: 99 })).toEqual(plain);
        expect(markedAnswer("x = 1;", { start: 4, end: 3 })).toEqual(plain);
        expect(markedAnswer("x = 1;", { start: -1, end: 1 })).toEqual(plain);
        expect(markedAnswer("x = 1;", { start: "2", end: 3 })).toEqual(plain);
    });
});

// Continue takes focus on mount, and MUI mounts its focus ripple a tick later;
// waiting for the button to have focus lets that settle inside act().
const renderPanel = async (props) => {
    render(<AnswerFeedback onContinue={() => {}} {...props} />);
    await waitFor(() => expect(screen.getByText("Continue")).toHaveFocus());
};

describe("the panel", () => {
    test("shows the answer with the token marked, the hint, and goes on with Continue", async () => {
        const onContinue = jest.fn();
        await renderPanel({ answer: "int Lives = 3;", text: "Expected `lives` here, not `Lives`.", token: { start: 4, end: 9 }, onContinue });

        expect(screen.getByText("Lives", { selector: "mark" })).toBeInTheDocument();
        expect(screen.getByText("Expected `lives` here, not `Lives`.")).toBeInTheDocument();
        fireEvent.click(screen.getByText("Continue"));
        expect(onContinue).toHaveBeenCalledTimes(1);
    });

    test("says when nothing was typed, and where the missing token goes", async () => {
        await renderPanel({ answer: "", text: "Your answer is empty.", token: { start: 0, end: 0 } });
        expect(screen.getByText(/nothing typed/)).toBeInTheDocument();
        expect(screen.getByTitle("Something is missing here")).toBeInTheDocument();
    });
});
