import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import TranslationTerminal from "./TranslationTerminal";
import { RoundError } from "../data/translationApi";

// A fake server with made-up prompts, so no real answer appears in a test file.
const mockApi = { startRound: jest.fn(), showPrompt: jest.fn(), checkAnswer: jest.fn() };
jest.mock("../data/translationApi", () => ({
    ...jest.requireActual("../data/translationApi"),
    translationApi: {
        startRound: (...a) => mockApi.startRound(...a),
        showPrompt: (...a) => mockApi.showPrompt(...a),
        checkAnswer: (...a) => mockApi.checkAnswer(...a),
    },
}));
jest.mock("react-router-dom", () => ({ useNavigate: () => jest.fn() }));
jest.mock("../../../shared/auth/AuthUtils", () => ({ getAuthToken: () => "token" }));
jest.mock("../../../shared/auth/JwtUtils", () => ({ getUserId: () => 7, getUserRole: () => "STUDENT" }));
const mockSubmitScore = jest.fn();
jest.mock("../../../shared/hooks/useScoreSubmission", () => ({
    useScoreSubmission: () => ({
        submitScore: mockSubmitScore, submitSeverity: "success", submitMessage: "", snackbarOpen: false, setSnackbarOpen: () => {},
    }),
}));
jest.mock("../../../shared/assessment/modes", () => ({
    ...jest.requireActual("../../../shared/assessment/modes"),
    canStartMode: () => true,
    recordAttempt: () => {},
}));
jest.mock("../../../shared/assessment/ModePickerCard", () => {
    const mockReact = require("react");
    return {
        __esModule: true,
        default: ({ onPick, ready }) => mockReact.createElement("div", null,
            mockReact.createElement("button", { disabled: !ready, onClick: () => onPick("PRACTICE") }, "Start Practice"),
            mockReact.createElement("button", { disabled: !ready, onClick: () => onPick("PRE_TEST") }, "Start Pre-Test")),
    };
});

const RIGHT = "x = 1;";
const fakePrompts = (n, prefix) => Array.from({ length: n }, (_, i) => ({
    id: `${prefix}-${i + 1}`, prompt: `Fake prompt ${prefix}-${i + 1}`, topic: "basics", difficulty: "easy", damage: 10,
}));
const PRACTICE = { attemptId: 41, mode: "PRACTICE", testSet: null, timeLimitSeconds: 20, prompts: fakePrompts(6, "FP") };
const PRE_TEST = { attemptId: 42, mode: "PRE_TEST", testSet: "translation-fake0001", timeLimitSeconds: 20, prompts: fakePrompts(16, "FT") };
const WRONG_REPLY = {
    isCorrect: false, timedOut: false, feedbackText: "Use `==` to compare. A single `=` stores a value.",
    mismatchedTokens: [{ index: 1, start: 2, end: 3, found: "=", expected: "==" }],
};

const shownIds = () => mockApi.showPrompt.mock.calls.map((c) => c[2]);
const lastShown = () => mockApi.showPrompt.mock.calls[mockApi.showPrompt.mock.calls.length - 1];
const box = () => screen.getByLabelText("Your C code");
// Waits for the next prompt: shown once more than there are answers, then on screen.
const promptOnScreen = async () => {
    await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(mockApi.checkAnswer.mock.calls.length + 1));
    const [, , id] = lastShown();
    await screen.findByText(`Fake prompt ${id}`);
    await waitFor(() => expect(box()).toBeEnabled());
    return id;
};
const type = (text) => fireEvent.change(box(), { target: { value: text } });
const enter = () => fireEvent.keyDown(box(), { key: "Enter" });
const answer = async (text) => {
    await promptOnScreen();
    const before = mockApi.checkAnswer.mock.calls.length;
    type(text);
    enter();
    await waitFor(() => expect(mockApi.checkAnswer).toHaveBeenCalledTimes(before + 1));
};
const lastPayload = () => mockSubmitScore.mock.calls[mockSubmitScore.mock.calls.length - 1][1];

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("tt:tutorial_seen", "1");
    mockSubmitScore.mockReset();
    mockApi.startRound.mockReset().mockImplementation(async (mode) => (mode === "PRACTICE" ? PRACTICE : PRE_TEST));
    mockApi.showPrompt.mockReset().mockImplementation(async (id, position, itemId) => ({ position, itemId }));
    mockApi.checkAnswer.mockReset().mockImplementation(async (id, position, itemId, studentAnswer) => (
        studentAnswer === RIGHT
            ? { isCorrect: true, timedOut: false, feedbackText: null, mismatchedTokens: [] }
            : WRONG_REPLY));
});

