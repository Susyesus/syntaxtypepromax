// The account setup form's checks. Setup is where a new teacher replaces the
// temporary password, so the new one follows Change password's rules, which the
// server enforces (NewPasswordRules). The server still decides: this page can't
// know the temporary password, so "different from it" is only checked there, and
// its message is shown when it refuses.

import { MAX_BYTES, MIN_LENGTH, characterCount, utf8ByteLength } from "../../account/data/passwordChange";

export const TOO_LONG = "Too long. Use a shorter password; symbols like € and emoji count extra.";

export function checkSetupForm({ username, password, confirm }) {
    const errors = {};
    if (!username) errors.newUsername = "New Username is required.";

    if (!password) errors.newPassword = "New Password is required.";
    else if (characterCount(password) < MIN_LENGTH) errors.newPassword = `Password must be at least ${MIN_LENGTH} characters.`;
    else if (utf8ByteLength(password) > MAX_BYTES) errors.newPassword = TOO_LONG;

    if (!confirm) errors.confirmPassword = "Confirm Password is required.";
    else if (password && password !== confirm) errors.confirmPassword = "Passwords do not match.";

    return errors;
}
