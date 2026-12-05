import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ContentManager from "./ContentManager";
import { createContent, importContent, listForAuthoring, updateContent } from "../../../shared/api/gameContent";
import { fetchBuiltInBanks } from "../../translation-terminal/data/translationApi";

jest.mock("../../../shared/api/gameContent", () => ({
    ...jest.requireActual("../../../shared/api/gameContent"),
    listForAuthoring: jest.fn(),
    importContent: jest.fn(),
    createContent: jest.fn(),
    updateContent: jest.fn(),
}));
jest.mock("../../translation-terminal/data/translationApi", () => ({ fetchBuiltInBanks: jest.fn() }));

const prompt = (id, extra = {}) => ({
    id, topic: "basics", difficulty: "easy", damage: 10, prompt: `Fake prompt ${id}`, solution: `fake_${id};`, ...extra,
});

const pick = async (field, option) => {
    fireEvent.mouseDown(screen.getByRole("combobox", { name: field }));
    fireEvent.click(within(await screen.findByRole("listbox")).getByText(option));
};
const chooseGame = async (label, game) => {
    await pick("Game", label);
    await waitFor(() => expect(listForAuthoring).toHaveBeenLastCalledWith(game));
};
const chooseTranslation = () => chooseGame("Translation Terminal", "TRANSLATION");
const chooseBugSmasher = () => chooseGame("Bug Smasher (Falling Code)", "FALLING");
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = (mock) => {
    const dto = mock.mock.calls[0][mock === updateContent ? 1 : 0];
    return { ...dto, payload: JSON.parse(dto.payload) };
};

beforeEach(() => {
    listForAuthoring.mockReset().mockResolvedValue([]);
    importContent.mockReset().mockResolvedValue({ written: 3 });
    createContent.mockReset().mockResolvedValue({});
    updateContent.mockReset().mockResolvedValue({});
    fetchBuiltInBanks.mockReset().mockResolvedValue({
        practice: [prompt("FP-1", { acceptedVariants: ["fake_alt;"] }), prompt("FP-2", { acceptedVariants: null })],
        test: [prompt("FT-1", { acceptedVariants: [] })],
        source: "BUILT_IN",
    });
});

test("imports Translation Terminal's built-in prompts from the server, with variants only where there are some", async () => {
    render(<ContentManager />);
    await chooseTranslation();
    fireEvent.click(screen.getByText("Import built-in content", { selector: "button" }));

    await waitFor(() => expect(importContent).toHaveBeenCalledTimes(1));
    expect(fetchBuiltInBanks).toHaveBeenCalledTimes(1);
    const [rows, overwrite] = importContent.mock.calls[0];
    expect(overwrite).toBe(false);
    expect(rows.map((r) => [r.game, r.bank, r.itemType, r.externalId, r.topic, r.difficulty])).toEqual([
        ["TRANSLATION", "PRACTICE", "PROMPT", "FP-1", "basics", "easy"],
        ["TRANSLATION", "PRACTICE", "PROMPT", "FP-2", "basics", "easy"],
        ["TRANSLATION", "TEST", "PROMPT", "FT-1", "basics", "easy"],
    ]);
    expect(rows.map((r) => JSON.parse(r.payload))).toEqual([
        { damage: 10, prompt: "Fake prompt FP-1", solution: "fake_FP-1;", acceptedVariants: ["fake_alt;"] },
        { damage: 10, prompt: "Fake prompt FP-2", solution: "fake_FP-2;" },
        { damage: 10, prompt: "Fake prompt FT-1", solution: "fake_FT-1;" },
    ]);
    expect(await screen.findByText(/Imported 3 item/)).toBeInTheDocument();
});

test("says so when the server won't hand over the built-in prompts, and imports nothing", async () => {
    fetchBuiltInBanks.mockRejectedValueOnce(new Error("Couldn't load the built-in prompts from the server."));
    render(<ContentManager />);
    await chooseTranslation();
    fireEvent.click(screen.getByText("Import built-in content", { selector: "button" }));

    expect(await screen.findByText("Couldn't load the built-in prompts from the server.")).toBeInTheDocument();
    expect(importContent).not.toHaveBeenCalled();
});

