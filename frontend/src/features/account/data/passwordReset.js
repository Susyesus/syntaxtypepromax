// For someone who forgot their password: an admin, or a teacher for a student in
// one of their classes, gives the account a temporary password. The server makes
// it up, keeps only its hash, and sends it back once, in the reply to the reset.

import { authFetch } from "../../../shared/api/authFetch";

const GENERIC_ERROR = "Couldn't reset the password. Please try again.";
const SESSION_EXPIRED = "Your session has expired. Please log in again.";
const NO_PASSWORD =
    "The password may have been reset, but the temporary password didn't arrive. Reset it again to get a new one.";

const reasonIn = (body) => (typeof body?.message === "string" ? body.message.trim() : "");

// The server refuses admin accounts, so Manage Users doesn't offer them.
export const adminCanReset = (account) => Boolean(account?.userId) && account.userRole !== "ADMIN";

export async function resetPassword(userId) {
    let res;
    try {
        res = await authFetch(`/api/users/${userId}/password-reset`, { method: "POST" });
    } catch {
        return { ok: false, message: GENERIC_ERROR };
    }

    const body = await res.json().catch(() => null);
    if (res.ok) {
        const temporaryPassword = typeof body?.temporaryPassword === "string" ? body.temporaryPassword : "";
        return temporaryPassword ? { ok: true, temporaryPassword } : { ok: false, message: NO_PASSWORD };
    }

    // The service explains its own refusals, such as a student who isn't in the
    // teacher's classes. A 403 without a reason comes from the security layer,
    // which means this session has ended.
    const reason = reasonIn(body);
    if (reason) return { ok: false, status: res.status, message: reason };
    return { ok: false, status: res.status, message: res.status === 403 ? SESSION_EXPIRED : GENERIC_ERROR };
}
