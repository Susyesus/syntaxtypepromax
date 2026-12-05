// The editor checks a challenge before saving with the same rules as
// ClassChallengeItems on the server, so a teacher sees what's wrong next to the
// field instead of after a round trip. These tests pin those rules, the shape of
// what gets sent, and the visibility toggle, which has to resend the whole
// challenge because the API replaces it on PUT.

import { authFetch } from "../../../shared/api/authFetch";
import {
    GAMES, blankItem, cleanVariants, countBlanks, syncAnswers, validateChallenge, toRequest, fromChallenge,
    listChallenges, createChallenge, updateChallenge, deleteChallenge, setVisibility, emptyForm, getResults, getAnswersCsv,
} from "./classChallenges";

jest.mock("../../../shared/api/authFetch", () => ({ authFetch: jest.fn() }));

const response = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
});

beforeEach(() => jest.clearAllMocks());

const form = (game, items, extra = {}) => ({ ...emptyForm(), title: "Week 3", items, ...extra });
const sniper = (code, answers) => ({ ...blankItem("SNIPER"), title: "t", code, answers });
const bug = (buggy, correct) => ({ ...blankItem("FALLING"), buggy, correct });
const prompt = (p, s) => ({ ...blankItem("TRANSLATION"), prompt: p, solution: s });

describe("Syntax Sniper blanks", () => {
    test("every underscore is a blank", () => {
        expect(countBlanks("printf(\"hi\")_ return 0_")).toBe(2);
        expect(countBlanks("no blanks")).toBe(0);
    });

    test("answers follow the blanks: kept, padded, or trimmed", () => {
        expect(syncAnswers("a_ b_ c_", [";", ")"])).toEqual([";", ")", ""]);
        expect(syncAnswers("a_", [";", ")"])).toEqual([";"]);
    });
});

describe("validateChallenge", () => {
    test("accepts a complete challenge for each game", () => {
        expect(validateChallenge("SNIPER", form("SNIPER", [sniper("x_", [";"])])).valid).toBe(true);
        expect(validateChallenge("TRANSLATION", form("TRANSLATION", [prompt("Declare x", "int x;")])).valid).toBe(true);
        const fourBugs = [bug("a", "a;"), bug("b", "b;"), bug("c", "c;"), bug("d", "d;")];
        expect(validateChallenge("FALLING", form("FALLING", fourBugs)).valid).toBe(true);
    });

    test("needs a title", () => {
        const result = validateChallenge("TRANSLATION", form("TRANSLATION", [prompt("p", "s")], { title: "  " }));
        expect(result.valid).toBe(false);
        expect(result.title).toBe("Title is required.");
    });

    test("needs at least one question", () => {
        const result = validateChallenge("TRANSLATION", form("TRANSLATION", []));
        expect(result.list).toBe("Add at least one question.");
    });

    test("Bug Smasher needs four questions", () => {
        const result = validateChallenge("FALLING", form("FALLING", [bug("a", "a;")]));
        expect(result.list).toBe("Bug Smasher needs at least 4 questions.");
    });

    test("a Sniper answer must be one character, and every blank needs one", () => {
        const twoChars = validateChallenge("SNIPER", form("SNIPER", [sniper("x_", [";;"])]));
        expect(twoChars.items[0].answers).toBe("Each answer must be exactly one character.");

        const missing = validateChallenge("SNIPER", form("SNIPER", [sniper("x_ y_", [";", ""])]));
        expect(missing.items[0].answers).toBe("Each answer must be exactly one character.");

        const noBlanks = validateChallenge("SNIPER", form("SNIPER", [sniper("int x = 5;", [])]));
        expect(noBlanks.items[0].code).toBe("Add at least one _ blank.");
    });

    test("a Bug Smasher fix must differ from the bug", () => {
        const items = [bug("a", "a"), bug("b", "b;"), bug("c", "c;"), bug("d", "d;")];
        expect(validateChallenge("FALLING", form("FALLING", items)).items[0].correct)
            .toBe("The fix must differ from the buggy line.");
    });

    test("an attempt limit must be 1 to 100 when switched on", () => {
        const base = form("TRANSLATION", [prompt("p", "s")], { limitAttempts: true });
        expect(validateChallenge("TRANSLATION", { ...base, maxAttempts: "0" }).maxAttempts)
            .toBe("Enter a number from 1 to 100.");
        expect(validateChallenge("TRANSLATION", { ...base, maxAttempts: "3" }).valid).toBe(true);
        expect(validateChallenge("TRANSLATION", { ...base, limitAttempts: false, maxAttempts: "0" }).valid).toBe(true);
    });
});