describe("Practice", () => {
    test("checks each answer on the server, and explains a wrong one before going on", async () => {
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Practice"));
        fireEvent.click(await screen.findByText("Syntax Slime"));

        await answer("x = 1");
        const [attemptId, position, itemId, typed, timedOut] = mockApi.checkAnswer.mock.calls[0];
        expect([attemptId, position, typed, timedOut]).toEqual([41, 0, "x = 1", false]);
        expect(itemId).toBe(lastShown()[2]);
        expect(mockApi.startRound).toHaveBeenCalledWith("PRACTICE");

        const panel = await screen.findByTestId("answer-feedback");
        expect(within(panel).getByText(WRONG_REPLY.feedbackText)).toBeInTheDocument();
        expect(within(panel).getByText("=", { selector: "mark" })).toBeInTheDocument();
        expect(mockApi.showPrompt).toHaveBeenCalledTimes(1);
        expect(box()).toBeDisabled();

        fireEvent.click(within(panel).getByText("Continue"));
        await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(2));
        expect(lastShown().slice(0, 2)).toEqual([41, 1]);
        expect(screen.queryByTestId("answer-feedback")).not.toBeInTheDocument();

        await answer(RIGHT);
        await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(3));
        expect(screen.queryByTestId("answer-feedback")).not.toBeInTheDocument();
        expect(lastShown().slice(0, 2)).toEqual([41, 2]);
    });

    test("ends in defeat after the last feedback, and saves the round by its id", async () => {
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Practice"));
        fireEvent.click(await screen.findByText("Syntax Slime"));

        await answer(RIGHT);
        // The Syntax Slime hits for 8: 13 wrong answers take 100 HP.
        for (let i = 0; i < 13; i++) {
            await answer("nope");
            fireEvent.click(await screen.findByText("Continue"));
        }
        expect(await screen.findByText("Defeated.")).toBeInTheDocument();
        expect(mockSubmitScore).toHaveBeenCalledTimes(1);
        expect(mockSubmitScore.mock.calls[0][0]).toBe("CODE_CHALLENGES");
        expect(lastPayload()).toMatchObject({ modeType: "PRACTICE", translationAttemptId: 41, correctCount: 1, totalCount: 14, testSet: null });
        expect(mockApi.checkAnswer.mock.calls.map((c) => c[1])).toEqual([...Array(14).keys()]);
    });

    test("a rematch is a new round on the server, straight into the fight", async () => {
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Practice"));
        fireEvent.click(await screen.findByText("Syntax Slime"));
        for (let i = 0; i < 13; i++) {
            await answer("nope");
            fireEvent.click(await screen.findByText("Continue"));
        }
        await screen.findByText("Defeated.");

        mockApi.startRound.mockResolvedValueOnce({ ...PRACTICE, attemptId: 77 });
        fireEvent.click(screen.getByText("Rematch"));
        await waitFor(() => expect(mockApi.startRound).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(lastShown().slice(0, 2)).toEqual([77, 0]));
        expect(screen.queryByText("Choose your enemy")).not.toBeInTheDocument();
    });
});

describe("Pre-Test", () => {
    test("plays the server's set in some order, without feedback, and saves it with its round and set", async () => {
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Pre-Test"));

        for (let i = 0; i < 16; i++) {
            await answer(i < 10 ? RIGHT : "nope");
            expect(screen.queryByTestId("answer-feedback")).not.toBeInTheDocument();
        }
        expect(await screen.findByText("Test complete")).toBeInTheDocument();

        expect(mockApi.startRound).toHaveBeenCalledWith("PRE_TEST");
        expect([...shownIds()].sort()).toEqual(PRE_TEST.prompts.map((p) => p.id).sort());
        expect(mockApi.showPrompt.mock.calls.map((c) => c[1])).toEqual([...Array(16).keys()]);
        expect(lastPayload()).toMatchObject({
            modeType: "PRE_TEST", translationAttemptId: 42, testSet: "translation-fake0001", correctCount: 10, totalCount: 16,
        });
    });
});

