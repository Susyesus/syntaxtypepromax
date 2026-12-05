import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ContentManager from "./ContentManager";
import { importContent, listForAuthoring } from "../../../shared/api/gameContent";
import { fetchBuiltInBanks } from "../../translation-terminal/data/translationApi";

jest.mock("../../../shared/api/gameContent", () => ({
    ...jest.requireActual("../../../shared/api/gameContent"),
    listForAuthoring: jest.fn(),
    importContent: jest.fn(),
}));
jest.mock("../../translation-terminal/data/translationApi", () => ({ fetchBuiltInBanks: jest.fn() }));

const prompt = (id, extra = {}) => ({
    id, topic: "basics", difficulty: "easy", damage: 10, prompt: `Fake prompt ${id}`, solution: `fake_${id};`, ...extra,
});

const chooseTranslation = async () => {
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Game" }));
    fireEvent.click(within(await screen.findByRole("listbox")).getByText("Translation Terminal"));
    await waitFor(() => expect(listForAuthoring).toHaveBeenLastCalledWith("TRANSLATION"));
};

beforeEach(() => {
    listForAuthoring.mockReset().mockResolvedValue([]);
    importContent.mockReset().mockResolvedValue({ written: 3 });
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

test("shows how to write accepted variants when editing a Translation prompt", async () => {
    render(<ContentManager />);
    await chooseTranslation();
    fireEvent.click(screen.getByText("New item"));
    expect(screen.getByText(/acceptedVariants is optional/)).toBeInTheDocument();
});
