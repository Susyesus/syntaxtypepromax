package com.syntaxtype.demo.features.lesson.service;

import com.syntaxtype.demo.features.lesson.entity.DrillAttempt;

import java.util.List;

/**
 * Syntax Sniper's speed and accuracy figures, per drill and per session
 * (SRS T2.1, SDD 3.1.3), worked out from the drill rows:
 *
 *   completion time    = time on the drill + 500 ms per wrong key
 *                        (a wrong key costs the player half a second)
 *   keystrokes         = hits + misses (one right key fills one blank)
 *   time per blank     = completion time / blanks
 *   KPM                = keystrokes / completion time in minutes
 *   keystroke accuracy = hits / keystrokes x 100, and 0 with no keystrokes
 *
 * A session's figures use the sums over its drills, so a long drill weighs
 * more than a short one. The game shows the same figures on its results
 * screen (frontend features/syntax-sniper/data/sniperMetrics.js): when one
 * changes, the other must too.
 */
public final class SniperMetrics {

    /** What a wrong key costs the player, in milliseconds. */
    public static final int PENALTY_MS_PER_MISS = 500;

    /** Upper bound on one drill's blanks, far above any bank's. */
    public static final int MAX_BLANKS = 200;

    /** Figures for one drill or one session. timePerBlankMs and kpm are null when they can't be worked out. */
    public record Figures(long blanks, long hits, long keystrokes, long completionMs,
                          Integer timePerBlankMs, Double kpm, int accuracy) {
    }

    private SniperMetrics() {
    }

    /** One drill's figures, or null when its row has no blanks or hits. */
    public static Figures ofDrill(DrillAttempt d) {
        if (!hasCounts(d)) return null;
        return figures(d.getBlanks(), d.getHits(), d.getMisses(), completionMs(d));
    }

    /**
     * A session's figures, or null when it has no drills or any drill lacks
     * blanks or hits: figures over some of the drills would misstate the session.
     */
    public static Figures ofSession(List<DrillAttempt> drills) {
        if (drills == null || drills.isEmpty()) return null;
        long blanks = 0, hits = 0, misses = 0, ms = 0;
        for (DrillAttempt d : drills) {
            if (!hasCounts(d)) return null;
            blanks += d.getBlanks();
            hits += d.getHits();
            misses += d.getMisses();
            ms += completionMs(d);
        }
        return figures(blanks, hits, misses, ms);
    }

    private static boolean hasCounts(DrillAttempt d) {
        return d.getBlanks() != null && d.getHits() != null;
    }

    private static long completionMs(DrillAttempt d) {
        return (long) d.getTimeMs() + (long) PENALTY_MS_PER_MISS * d.getMisses();
    }

    private static Figures figures(long blanks, long hits, long misses, long completionMs) {
        long keystrokes = hits + misses;
        Integer perBlank = blanks == 0 ? null
                : (int) Math.min(Integer.MAX_VALUE, Math.round((double) completionMs / blanks));
        Double kpm = completionMs == 0 ? null
                : Math.round(keystrokes * 60_000.0 / completionMs * 10) / 10.0;
        int accuracy = keystrokes == 0 ? 0 : (int) Math.round(hits * 100.0 / keystrokes);
        return new Figures(blanks, hits, keystrokes, completionMs, perBlank, kpm, accuracy);
    }
}