describe("the round's mechanics", () => {
    test("the prompt stays hidden until the server has noted it", async () => {
        let release;
        mockApi.showPrompt.mockImplementationOnce((id, position, itemId) => new Promise((resolve) => {
            release = () => resolve({ position, itemId });
        }));
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Pre-Test"));

        expect(await screen.findByText("Loading the next prompt…")).toBeInTheDocument();
        const [, , id] = lastShown();
        expect(screen.queryByText(`Fake prompt ${id}`)).not.toBeInTheDocument();
        expect(box()).toBeDisabled();

        await act(async () => release());
        expect(await screen.findByText(`Fake prompt ${id}`)).toBeInTheDocument();
        expect(box()).toBeEnabled();
    });

    test("when the timer runs out, it sends what was typed, as timed out", async () => {
        jest.useFakeTimers();
        try {
            render(<TranslationTerminal />);
            fireEvent.click(screen.getByText("Start Pre-Test"));
            await promptOnScreen();
            type("x = ");

            act(() => { jest.advanceTimersByTime(19000); });
            expect(mockApi.checkAnswer).not.toHaveBeenCalled();
            act(() => { jest.advanceTimersByTime(1100); });
            await waitFor(() => expect(mockApi.checkAnswer).toHaveBeenCalledTimes(1));
            expect(mockApi.checkAnswer.mock.calls[0].slice(3)).toEqual(["x = ", true]);
        } finally {
            jest.useRealTimers();
        }
    });

    test("pressing Enter twice sends the answer once", async () => {
        let release;
        mockApi.checkAnswer.mockImplementationOnce(() => new Promise((resolve) => {
            release = () => resolve({ isCorrect: true, timedOut: false, feedbackText: null, mismatchedTokens: [] });
        }));
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Pre-Test"));
        await promptOnScreen();
        type(RIGHT);
        enter();
        enter();
        fireEvent.click(screen.getByText("Checking…"));
        await act(async () => release());

        await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(2));
        expect(mockApi.checkAnswer).toHaveBeenCalledTimes(1);
    });

    test("after a failed check, Try again sends the same answer again", async () => {
        mockApi.checkAnswer.mockRejectedValueOnce(new RoundError("Couldn't reach the server. Check your connection and try again.", { retryable: true }));
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Pre-Test"));
        await answer(RIGHT);

        expect(await screen.findByText(/Couldn't reach the server/)).toBeInTheDocument();
        expect(mockApi.showPrompt).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByText("Try again"));

        await waitFor(() => expect(mockApi.checkAnswer).toHaveBeenCalledTimes(2));
        expect(mockApi.checkAnswer.mock.calls[1]).toEqual(mockApi.checkAnswer.mock.calls[0]);
        await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(2));
        expect(lastShown()[1]).toBe(1);
        expect(screen.queryByText(/Couldn't reach the server/)).not.toBeInTheDocument();
    });

    test("a start or a show that couldn't reach the server can be tried again", async () => {
        const dropped = () => new RoundError("Couldn't reach the server. Check your connection and try again.", { retryable: true });
        mockApi.startRound.mockRejectedValueOnce(dropped());
        mockApi.showPrompt.mockRejectedValueOnce(dropped());
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Pre-Test"));

        fireEvent.click(await screen.findByText("Try again"));
        await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(1));
        expect(mockApi.startRound.mock.calls).toEqual([["PRE_TEST"], ["PRE_TEST"]]);

        fireEvent.click(await screen.findByText("Try again"));
        await waitFor(() => expect(mockApi.showPrompt).toHaveBeenCalledTimes(2));
        expect(mockApi.showPrompt.mock.calls[1]).toEqual(mockApi.showPrompt.mock.calls[0]);
        expect(await screen.findByText(`Fake prompt ${lastShown()[2]}`)).toBeInTheDocument();
        expect(screen.queryByText(/Couldn't reach the server/)).not.toBeInTheDocument();
    });

    test("a round the server refuses says why, with no Try again", async () => {
        mockApi.startRound.mockRejectedValueOnce(new RoundError("Take this game's Pre-Test before Practice.", { status: 409 }));
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Practice"));

        expect(await screen.findByText("Take this game's Pre-Test before Practice.")).toBeInTheDocument();
        expect(screen.queryByText("Try again")).not.toBeInTheDocument();
        fireEvent.click(screen.getByText("Back to mode picker"));
        expect(screen.getByText("Start Practice")).toBeInTheDocument();
        expect(mockSubmitScore).not.toHaveBeenCalled();
    });

    test("the help on the enemy picker goes back to the picker, without a second round", async () => {
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Practice"));
        await screen.findByText("Choose your enemy");
        fireEvent.click(screen.getByLabelText("How to play"));
        fireEvent.click(screen.getByText("Skip tutorial"));

        expect(await screen.findByText("Choose your enemy")).toBeInTheDocument();
        expect(mockApi.startRound).toHaveBeenCalledTimes(1);
    });

    test("the first time, the tutorial comes before the round starts", async () => {
        localStorage.removeItem("tt:tutorial_seen");
        render(<TranslationTerminal />);
        fireEvent.click(screen.getByText("Start Pre-Test"));
        expect(await screen.findByText("What is Translation Terminal?")).toBeInTheDocument();
        expect(mockApi.startRound).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("Skip tutorial"));
        await waitFor(() => expect(mockApi.startRound).toHaveBeenCalledWith("PRE_TEST"));
    });
});
