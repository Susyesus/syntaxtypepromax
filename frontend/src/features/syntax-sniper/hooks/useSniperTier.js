// The signed-in player's Syntax Sniper Practice tier (SRS T2.2).
//
// The server works the tier out from the player's saved rounds (backend
// SniperTiers.java). The last answer is kept on this device per account, so
// a round can start at the right tier when the server can't be reached.

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "../../../shared/api/authFetch";
import { getAuthToken } from "../../../shared/auth/AuthUtils";
import { getUserId } from "../../../shared/auth/JwtUtils";
import { FIRST_TIER, TOP_TIER, validTier } from "../data/sniperTiers";

export const tierCacheKey = (userId) => `sniperTier:u${userId}`;

export const DEFAULT_PROGRESS = Object.freeze({
    tier: FIRST_TIER,
    topTier: TOP_TIER,
    roundsAtTier: 0,
    averageAccuracy: null,
    averageKpm: null,
    next: null,
});

const isTier = (tier) => validTier(tier) === tier;
const isProgress = (p) => p != null && typeof p === "object" && isTier(p.tier);

const signedInUserId = () => getUserId(getAuthToken());

const readCache = () => {
    const userId = signedInUserId();
    if (userId == null) return null;
    try {
        const cached = JSON.parse(window.localStorage.getItem(tierCacheKey(userId)));
        return isProgress(cached) ? cached : null;
    } catch {
        return null;
    }
};

const writeCache = (progress) => {
    const userId = signedInUserId();
    if (userId == null) return;
    try {
        window.localStorage.setItem(tierCacheKey(userId), JSON.stringify(progress));
    } catch {
        // Storage full or blocked: the tier still holds for this page.
    }
};

export function useSniperTier() {
    const [progress, setProgress] = useState(() => readCache() ?? DEFAULT_PROGRESS);
    const [loading, setLoading] = useState(true);

    const refresh = useCallback(async () => {
        if (signedInUserId() == null) return;
        try {
            const res = await authFetch("/api/scores/me/sniper-tier");
            if (!res.ok) return;
            const body = await res.json();
            if (!isProgress(body)) return;
            setProgress(body);
            writeCache(body);
        } catch {
            // Keeps the last tier the server gave.
        }
    }, []);

    useEffect(() => {
        let live = true;
        refresh().finally(() => {
            if (live) setLoading(false);
        });
        return () => {
            live = false;
        };
    }, [refresh]);

    // A saved round's result holds the tier after it, so the next round can
    // start there before the refresh comes back with the rest.
    const applySaved = useCallback((result) => {
        if (!isTier(result?.sniperTier)) return;
        const moved = { ...DEFAULT_PROGRESS, tier: result.sniperTier };
        setProgress((p) => (p.tier === moved.tier ? p : moved));
        // Written here, not in the updater above: React can run that after the
        // refresh has kept the server's answer, and would overwrite it.
        if (readCache()?.tier !== moved.tier) writeCache(moved);
        refresh();
    }, [refresh]);

    return { progress, loading, refresh, applySaved };
}
