// SRS 3.4 Answer Confidentiality: Translation Terminal's prompts and answers
// live on the server (backend/.../content/translation-prompts.json), and the
// game gets each round's prompts, without answers, from /api/translation.
//
// These guards fail if the bank comes back into the frontend. They look for the
// prompts everywhere, since C lines without their prompts aren't an answer key,
// and for the answers only in this game's own files: short answers, such as a
// lone keyword statement, turn up in other games' code and content on their own.

const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "../../../..");
const FRONTEND = path.join(REPO, "frontend");
const bank = JSON.parse(fs.readFileSync(
    path.join(REPO, "backend/src/main/resources/content/translation-prompts.json"), "utf8"));
const prompts = [...bank.practice, ...bank.test];

const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
});
const relative = (file) => path.relative(REPO, file).split(path.sep).join("/");

test("the built-in banks are where these guards expect them", () => {
    expect(bank.practice.length).toBeGreaterThanOrEqual(30);
    expect(bank.test.length).toBeGreaterThanOrEqual(30);
});

test("no frontend file holds a built-in Translation prompt", () => {
    const found = [];
    for (const file of [...filesUnder(path.join(FRONTEND, "src")), ...filesUnder(path.join(FRONTEND, "public"))]) {
        const text = fs.readFileSync(file, "latin1");
        prompts.filter((p) => text.includes(p.prompt)).forEach((p) => found.push(`${relative(file)}: ${p.id}`));
    }
    expect(found).toEqual([]);
});

test("Translation Terminal's own files hold no expected answer or accepted variant", () => {
    const found = [];
    for (const file of filesUnder(__dirname)) {
        const text = fs.readFileSync(file, "utf8");
        for (const p of prompts) {
            [p.solution, ...(p.acceptedVariants || [])]
                .filter((answer) => text.includes(answer))
                .forEach((answer) => found.push(`${relative(file)}: ${p.id} ${answer}`));
        }
    }
    expect(found).toEqual([]);
});
