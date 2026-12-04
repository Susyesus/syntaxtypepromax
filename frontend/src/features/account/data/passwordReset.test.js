import { authFetch } from "../../../shared/api/authFetch";
import { adminCanReset, resetPassword } from "./passwordReset";

jest.mock("../../../shared/api/authFetch", () => ({ authFetch: jest.fn() }));

const notJson = async () => {
    throw new SyntaxError("Unexpected end of JSON input");
};

const reply = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: body === undefined ? notJson : async () => body,
});

const NOT_YOUR_STUDENT = "You can only reset passwords for students in your classes.";

beforeEach(() => jest.clearAllMocks());

describe("resetPassword", () => {
    test("posts to that account's reset and returns the temporary password", async () => {
        authFetch.mockResolvedValue(reply(200, { temporaryPassword: "k7m2p9q4rs" }));

        await expect(resetPassword(12)).resolves.toEqual({ ok: true, temporaryPassword: "k7m2p9q4rs" });
        expect(authFetch).toHaveBeenCalledTimes(1);
        expect(authFetch).toHaveBeenCalledWith("/api/users/12/password-reset", { method: "POST" });
    });

    test.each([
        ["no password in it", {}],
        ["an empty password", { temporaryPassword: "" }],
        ["a password that isn't text", { temporaryPassword: 12345 }],
        ["a body that isn't JSON", undefined],
    ])("a success with %s says to reset again", async (_, body) => {
        authFetch.mockResolvedValue(reply(200, body));

        const result = await resetPassword(12);

        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/Reset it again/);
        expect(result).not.toHaveProperty("temporaryPassword");
    });

    test.each([
        [403, NOT_YOUR_STUDENT],
        [403, "An admin's password can't be reset here."],
        [404, "Account not found."],
        [400, "Use Change password for your own account."],
    ])("shows the server's reason for a %i", async (status, message) => {
        authFetch.mockResolvedValue(reply(status, { status, error: "x", message: `  ${message} ` }));

        await expect(resetPassword(12)).resolves.toEqual({ ok: false, status, message });
    });

    test.each([
        ["an error page", { status: 403, error: "Forbidden" }],
        ["no body", undefined],
        ["a blank reason", { message: "   " }],
    ])("a 403 with %s means the session has ended", async (_, body) => {
        authFetch.mockResolvedValue(reply(403, body));

        await expect(resetPassword(12)).resolves.toEqual({
            ok: false, status: 403, message: "Your session has expired. Please log in again.",
        });
    });

    test("any other failure without a reason is a general one", async () => {
        authFetch.mockResolvedValue(reply(500, { status: 500, error: "Internal Server Error" }));

        await expect(resetPassword(12)).resolves.toEqual({
            ok: false, status: 500, message: "Couldn't reset the password. Please try again.",
        });
    });

    test("a network error is a general failure", async () => {
        authFetch.mockRejectedValue(new TypeError("Failed to fetch"));

        await expect(resetPassword(12)).resolves.toEqual({
            ok: false, message: "Couldn't reset the password. Please try again.",
        });
    });
});

describe("adminCanReset", () => {
    test.each([
        ["STUDENT", true],
        ["TEACHER", true],
        ["USER", true],
        ["ADMIN", false],
    ])("a %s account: %p", (userRole, expected) => {
        expect(adminCanReset({ userId: 4, userRole })).toBe(expected);
    });

    test("needs an account to reset", () => {
        expect(adminCanReset({ userRole: "STUDENT" })).toBe(false);
        expect(adminCanReset(null)).toBe(false);
    });
});