describe("other accepted answers for a Translation question", () => {
    const withVariants = (acceptedVariants, solution = "x++;") => ({ ...prompt("Add one to x.", solution), acceptedVariants });
    const ten = Array.from({ length: 10 }, (_, i) => `x = x + ${i + 1};`);

    test("are kept as the server keeps them: trimmed, without blanks, repeats or the solution", () => {
        expect(cleanVariants(["  x += 1; ", "", "x += 1;", " x++; ", "\r", "++x;\r"], " x++; "))
            .toEqual(["x += 1;", "++x;"]);
        expect(cleanVariants(undefined, "x++;")).toEqual([]);
    });

    test("a new question starts with none", () => {
        expect(blankItem("TRANSLATION").acceptedVariants).toEqual([]);
    });

    test("each is at most 300 characters, and there are at most 10", () => {
        const long = validateChallenge("TRANSLATION", form("TRANSLATION", [withVariants(["x".repeat(301)])]));
        expect(long.items[0].acceptedVariants).toBe("Each answer must be at most 300 characters.");

        const eleven = validateChallenge("TRANSLATION", form("TRANSLATION", [withVariants([...ten, "++x;"])]));
        expect(eleven.items[0].acceptedVariants).toBe("At most 10 other answers.");
    });

    test("blank lines, repeats and the solution don't count towards the 10", () => {
        const items = [withVariants([...ten, "", "  ", ten[0], "x++;"])];
        expect(validateChallenge("TRANSLATION", form("TRANSLATION", items)).valid).toBe(true);
        expect(toRequest("TRANSLATION", form("TRANSLATION", items)).items[0].acceptedVariants).toEqual(ten);
    });

    test("are sent only when there are some", () => {
        const none = toRequest("TRANSLATION", form("TRANSLATION", [withVariants(["", " "])]));
        expect(none.items[0]).not.toHaveProperty("acceptedVariants");

        const some = toRequest("TRANSLATION", form("TRANSLATION", [withVariants(["x += 1;", ""])]));
        expect(some.items[0]).toEqual({ prompt: "Add one to x.", solution: "x++;", acceptedVariants: ["x += 1;"], difficulty: "medium" });
    });
});

describe("toRequest / fromChallenge", () => {
    test("sends only what the server reads, with no limit when it's switched off", () => {
        const body = toRequest("SNIPER", form("SNIPER", [sniper(" x_ ", [";"])], {
            instructions: "  Go  ", limitAttempts: false, maxAttempts: "5", visible: true,
        }));
        expect(body).toEqual({
            game: "SNIPER",
            title: "Week 3",
            instructions: "Go",
            maxAttempts: null,
            visible: true,
            items: [{ title: "t", code: "x_", answers: [";"], difficulty: "medium" }],
        });
    });

    test("an edit opens with exactly what was saved", () => {
        const saved = {
            game: "TRANSLATION", title: "Week 3", instructions: null, maxAttempts: 2, visible: false,
            items: [{ prompt: "p", solution: "s", difficulty: "easy" }],
        };
        const roundTrip = toRequest("TRANSLATION", fromChallenge(saved));
        expect(roundTrip).toEqual({ ...saved, instructions: "" });
    });

    test("an edit keeps a Translation question's other answers and topic", () => {
        const saved = {
            game: "TRANSLATION", title: "Week 3", instructions: "Go", maxAttempts: null, visible: true,
            items: [{ prompt: "p", solution: "x++;", acceptedVariants: ["x += 1;", "++x;"], difficulty: "easy", topic: "operators" }],
        };
        expect(fromChallenge(saved).items[0].acceptedVariants).toEqual(["x += 1;", "++x;"]);
        expect(toRequest("TRANSLATION", fromChallenge(saved))).toEqual(saved);
    });

    test("a Bug Smasher line saved without a kind of bug opens with that field empty", () => {
        const saved = {
            game: "FALLING", title: "Bugs",
            items: [
                { buggy: "int a", correct: "int a;", category: "custom" },
                { buggy: "x++", correct: "x++;", category: "missing semicolon" },
            ],
        };
        expect(fromChallenge(saved).items.map((i) => i.category)).toEqual(["", "missing semicolon"]);
    });
});

