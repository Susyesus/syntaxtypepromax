import React, { useEffect, useState } from 'react';
import {
    Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Typography,
} from '@mui/material';
import { loadAccount, profileFields } from '../data/accountProfile';
import { isStudentProfileComplete, isTeacherProfileComplete } from '../../../shared/auth/profileCompleteness';

const IS_COMPLETE = { STUDENT: isStudentProfileComplete, TEACHER: isTeacherProfileComplete };

const Detail = ({ label, value }) => (
    <Box sx={{ display: 'flex', gap: 2, py: 0.5 }}>
        <Typography variant="body2" sx={{ minWidth: 150, color: 'text.secondary' }}>{label}</Typography>
        <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{value === '' || value == null ? '—' : value}</Typography>
    </Box>
);

/** View on Manage Users: what is saved for one account right now, read-only. */
export default function AccountDetailsDialog({ account, onClose }) {
    const [state, setState] = useState({ status: 'loading' });
    // The row this dialog is open for, null while closed. Opening starts a
    // fresh load before anything is drawn, so no earlier account flashes up;
    // closing keeps the details on screen while the dialog animates away.
    const [session, setSession] = useState(null);
    if (account !== session) {
        setSession(account);
        if (account) setState({ status: 'loading' });
    }

    useEffect(() => {
        if (!account) return undefined;
        let current = true;
        loadAccount(account.userId, account.userRole).then((result) => {
            if (!current) return;
            setState(result.ok
                ? { status: 'loaded', role: account.userRole, account: result.account, profile: result.profile }
                : { status: 'failed', message: result.message });
        });
        return () => { current = false; };
    }, [account]);

    const { role, account: saved, profile } = state;
    const fields = profileFields(role);
    const incomplete = Boolean(profile && IS_COMPLETE[role] && !IS_COMPLETE[role](profile));

    return (
        <Dialog open={Boolean(account)} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="account-details-title">
            <DialogTitle id="account-details-title">Account details</DialogTitle>
            <DialogContent dividers>
                {state.status === 'loading' && <CircularProgress size={28} sx={{ display: 'block', mx: 'auto', my: 2 }} />}
                {state.status === 'failed' && <Alert severity="error">{state.message}</Alert>}
                {state.status === 'loaded' && (
                    <>
                        <Typography variant="subtitle2" gutterBottom>Account</Typography>
                        <Detail label="User ID" value={saved.userId} />
                        <Detail label="Username" value={saved.username} />
                        <Detail label="Email" value={saved.email} />
                        <Detail label="Role" value={saved.userRole} />
                        <Detail label="Temporary password" value={saved.tempPassword ? 'Yes' : 'No'} />
                        <Detail label="Created" value={saved.createdAt ? new Date(saved.createdAt).toLocaleString() : ''} />
                        <Divider sx={{ my: 2 }} />
                        <Typography variant="subtitle2" gutterBottom>Profile</Typography>
                        {fields.length > 0 && profile
                            ? fields.map(({ name, label }) => <Detail key={name} label={label} value={profile[name]} />)
                            : <Typography variant="body2">This account has no profile.</Typography>}
                        {incomplete && <Alert severity="info" sx={{ mt: 2 }}>The profile hasn't been filled in yet.</Alert>}
                    </>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} sx={{ textTransform: 'none' }}>Close</Button>
            </DialogActions>
        </Dialog>
    );
}
