import React, { useState } from "react";
import {
    Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, TextField, Typography,
} from "@mui/material";
import ContentCopy from "@mui/icons-material/ContentCopy";
import { resetPassword } from "../data/passwordReset";

const describe = ({ userId, username, name }) => {
    const handle = username || `user #${userId}`;
    return name && name !== handle ? `${name} (${handle})` : handle;
};

/**
 * Gives an account a temporary password, for someone who forgot theirs. It asks
 * first, because the reset signs them out everywhere, then shows the password
 * once. `account` is { userId, username, name? } while open and null while closed.
 */
export default function ResetPasswordDialog({ account, onClose, onReset }) {
    const [resetting, setResetting] = useState(false);
    const [error, setError] = useState(null);
    const [temporaryPassword, setTemporaryPassword] = useState("");
    const [copy, setCopy] = useState(null);
    // As in EditProfileDialog: opening starts clean before anything is drawn,
    // and closing keeps the last account on screen while the dialog animates away.
    const [session, setSession] = useState(null);
    const [shown, setShown] = useState(null);
    if (account !== session) {
        setSession(account);
        if (account) {
            setShown(account);
            setError(null);
            setTemporaryPassword("");
            setCopy(null);
        }
    }

    const target = account || shown;
    const who = target ? describe(target) : "";
    const done = temporaryPassword !== "";

    const close = (_event, reason) => {
        if (resetting) return;
        // The password can't be shown again, so a stray click outside mustn't lose it.
        if (done && reason === "backdropClick") return;
        onClose();
    };

    // Nothing keeps the password once the dialog has gone.
    const forget = () => {
        setTemporaryPassword("");
        setCopy(null);
    };

    const reset = async () => {
        setResetting(true);
        setError(null);
        const result = await resetPassword(target.userId);
        setResetting(false);
        if (result.ok) {
            setTemporaryPassword(result.temporaryPassword);
            onReset?.(target);
        } else {
            setError(result.message);
        }
    };

    const copyPassword = async () => {
        try {
            await navigator.clipboard.writeText(temporaryPassword);
            setCopy("copied");
        } catch {
            setCopy("failed");
        }
    };

    return (
        <Dialog
            open={Boolean(account)}
            onClose={close}
            fullWidth
            maxWidth="xs"
            aria-labelledby="reset-password-title"
            slotProps={{ transition: { onExited: forget } }}
        >
            <DialogTitle id="reset-password-title">Reset password</DialogTitle>
            <DialogContent>
                {done ? (
                    <Stack spacing={2}>
                        <Alert severity="success">The password for {who} was reset.</Alert>
                        <TextField
                            label="Temporary password"
                            value={temporaryPassword}
                            onFocus={(event) => event.target.select()}
                            fullWidth
                            slotProps={{
                                input: { readOnly: true },
                                htmlInput: { spellCheck: false, style: { fontFamily: "monospace", fontSize: "1.3rem", letterSpacing: "0.15em" } },
                            }}
                        />
                        <Stack direction="row" spacing={1} alignItems="center">
                            {/* Focus lands here, not on Done, so pressing Enter twice can't close the dialog before the password is noted. */}
                            <Button onClick={copyPassword} startIcon={<ContentCopy />} size="small" autoFocus sx={{ textTransform: "none" }}>
                                {copy === "copied" ? "Copied" : "Copy"}
                            </Button>
                            {copy === "failed" && (
                                <Typography variant="body2" color="error">
                                    Couldn't copy it. Select the password and copy it yourself.
                                </Typography>
                            )}
                        </Stack>
                        <DialogContentText>
                            Give it to them privately. It won't be shown again. They sign in with their email and this
                            password, then choose a new password.
                        </DialogContentText>
                    </Stack>
                ) : (
                    <>
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                        <DialogContentText>
                            Give {who} a temporary password? They'll be signed out everywhere, and the next time they sign
                            in they'll have to choose a new password.
                        </DialogContentText>
                    </>
                )}
            </DialogContent>
            <DialogActions>
                {done ? (
                    <Button onClick={onClose} variant="contained" sx={{ textTransform: "none" }}>Done</Button>
                ) : (
                    <>
                        <Button onClick={onClose} disabled={resetting} sx={{ textTransform: "none" }}>Cancel</Button>
                        <Button onClick={reset} color="warning" variant="contained" disabled={resetting} sx={{ textTransform: "none" }}>
                            {resetting ? "Resetting…" : "Reset password"}
                        </Button>
                    </>
                )}
            </DialogActions>
        </Dialog>
    );
}