describe("API", () => {
    test("loads a challenge's results", async () => {
        authFetch.mockResolvedValue(response(200, { challenge: { challengeId: 3 }, students: [] }));

        const result = await getResults(7, 3);

        expect(authFetch).toHaveBeenCalledWith("/api/classes/7/challenges/3/results");
        expect(result.ok).toBe(true);
    });

    test("downloads a Translation challenge's answers as CSV text", async () => {
        authFetch.mockResolvedValue({ ok: true, status: 200, text: async () => "Name,Username\nAnn,ann\n" });

        const result = await getAnswersCsv(7, 3);

        expect(authFetch).toHaveBeenCalledWith("/api/classes/7/challenges/3/answers.csv");
        expect(result).toEqual({ ok: true, text: "Name,Username\nAnn,ann\n" });
    });

    test("a refused or failed answers download says why", async () => {
        authFetch.mockResolvedValueOnce(response(400, { message: "Only Translation challenges are checked on the server." }));
        await expect(getAnswersCsv(7, 3)).resolves.toEqual({
            ok: false, status: 400, message: "Only Translation challenges are checked on the server.",
        });

        authFetch.mockResolvedValueOnce({ ok: false, status: 404, json: async () => { throw new Error("empty"); } });
        await expect(getAnswersCsv(7, 3)).resolves.toMatchObject({ ok: false, message: "That challenge or class no longer exists." });

        authFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        await expect(getAnswersCsv(7, 3)).resolves.toMatchObject({ ok: false, message: expect.stringMatching(/Check your connection/) });
    });

    test("lists a class's challenges", async () => {
        authFetch.mockResolvedValue(response(200, [{ challengeId: 1 }]));

        const result = await listChallenges(7);

        expect(authFetch).toHaveBeenCalledWith("/api/classes/7/challenges");
        expect(result).toEqual({ ok: true, data: [{ challengeId: 1 }] });
    });

    test("creates with POST and edits with PUT", async () => {
        authFetch.mockResolvedValue(response(200, { challengeId: 3 }));

        await createChallenge(7, { title: "x" });
        await updateChallenge(7, 3, { title: "y" });

        expect(authFetch.mock.calls[0][0]).toBe("/api/classes/7/challenges");
        expect(authFetch.mock.calls[0][1].method).toBe("POST");
        expect(authFetch.mock.calls[1][0]).toBe("/api/classes/7/challenges/3");
        expect(authFetch.mock.calls[1][1].method).toBe("PUT");
    });

    test("passes on the server's reason when it refuses", async () => {
        authFetch.mockResolvedValue(response(400, { message: "Item 1: the code has 2 blanks (_) but 1 answer." }));

        const result = await createChallenge(7, {});

        expect(result).toEqual({ ok: false, status: 400, message: "Item 1: the code has 2 blanks (_) but 1 answer." });
    });

    test("deletes", async () => {
        authFetch.mockResolvedValue(response(204, null));

        const result = await deleteChallenge(7, 3);

        expect(authFetch).toHaveBeenCalledWith("/api/classes/7/challenges/3", { method: "DELETE" });
        expect(result.ok).toBe(true);
    });

    test("showing a challenge resends it whole, changing only visibility", async () => {
        const saved = {
            challengeId: 3, game: "TRANSLATION", title: "Week 3", instructions: "Go", maxAttempts: 2,
            visible: false, items: [{ prompt: "p", solution: "s", difficulty: "easy" }],
        };
        authFetch
            .mockResolvedValueOnce(response(200, saved))
            .mockResolvedValueOnce(response(200, { ...saved, visible: true }));

        const result = await setVisibility(7, 3, true);

        expect(authFetch.mock.calls[0][0]).toBe("/api/classes/7/challenges/3");
        const sent = JSON.parse(authFetch.mock.calls[1][1].body);
        expect(sent).toEqual({
            game: "TRANSLATION", title: "Week 3", instructions: "Go", maxAttempts: 2,
            visible: true, items: saved.items,
        });
        expect(result.ok).toBe(true);
    });

    test("showing a challenge keeps its other accepted answers", async () => {
        const saved = {
            challengeId: 3, game: "TRANSLATION", title: "Week 3", instructions: "", maxAttempts: null,
            visible: true, items: [{ prompt: "p", solution: "x++;", acceptedVariants: ["x += 1;"], difficulty: "easy" }],
        };
        authFetch
            .mockResolvedValueOnce(response(200, saved))
            .mockResolvedValueOnce(response(200, { ...saved, visible: false }));

        await setVisibility(7, 3, false);

        expect(JSON.parse(authFetch.mock.calls[1][1].body).items).toEqual(saved.items);
    });

    test("survives a network failure", async () => {
        authFetch.mockRejectedValue(new TypeError("Failed to fetch"));

        const result = await listChallenges(7);

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/Check your connection/);
    });
});

test("every game has a label and a description for the picker", () => {
    for (const key of ["SNIPER", "FALLING", "TRANSLATION"]) {
        expect(GAMES[key].label).toBeTruthy();
        expect(GAMES[key].description).toBeTruthy();
    }
});
