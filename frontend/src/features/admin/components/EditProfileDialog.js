import React, { useEffect, useState } from 'react';
import {
    Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography,
} from '@mui/material';
import { formFromProfile, loadAccount, profileFields, saveProfile, validateProfile } from '../data/accountProfile';

/**
 * Edit on Manage Users: the profile of one student or teacher. It starts from
 * what is saved now, not from the table, which may be older.
 */
export default function EditProfileDialog({ account, onClose, onSaved }) {
    const [form, setForm] = useState(null);
    const [errors, setErrors] = useState({});
    const [loadError, setLoadError] = useState(null);
    const [saveError, setSaveError] = useState(null);
    const [saving, setSaving] = useState(false);
    // The row this dialog is open for (null while closed), and the last one
    // shown. Opening starts clean before anything is drawn, so nothing from an
    // earlier account flashes up; closing keeps the form on screen while the
    // dialog animates away.
    const [session, setSession] = useState(null);
    const [shown, setShown] = useState(null);
    if (account !== session) {
        setSession(account);
        if (account) {
            setShown(account);
            setForm(null);
            setErrors({});
            setLoadError(null);
            setSaveError(null);
        }
    }

    useEffect(() => {
        if (!account) return undefined;
        let current = true;
        loadAccount(account.userId, account.userRole).then((result) => {
            if (!current) return;
            if (result.ok) setForm(formFromProfile(account.userRole, result.profile));
            else setLoadError(result.message);
        });
        return () => { current = false; };
    }, [account]);

    const target = account || shown;
    const role = target?.userRole;

    const change = (name) => (event) => {
        const { value } = event.target;
        setForm((previous) => ({ ...previous, [name]: value }));
        setErrors(({ [name]: _cleared, ...rest }) => rest);
    };

    const close = () => {
        if (!saving) onClose();
    };

    const save = async () => {
        const found = validateProfile(role, form);
        setErrors(found);
        if (Object.keys(found).length > 0) return;
        setSaving(true);
        setSaveError(null);
        const result = await saveProfile(target.userId, role, form);
        setSaving(false);
        if (result.ok) onSaved(target);
        else setSaveError(result.message);
    };

    return (
        <Dialog open={Boolean(account)} onClose={close} fullWidth maxWidth="sm" aria-labelledby="edit-profile-title">
            <DialogTitle id="edit-profile-title">Edit profile{target ? `: ${target.username}` : ''}</DialogTitle>
            <DialogContent dividers>
                {loadError && <Alert severity="error">{loadError}</Alert>}
                {saveError && <Alert severity="error" sx={{ mb: 2 }}>{saveError}</Alert>}
                {!form && !loadError && <CircularProgress size={28} sx={{ display: 'block', mx: 'auto', my: 2 }} />}
                {form && profileFields(role).map(({ name, label }) => (
                    <TextField
                        key={name}
                        id={`edit-${name}`}
                        label={label}
                        value={form[name]}
                        onChange={change(name)}
                        error={Boolean(errors[name])}
                        helperText={errors[name]}
                        disabled={saving}
                        fullWidth
                        margin="dense"
                    />
                ))}
                {form && role === 'STUDENT' && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                        Exports use these details, so changes show up there too.
                    </Typography>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={saving} sx={{ textTransform: 'none' }}>Cancel</Button>
                <Button onClick={save} variant="contained" disabled={!form || saving} sx={{ textTransform: 'none' }}>
                    {saving ? 'Saving…' : 'Save'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
