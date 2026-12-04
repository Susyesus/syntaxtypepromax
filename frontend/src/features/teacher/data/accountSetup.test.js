import { TOO_LONG, checkSetupForm } from "./accountSetup";

const complete = { username: "msantos", password: "chosen-pass", confirm: "chosen-pass" };

const withPassword = (password) => ({ ...complete, password, confirm: password });

describe("checkSetupForm", () => {
    test("a complete form has no errors", () => {
        expect(checkSetupForm(complete)).toEqual({});
    });

    test("needs a username", () => {
        expect(checkSetupForm({ ...complete, username: "" })).toEqual({ newUsername: "New Username is required." });
    });

    test.each([
        ["no password", "", "New Password is required."],
        ["7 characters", "seven-7", "Password must be at least 8 characters."],
        ["more than 72 bytes", "x".repeat(73), TOO_LONG],
    ])("refuses %s", (_, password, message) => {
        expect(checkSetupForm(withPassword(password)).newPassword).toBe(message);
    });

    test("8 characters is enough", () => {
        expect(checkSetupForm(withPassword("12345678"))).toEqual({});
    });

    test("counts characters like the server does, not UTF-16 units", () => {
        // Each emoji is 2 UTF-16 units, so .length would call 7 of them 14 and let them through.
        expect(checkSetupForm(withPassword("😀".repeat(7))).newPassword).toMatch(/at least 8 characters/);
        expect(checkSetupForm(withPassword("😀".repeat(8)))).toEqual({});
    });

    test("allows 72 bytes but not 73, counting the bytes of each character", () => {
        // "é" is 2 bytes, so 36 of them are 72 bytes in 36 characters.
        expect(checkSetupForm(withPassword("é".repeat(36)))).toEqual({});
        expect(checkSetupForm(withPassword("é".repeat(36) + "a")).newPassword).toBe(TOO_LONG);
    });

    test("needs the password typed again, the same", () => {
        expect(checkSetupForm({ ...complete, confirm: "" })).toEqual({ confirmPassword: "Confirm Password is required." });
        expect(checkSetupForm({ ...complete, confirm: "chosen-pasS" })).toEqual({ confirmPassword: "Passwords do not match." });
    });
});
