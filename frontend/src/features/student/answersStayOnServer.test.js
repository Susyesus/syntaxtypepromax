// SRS 3.4 Answer Confidentiality for class challenges: a student's copy of a
// Translation challenge has only each question's prompt, topic and difficulty,
// and every answer is checked on the server (ClassChallengeRounds).
//
// This guard fails if the student's pages start reading a Translation answer
// again, or grading one in the browser.

const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "../../../..");

const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
});
const relative = (file) => path.relative(REPO, file).split(path.sep).join("/");
const sources = filesUnder(__dirname).filter((file) => /\.jsx?$/.test(file) && !/\.test\.jsx?$/.test(file));

test("the guard sees the student's class challenge files", () => {
    const names = sources.map(relative);
    expect(names).toEqual(expect.arrayContaining([
        "frontend/src/features/student/components/TranslationRound.js",
        "frontend/src/features/student/pages/PlayClassChallenge.js",
    ]));
});

test("no student file reads a Translation answer or compares code itself", () => {
    const found = [];
    for (const file of sources) {
        const text = fs.readFileSync(file, "utf8");
        for (const word of ["solution", "acceptedVariants", "codeCompare", "tokensEqual"]) {
            if (text.includes(word)) found.push(`${relative(file)}: ${word}`);
        }
    }
    expect(found).toEqual([]);
});

test("a Translation round is checked through the rounds API", () => {
    const round = fs.readFileSync(path.join(__dirname, "components/TranslationRound.js"), "utf8");
    expect(round).toMatch(/from '\.\.\/data\/challengeRoundsApi'/);
    expect(round).toMatch(/api\.checkAnswer\(/);
});