test("a Translation prompt is written in fields, with other accepted answers one per line", async () => {
    render(<ContentManager />);
    await chooseTranslation();
    fireEvent.click(screen.getByText("New item"));
    expect(screen.queryByLabelText("Content (JSON)")).not.toBeInTheDocument();

    type("Instruction in plain English", "Decrease lives by one.");
    type("Expected answer", "lives--;");
    type("Also accept (optional)", ["--lives;", "", " lives -= 1; ", "lives--;"].join("\n"));
    type("Damage", "15");
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(createContent).toHaveBeenCalledTimes(1));
    expect(sent(createContent)).toMatchObject({
        game: "TRANSLATION", bank: "PRACTICE", itemType: "PROMPT",
        payload: { prompt: "Decrease lives by one.", solution: "lives--;", acceptedVariants: ["--lives;", "lives -= 1;"], damage: 15 },
    });
});

test("won't save a prompt without an expected answer, and marks the field", async () => {
    render(<ContentManager />);
    await chooseTranslation();
    fireEvent.click(screen.getByText("New item"));
    type("Instruction in plain English", "Decrease lives by one.");
    fireEvent.click(screen.getByText("Save"));

    expect(await screen.findByText("Check the highlighted fields.")).toBeInTheDocument();
    expect(screen.getByLabelText("Expected answer")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Required.")).toBeInTheDocument();
    expect(createContent).not.toHaveBeenCalled();

    type("Expected answer", "lives--;");
    expect(screen.getByLabelText("Expected answer")).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByText("Required.")).not.toBeInTheDocument();
});

test("a bug's kind is picked from the list and saved in the item", async () => {
    render(<ContentManager />);
    await chooseBugSmasher();
    fireEvent.click(screen.getByText("New item"));
    expect(screen.queryByLabelText("Topic")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Kind of bug" })).toHaveTextContent("Other");

    type("Buggy line", "if (x = 10)");
    type("Fixed line", "if (x == 10)");
    await pick("Kind of bug", "Wrong operator, e.g. if (x = 10)");
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(createContent).toHaveBeenCalledTimes(1));
    expect(sent(createContent)).toMatchObject({
        game: "FALLING", itemType: "BUGGY_LINE", topic: null,
        payload: { buggy: "if (x = 10)", correct: "if (x == 10)", category: "wrong-operator" },
    });
});

test("an older bug whose kind was typed as its topic opens with that kind picked", async () => {
    listForAuthoring.mockImplementation(async (game) => (game !== "FALLING" ? [] : [{
        contentId: 5, game: "FALLING", bank: "TEST", itemType: "BUGGY_LINE", externalId: "FB-1",
        topic: "Missing terminator", difficulty: null, active: true, position: 3,
        payload: '{"buggy":"int a = 1","correct":"int a = 1;"}',
    }]));
    render(<ContentManager />);
    await chooseBugSmasher();
    fireEvent.click(await screen.findByRole("button", { name: "Edit FB-1" }));

    expect(screen.getByRole("combobox", { name: "Kind of bug" })).toHaveTextContent("Missing terminator");
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(updateContent).toHaveBeenCalledTimes(1));
    expect(updateContent.mock.calls[0][0]).toBe(5);
    expect(sent(updateContent)).toMatchObject({
        bank: "TEST", externalId: "FB-1", topic: null, position: 3,
        payload: { buggy: "int a = 1", correct: "int a = 1;", category: "missing-terminator" },
    });
});

test("other items are still edited as JSON, which must parse", async () => {
    render(<ContentManager />);
    fireEvent.click(screen.getByText("New item"));
    type("Content (JSON)", '{"code": "int x');
    fireEvent.click(screen.getByText("Save"));

    expect(await screen.findAllByText("Payload is not valid JSON.")).toHaveLength(2);
    expect(createContent).not.toHaveBeenCalled();
});
